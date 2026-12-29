/**
 * Crypto MCP GUI backend - server.js
 * - Proxy JSON-RPC calls to local MCP services
 * - Provides REST endpoints for portfolio, ticker, orders
 * - Provides order dry_run + execute (uses ccxt MCP create_order)
 * - Logs orders to SQLite and emits socket.io events
 */

require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const axios = require('axios');

const http = require('http');
const https = require('https');
const mcpHttpAgent = new http.Agent({ keepAlive: true });

const { Server } = require('socket.io');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');

const crypto = require('crypto');
const fs = require('fs');
const { rateLimit } = require('express-rate-limit');

let DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;
if (!DASHBOARD_PASSWORD) {
  console.error('\n=============================================================');
  console.error('❌ FATAL SECURITY ERROR: DASHBOARD_PASSWORD not set in environment.');
  console.error('❌ The server will not start without a defined password.');
  console.error('❌ Please set DASHBOARD_PASSWORD in gui/backend/.env for a permanent password.');
  console.error('=============================================================\n');
  process.exit(1);
}

// Derive an in-memory scrypt key for password verification and manage ephemeral session tokens
const PASSWORD_SALT = crypto.randomBytes(16);
const PASSWORD_KEY = crypto.scryptSync(DASHBOARD_PASSWORD, PASSWORD_SALT, 64);
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 1000;
const activeSessions = new Map();

function verifyPassword(candidate) {
  if (typeof candidate !== 'string' || !candidate) return false;
  const candidateKey = crypto.scryptSync(candidate, PASSWORD_SALT, 64);
  return crypto.timingSafeEqual(candidateKey, PASSWORD_KEY);
}

function createSessionToken() {
  const now = Date.now();
  for (const [tok, exp] of activeSessions.entries()) {
    if (exp <= now) activeSessions.delete(tok);
  }
  if (activeSessions.size >= MAX_ACTIVE_SESSIONS) {
    const oldestKey = activeSessions.keys().next().value;
    if (oldestKey) activeSessions.delete(oldestKey);
  }
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, now + SESSION_TTL_MS);
  return token;
}

function isValidAuthToken(token) {
  if (typeof token !== 'string' || !token) return false;
  const exp = activeSessions.get(token);
  if (exp) {
    if (exp > Date.now()) return true;
    activeSessions.delete(token);
  }
  // Backwards-compatible fallback for internal MCP services & API clients using DASHBOARD_PASSWORD
  return verifyPassword(token);
}

const app = express();
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "http:", "https:", "ws:", "wss:"],
      fontSrc: ["'self'", "data:", "https:"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: [],
    },
  },
}));
app.use(compression());

// Security: General API rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500, // limit each IP to 500 requests per windowMs
  message: { ok: false, error: 'Too many requests, please try again later.' }
});
app.use('/api/', apiLimiter);

// Security: Stricter rate limiting for sensitive endpoints
const sensitiveLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // limit each IP to 30 requests per minute for sensitive endpoints
  message: { ok: false, error: 'Rate limit exceeded for sensitive operation.' }
});


// Security: Restrict CORS to allowed origins to prevent unauthorized cross-origin requests
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim())
  : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4000', 'http://127.0.0.1:4000', 'http://localhost'];

const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, curl, or same-origin)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
      callback(null, true);
    } else {
      console.warn(`CORS blocked request from origin: ${origin}`);
      callback(new Error('Not allowed by CORS'));
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id'],
  credentials: true
};

// Request correlation ID & telemetry counters
const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const metrics = {
  startedAt: Date.now(),
  totalRequests: 0,
  errorResponses: 0,
  mcpCalls: 0,
  mcpErrors: 0,
  mcpCacheHits: 0,
  mcpCacheMisses: 0,
  apiCacheHits: 0,
  apiCacheMisses: 0
};

app.use((req, res, next) => {
  const incomingId = req.headers['x-request-id'];
  req.requestId = (typeof incomingId === 'string' && SAFE_REQUEST_ID_RE.test(incomingId))
    ? incomingId
    : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  metrics.totalRequests += 1;
  res.on('finish', () => {
    if (res.statusCode >= 400) {
      metrics.errorResponses += 1;
    }
  });
  next();
});

// Explicitly pass corsOptions to the cors middleware
app.use(cors(corsOptions));
// Optimization: Strict limit of 10kb on body parser to prevent large JSON payload DoS
app.use(bodyParser.json({ limit: '10kb' }));

// Public Kubernetes-style liveness & readiness probes
app.get('/healthz', apiLimiter, (req, res) => {
  res.json({
    ok: true,
    status: 'alive',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/readyz', apiLimiter, (req, res) => {
  db.get('SELECT 1 AS ok', [], (err) => {
    if (err) {
      return res.status(503).json({ ok: false, status: 'not_ready', db: 'error' });
    }
    db.get('SELECT kill_switch FROM risk_config WHERE id = 1', [], (rErr, row) => {
      return res.json({
        ok: true,
        status: 'ready',
        db: 'ok',
        killSwitch: (!rErr && row) ? Boolean(row.kill_switch) : false,
        timestamp: new Date().toISOString()
      });
    });
  });
});

// Public auth login route issuing ephemeral session tokens
app.post('/api/auth/login', sensitiveLimiter, (req, res) => {
  const { password } = req.body || {};
  if (!verifyPassword(password)) {
    recordAudit('auth.login', req, 'denied', { reason: 'invalid_credentials' });
    return res.status(401).json({ ok: false, error: 'Invalid credentials' });
  }
  const token = createSessionToken();
  recordAudit('auth.login', req, 'success', { method: 'session_token' });
  return res.json({ ok: true, token });
});

// Basic auth middleware for all /api routes
app.use('/api', (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  const token = authHeader.split(' ')[1];
  if (!token) return res.status(403).json({ ok: false, error: 'Forbidden' });

  if (!isValidAuthToken(token)) {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }
  next();
});

app.post('/api/auth/logout', sensitiveLimiter, (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.split(' ')[1];
  if (token) {
    activeSessions.delete(token);
  }
  recordAudit('auth.logout', req, 'success', {});
  return res.json({ ok: true });
});
const path = require('path');




const MCP_CCXT = process.env.MCP_CCXT || 'http://127.0.0.1:7001/mcp';
const MCP_ONCHAIN = process.env.MCP_ONCHAIN || 'http://127.0.0.1:7002/mcp';
const MCP_TA = process.env.MCP_TA || 'http://127.0.0.1:7003/mcp';
const MCP_PORTFOLIO = process.env.MCP_PORTFOLIO || 'http://127.0.0.1:7004/mcp';
const MCP_NOTIFIER = process.env.MCP_NOTIFIER || 'http://127.0.0.1:7005/mcp';
const MCP_COINGECKO = process.env.MCP_COINGECKO || 'http://127.0.0.1:7010/mcp';
const MCP_FREQTRADE = process.env.MCP_FREQTRADE || 'http://127.0.0.1:7011/mcp';
const MCP_OCTOBOT = process.env.MCP_OCTOBOT || 'http://127.0.0.1:7012/mcp';
const MCP_HUMMINGBOT = process.env.MCP_HUMMINGBOT || 'http://127.0.0.1:7013/mcp';
const MCP_SUPERALGOS = process.env.MCP_SUPERALGOS || 'http://127.0.0.1:7014/mcp';
const MCP_LLM = process.env.MCP_LLM || 'http://127.0.0.1:7015/mcp';
const MCP_NEWS = process.env.MCP_NEWS || 'http://127.0.0.1:7017/mcp';
const MCP_HEADLINEARENA = process.env.MCP_HEADLINEARENA || 'http://127.0.0.1:7018/mcp';

const mcpUrls = {
  MCP_CCXT,
  MCP_PORTFOLIO,
  MCP_LLM,
  MCP_COINGECKO,
  MCP_FREQTRADE,
  MCP_OCTOBOT,
  MCP_ONCHAIN,
  MCP_TA,
  MCP_SUPERALGOS,
  MCP_HUMMINGBOT,
  MCP_NOTIFIER,
  MCP_NEWS,
  MCP_HEADLINEARENA
};
const PORT = parseInt(process.env.PORT || '4000', 10);




// Initialize SQLite DB
const DB_PATH = path.resolve(__dirname, 'orders.db');

// Automated SQLite Backups
const fsModule = require('fs');
const backupDir = path.join(__dirname, 'backups');

if (!fsModule.existsSync(backupDir)) {
  fsModule.mkdirSync(backupDir, { recursive: true });
}

function backupDatabase() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `orders_backup_${timestamp}.db`);

  db.run('VACUUM INTO ?', [backupFile], (err) => {
    if (err) {
      console.error('[Backup] Failed to create database backup via VACUUM INTO:', err);
      return;
    }
    console.log(`[Backup] Successfully created database backup: ${backupFile}`);
    try {
      const files = fsModule.readdirSync(backupDir)
        .filter(f => f.startsWith('orders_backup_') && f.endsWith('.db'))
        .sort()
        .reverse();

      if (files.length > 5) {
        files.slice(5).forEach(file => {
          fsModule.unlinkSync(path.join(backupDir, file));
        });
      }
    } catch (cleanErr) {
      console.error('[Backup] Failed to prune old backups:', cleanErr);
    }
  });
}


const activeTimers = [];

function scheduleBackup() {
  const timer = setTimeout(() => {
    try {
      backupDatabase();
    } finally {
      scheduleBackup();
    }
  }, 6 * 60 * 60 * 1000);
  if (timer.unref) timer.unref();
  activeTimers.push(timer);
}
if (process.env.NODE_ENV !== 'test') {
  scheduleBackup();
  const initialBackup = setTimeout(backupDatabase, 10000);
  if (initialBackup.unref) initialBackup.unref();
  activeTimers.push(initialBackup);
}

const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('Failed to open DB', err);
    process.exit(1);
  }
});

// Optimization: Enable Write-Ahead Logging (WAL) for better concurrency and non-blocking reads
db.run('PRAGMA journal_mode = WAL;', (err) => {
  if (err) console.error('Failed to set WAL mode:', err);
});
db.run('PRAGMA synchronous = NORMAL;');

// Create tables (safe)
db.serialize(() => {
  db.run('PRAGMA foreign_keys = ON;');
  db.run(`CREATE TABLE IF NOT EXISTS strategies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    nodes TEXT,
    connections TEXT,
    active INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`, (err) => {
    if (err) {
      console.error('Error creating strategies table:', err);
      process.exit(1);
    }
    db.run('CREATE INDEX IF NOT EXISTS idx_strategies_created_at ON strategies(created_at DESC)', (err) => {
      if (err) {
        console.error('Error creating idx_strategies_created_at:', err);
        process.exit(1);
      }
    });
  });

  db.run(`CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    exchange TEXT NOT NULL,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL,
    type TEXT NOT NULL,
    amount REAL NOT NULL,
    price REAL,
    dry_run INTEGER NOT NULL,
    status TEXT NOT NULL,
    response TEXT
  )`, (err) => {
    if (err) {
      console.error('Error creating orders table:', err);
      process.exit(1);
    }
    // Optimization: Added DESC to index to speed up ORDER BY created_at DESC queries
    db.run('CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC)', (err) => {
      if (err) {
        console.error('Error creating idx_orders_created_at:', err);
        process.exit(1);
      }
    });
    db.run('CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status)', (err) => {
      if (err) {
        console.error('Error creating idx_orders_status:', err);
        process.exit(1);
      }
    });
  });

  db.run(`CREATE TABLE IF NOT EXISTS reasoning (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trade_id INTEGER NOT NULL,
    explanation TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(trade_id) REFERENCES orders(id) ON DELETE CASCADE
  )`, (err) => {
    if (err) {
      console.error('Error creating reasoning table:', err);
      process.exit(1);
    }
    db.run('CREATE INDEX IF NOT EXISTS idx_reasoning_trade_id ON reasoning(trade_id)', (err) => {
      if (err) {
        console.error('Error creating idx_reasoning_trade_id:', err);
        process.exit(1);
      }
    });
  });

  db.run(`CREATE TABLE IF NOT EXISTS risk_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    kill_switch INTEGER NOT NULL DEFAULT 0,
    kill_switch_reason TEXT DEFAULT '',
    kill_switch_updated_at TEXT,
    max_order_usd REAL NOT NULL DEFAULT 100.0,
    max_daily_usd REAL NOT NULL DEFAULT 1000.0,
    allowed_pairs TEXT NOT NULL DEFAULT '',
    blocked_symbols TEXT NOT NULL DEFAULT '',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`, (err) => {
    if (err) {
      console.error('Error creating risk_config table:', err);
      process.exit(1);
    }
    const envMaxOrder = Number(process.env.MAX_TRADE_USD);
    const defaultMaxOrder = (Number.isFinite(envMaxOrder) && envMaxOrder > 0) ? envMaxOrder : 100.0;
    const envMaxDaily = Number(process.env.MAX_DAILY_USD);
    const defaultMaxDaily = (Number.isFinite(envMaxDaily) && envMaxDaily > 0) ? envMaxDaily : 1000.0;
    const defaultAllowed = typeof process.env.ALLOWED_PAIRS === 'string' ? process.env.ALLOWED_PAIRS : '';
    db.run(
      `INSERT OR IGNORE INTO risk_config (id, kill_switch, max_order_usd, max_daily_usd, allowed_pairs, blocked_symbols)
       VALUES (1, 0, ?, ?, ?, '')`,
      [defaultMaxOrder, defaultMaxDaily, defaultAllowed]
    );
  });

  db.run(`CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    request_id TEXT,
    status TEXT NOT NULL,
    details TEXT
  )`, (err) => {
    if (err) {
      console.error('Error creating audit_logs table:', err);
      process.exit(1);
    }
    db.run('CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC)', (idxErr) => {
      if (idxErr) {
        console.error('Error creating idx_audit_created_at:', idxErr);
      }
    });
  });
});

function sanitizeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvList(raw) {
  if (typeof raw !== 'string') return [];
  return raw.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
}

function recordAudit(action, req, status, details = {}) {
  const actor = (req && req.headers && req.headers['x-forwarded-for'])
    ? String(req.headers['x-forwarded-for']).split(',')[0].trim().slice(0, 64)
    : ((req && req.ip) ? String(req.ip).slice(0, 64) : 'system');
  const requestId = (req && req.requestId) ? req.requestId : null;
  let safeDetails = '{}';
  try {
    safeDetails = JSON.stringify(details || {}).slice(0, 4000);
  } catch (_) {
    safeDetails = '{}';
  }
  db.run(
    'INSERT INTO audit_logs (action, actor, request_id, status, details) VALUES (?, ?, ?, ?, ?)',
    [String(action).slice(0, 80), actor, requestId, String(status).slice(0, 32), safeDetails],
    (err) => {
      if (err) console.error('Failed to write audit log:', err.message || err);
    }
  );
}

function getRiskStatusData() {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM risk_config WHERE id = 1', [], (err, cfg) => {
      if (err) return reject(err);
      const normalized = cfg || {
        kill_switch: 0,
        kill_switch_reason: '',
        kill_switch_updated_at: null,
        max_order_usd: 100.0,
        max_daily_usd: 1000.0,
        allowed_pairs: '',
        blocked_symbols: '',
        updated_at: null
      };
      db.get(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'placed' AND dry_run = 0 AND date(created_at) = date('now') THEN COALESCE(price, 0) * amount ELSE 0 END), 0) AS daily_executed_usd,
           COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_orders_count
         FROM orders`,
        [],
        (sumErr, sums) => {
          if (sumErr) return reject(sumErr);
          const dailyExecutedUsd = Number(sums ? sums.daily_executed_usd : 0) || 0;
          const maxDailyUsd = Number(normalized.max_daily_usd) || 0;
          resolve({
            killSwitch: Boolean(normalized.kill_switch),
            killSwitchReason: normalized.kill_switch_reason || '',
            killSwitchUpdatedAt: normalized.kill_switch_updated_at || null,
            maxOrderUsd: Number(normalized.max_order_usd) || 100.0,
            maxDailyUsd,
            allowedPairs: parseCsvList(normalized.allowed_pairs),
            blockedSymbols: parseCsvList(normalized.blocked_symbols),
            dailyExecutedUsd: Math.round(dailyExecutedUsd * 100) / 100,
            dailyRemainingUsd: Math.max(0, Math.round((maxDailyUsd - dailyExecutedUsd) * 100) / 100),
            pendingOrdersCount: Number(sums ? sums.pending_orders_count : 0) || 0,
            updatedAt: normalized.updated_at || null
          });
        }
      );
    });
  });
}

async function evaluateOrderRisk({ symbol, amount, price, estimatedUsd }) {
  const status = await getRiskStatusData();
  const symUpper = String(symbol || '').trim().toUpperCase();

  if (status.killSwitch) {
    return {
      allowed: false,
      httpStatus: 423,
      error: status.killSwitchReason
        ? `Trading halted by Emergency Kill Switch: ${status.killSwitchReason}`
        : 'Trading halted by Emergency Kill Switch'
    };
  }
  if (status.blockedSymbols.includes(symUpper)) {
    return {
      allowed: false,
      httpStatus: 403,
      error: `Symbol ${symUpper} is blocked by Risk Policy`
    };
  }
  if (status.allowedPairs.length > 0 && !status.allowedPairs.includes(symUpper)) {
    return {
      allowed: false,
      httpStatus: 403,
      error: `Symbol ${symUpper} is not in allowed_pairs Risk Policy`
    };
  }

  let notional = null;
  if (typeof estimatedUsd === 'number' && Number.isFinite(estimatedUsd) && estimatedUsd > 0) {
    notional = estimatedUsd;
  } else if (price !== null && price !== undefined && Number.isFinite(Number(price)) && Number(price) > 0 && Number.isFinite(Number(amount))) {
    notional = Number(price) * Number(amount);
  }

  if (notional !== null) {
    if (status.maxOrderUsd > 0 && notional > status.maxOrderUsd) {
      return {
        allowed: false,
        httpStatus: 403,
        error: `Order notional ($${notional.toFixed(2)}) exceeds max_order_usd ($${status.maxOrderUsd.toFixed(2)})`
      };
    }
    if (status.maxDailyUsd > 0 && (status.dailyExecutedUsd + notional) > status.maxDailyUsd) {
      return {
        allowed: false,
        httpStatus: 403,
        error: `Order would exceed max_daily_usd ($${status.maxDailyUsd.toFixed(2)}); remaining: $${status.dailyRemainingUsd.toFixed(2)}`
      };
    }
  }

  return { allowed: true, status };
}

// Bounded in-memory caches & per-MCP circuit breakers
const mcpCache = new Map();
const MAX_MCP_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 5000;

const apiCache = new Map();
const MAX_API_CACHE_ENTRIES = 200;
const API_CACHE_TTL = 2000; // 2 seconds

const mcpCircuitBreakers = new Map();
const CB_FAILURE_THRESHOLD = 3;
const CB_COOLDOWN_MS = 30000;

function getCircuitState(mcpUrl) {
  const entry = mcpCircuitBreakers.get(mcpUrl);
  if (!entry) return { state: 'closed', failures: 0, openedAt: null };
  if (entry.state === 'open' && (Date.now() - entry.openedAt) >= CB_COOLDOWN_MS) {
    entry.state = 'half-open';
  }
  return entry;
}

function recordMcpSuccess(mcpUrl) {
  mcpCircuitBreakers.set(mcpUrl, { state: 'closed', failures: 0, openedAt: null });
}

function recordMcpFailure(mcpUrl) {
  const entry = mcpCircuitBreakers.get(mcpUrl) || { state: 'closed', failures: 0, openedAt: null };
  entry.failures += 1;
  if (entry.failures >= CB_FAILURE_THRESHOLD) {
    entry.state = 'open';
    entry.openedAt = Date.now();
  }
  mcpCircuitBreakers.set(mcpUrl, entry);
}

function pruneBoundedMap(map, maxEntries, ttlMs) {
  if (map.size < maxEntries) return;
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (v && !(v instanceof Promise) && v.timestamp && (now - v.timestamp) >= ttlMs) {
      map.delete(k);
    }
  }
  while (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function getFromCache(key) {
  const cached = apiCache.get(key);
  if (cached && Date.now() - cached.timestamp < API_CACHE_TTL) {
    metrics.apiCacheHits += 1;
    return cached.data;
  }
  if (cached) apiCache.delete(key);
  metrics.apiCacheMisses += 1;
  return null;
}
function setInCache(key, data) {
  pruneBoundedMap(apiCache, MAX_API_CACHE_ENTRIES, API_CACHE_TTL);
  apiCache.set(key, { data, timestamp: Date.now() });
}

// Helper: call MCP tools via JSON-RPC tools/call with bounded cache & circuit breaker
async function callMCP(mcpUrl, toolName, args = {}, options = {}) {
  const bypassCircuitBreaker = Boolean(options.bypassCircuitBreaker);
  const timeoutMs = Number(options.timeoutMs) || parseInt(process.env.MCP_TIMEOUT, 10) || 8000;
  const cacheableTools = ['get_ticker', 'portfolio_value', 'fetch_balance', 'compute_indicators'];
  const isCacheable = cacheableTools.includes(toolName) && !options.noCache;
  const cacheKey = `${mcpUrl}:${toolName}:${JSON.stringify(args)}`;

  if (isCacheable) {
    const cached = mcpCache.get(cacheKey);
    if (cached) {
      if (cached instanceof Promise) {
        metrics.mcpCacheHits += 1;
        return await cached;
      }
      if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
        metrics.mcpCacheHits += 1;
        return cached.data;
      }
      mcpCache.delete(cacheKey);
    }
    metrics.mcpCacheMisses += 1;
  }

  const breaker = getCircuitState(mcpUrl);
  if (!bypassCircuitBreaker && breaker.state === 'open') {
    metrics.mcpErrors += 1;
    const err = new Error(`Circuit breaker open for upstream MCP (${mcpUrl})`);
    err.code = 'ECIRCUITOPEN';
    throw err;
  }

  metrics.mcpCalls += 1;
  const payload = {
    jsonrpc: "2.0",
    id: Date.now(),
    method: "tools/call",
    params: {
      name: toolName,
      arguments: args
    }
  };

  const fetchPromise = (async () => {
    const res = await axios.post(mcpUrl, payload, {
      headers: { "Content-Type": "application/json", "Accept": "application/json,text/event-stream" },
      httpAgent: mcpHttpAgent,
      timeout: timeoutMs,
      signal: AbortSignal.timeout(timeoutMs),
      maxContentLength: 5 * 1024 * 1024, // 5MB limit
      maxBodyLength: 5 * 1024 * 1024
    });

    recordMcpSuccess(mcpUrl);

    if (res.data && res.data.result) {
      const r = res.data.result;

      let resultData = null;
      if (r.structuredContent) {
        resultData = r.structuredContent;
      } else if (r.content && Array.isArray(r.content) && r.content.length > 0 && r.content[0].text) {
        try {
          resultData = JSON.parse(r.content[0].text);
        } catch (e) {
          resultData = r.content[0].text;
        }
      }

      if (resultData === null) {
        resultData = res.data;
      }

      if (isCacheable) {
        if (resultData !== null && resultData !== res.data) {
          pruneBoundedMap(mcpCache, MAX_MCP_CACHE_ENTRIES, CACHE_TTL_MS);
          mcpCache.set(cacheKey, { timestamp: Date.now(), data: resultData });
        } else {
          mcpCache.delete(cacheKey);
        }
      }
      return resultData;
    }

    if (isCacheable) {
      mcpCache.delete(cacheKey);
    }
    return res.data;
  })();

  if (isCacheable) {
    pruneBoundedMap(mcpCache, MAX_MCP_CACHE_ENTRIES, CACHE_TTL_MS);
    mcpCache.set(cacheKey, fetchPromise);
  }

  try {
    return await fetchPromise;
  } catch (error) {
    metrics.mcpErrors += 1;
    recordMcpFailure(mcpUrl);
    if (isCacheable) {
      mcpCache.delete(cacheKey);
    }
    throw error;
  }
}

/* Routes */

// GET /api/portfolio
app.get('/api/portfolio', async (req, res) => {
  let rawEx = req.query.exchanges;
  if (rawEx && typeof rawEx !== 'string' && !Array.isArray(rawEx)) {
    return res.status(400).json({ ok: false, error: 'Invalid parameter type' });
  }
  let exchangesParam = rawEx || 'binance';
  if (Array.isArray(exchangesParam)) {
    // Security Fix: Prevent large array injection DoS
    if (exchangesParam.length > 50) return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });
    exchangesParam = exchangesParam.join(',');
  }
  else if (typeof exchangesParam !== 'string') {
    return res.status(400).json({ ok: false, error: 'Invalid exchange parameter format' });
  }
  if (exchangesParam.length > 100) return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });
  const exchanges = exchangesParam.split(',').map(s => s.trim());
  try {
    const result = await callMCP(mcpUrls.MCP_PORTFOLIO, 'portfolio_value', { exchanges });
    res.json({ ok: true, data: result });
  } catch (err) {
    console.error('portfolio error', err.message || err);
    res.status(500).json({ ok: false, error: 'Portfolio operation failed' });
  }
});

// GET /api/ticker

// GET /api/mcp
app.post('/api/mcp', sensitiveLimiter, async (req, res) => {
  const { mcp, method, params } = req.body || {};
  if (!mcp || typeof mcp !== 'string' || !method || typeof method !== 'string') return res.status(400).json({ ok: false, error: 'Missing or invalid mcp or method' });
  if (mcp.length > 50 || method.length > 50) return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });

  // Security Fix: Prevent Array injection DoS by ensuring params is strictly a JSON object.
  if (params && (typeof params !== 'object' || Array.isArray(params))) {
    return res.status(400).json({ ok: false, error: 'params must be a JSON-RPC compliant object' });
  }

  if (typeof mcp !== 'string' || !Object.prototype.hasOwnProperty.call(mcpUrls, mcp)) {
    return res.status(400).json({ ok: false, error: 'Unknown MCP endpoint' });
  }
  const mcpUrl = mcpUrls[mcp];
  if (typeof mcpUrl !== 'string') return res.status(400).json({ ok: false, error: 'Invalid MCP endpoint' });

  try {
    const result = await callMCP(mcpUrl, method, params || {});
    res.json({ ok: true, data: result });
  } catch (err) {
    console.error('mcp error', err.message || err);
    res.status(500).json({ ok: false, error: 'MCP operation failed' });
  }
});

app.get('/api/ticker', async (req, res) => {
  let rawExchange = req.query.exchange;
  if (rawExchange && typeof rawExchange !== 'string' && !Array.isArray(rawExchange)) return res.status(400).json({ ok: false, error: 'Invalid parameter type' });
  let rawSymbol = req.query.symbol;
  if (rawSymbol && typeof rawSymbol !== 'string' && !Array.isArray(rawSymbol)) return res.status(400).json({ ok: false, error: 'Invalid parameter type' });

  // Security Fix: Prevent Array/Object injection DoS by ensuring it's either an array of strings or a direct string, then extract the first item safely.
  let exchange = 'binance';
  if (Array.isArray(rawExchange) && typeof rawExchange[0] === 'string') {
    exchange = rawExchange[0];
  } else if (typeof rawExchange === 'string') {
    exchange = rawExchange;
  } else if (rawExchange !== undefined) {
    return res.status(400).json({ ok: false, error: 'Invalid exchange parameter format' });
  }

  let symbol = 'BTC/USDT';
  if (Array.isArray(rawSymbol) && typeof rawSymbol[0] === 'string') {
    symbol = rawSymbol[0];
  } else if (typeof rawSymbol === 'string') {
    symbol = rawSymbol;
  } else if (rawSymbol !== undefined) {
    return res.status(400).json({ ok: false, error: 'Invalid symbol parameter format' });
  }

  if (exchange.length > 50 || symbol.length > 50) return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });
  try {
    const result = await callMCP(mcpUrls.MCP_CCXT, 'get_ticker', { exchange, symbol });
    res.json({ ok: true, data: result });
  } catch (err) {
    console.error('ticker error', err.message || err);
    res.status(500).json({ ok: false, error: 'Ticker operation failed' });
  }
});

// GET /api/bot-bridge/signal
app.get('/api/bot-bridge/signal', async (req, res) => {
  const signalFile = process.env.MCP_SIGNAL_FILE || path.resolve(__dirname, '../../data/mcp_signals.json');
  try {
    const raw = await fs.promises.readFile(signalFile, 'utf-8');
    const signal = JSON.parse(raw);
    return res.json({ ok: true, available: true, signal });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return res.json({ ok: true, available: false, signal: null });
    }
    console.error('bot-bridge signal read error', err.message || err);
    return res.status(500).json({ ok: false, error: 'Failed to read bot bridge signal' });
  }
});

// POST /api/order/dry_run
app.post('/api/order/dry_run', sensitiveLimiter, async (req, res) => {
  const { exchange, symbol, side, type, amount, price, params } = req.body || {};
  if (params && (typeof params !== 'object' || Array.isArray(params))) {
    return res.status(400).json({ ok: false, error: 'params must be a valid JSON object' });
  }
  if (!exchange || typeof exchange !== 'string' || !symbol || typeof symbol !== 'string' || !side || typeof side !== 'string' || !type || typeof type !== 'string' || !amount) {
    return res.status(400).json({ ok:false, error: 'Missing or invalid required fields' });
  }
  if (exchange.length > 50 || symbol.length > 50 || side.length > 10 || type.length > 20) {
    return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });
  }
  const numericAmount = Number(amount);
  if (isNaN(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ ok:false, error: 'Amount must be a positive number' });
  }
  const numericPrice = price !== undefined && price !== null ? Number(price) : null;
  if (numericPrice !== null && (isNaN(numericPrice) || numericPrice <= 0)) {
    return res.status(400).json({ ok:false, error: 'Price must be a positive number' });
  }
  const allowedSides = ['buy', 'sell'];
  const allowedTypes = ['market', 'limit'];
  if (!side || typeof side !== 'string' || !allowedSides.includes(side.toLowerCase())) {
    return res.status(400).json({ ok:false, error: 'Invalid order side (must be buy or sell)' });
  }
  if (!type || typeof type !== 'string' || !allowedTypes.includes(type.toLowerCase())) {
    return res.status(400).json({ ok:false, error: 'Invalid order type (must be market or limit)' });
  }
  const symbolRegex = /^[A-Z0-9-]+\/[A-Z0-9-]+$/i;
  if (!symbolRegex || typeof symbol !== 'string' || !symbolRegex.test(symbol)) {
    return res.status(400).json({ ok:false, error: 'Invalid symbol format (expected e.g. BTC/USDT)' });
  }
  try {
    const ticker = await callMCP(mcpUrls.MCP_CCXT, 'get_ticker', { exchange, symbol });
    const marketPrice = ticker && (ticker.last || ticker.close) ? (ticker.last || ticker.close) : null;
    const usedPrice = (price !== undefined && price !== null) ? price : marketPrice;
    const estimatedCost = (usedPrice && amount) ? (parseFloat(usedPrice) * parseFloat(amount)) : null;

    const preview = {
      exchange, symbol, side, type, amount, price: usedPrice, estimatedCost,
      note: 'This is a simulation. Confirm to execute.',
      params: params || {}
    };

    if (req.body && req.body.persist === false) {
      return res.json({ ok: true, data: preview });
    }

    const stmt = db.prepare('INSERT INTO orders (exchange,symbol,side,type,amount,price,dry_run,status,response) VALUES (?,?,?,?,?,?,?,?,?)');
    stmt.run(exchange, symbol, side, type, amount, usedPrice, 1, 'preview', JSON.stringify(preview), (err) => {
      if (err) {
        console.error('DB error:', err);
        return res.status(500).json({ ok: false, error: 'Database operation failed' });
      }
      apiCache.delete('/api/orders');
      res.json({ ok: true, data: preview });
    });
    stmt.finalize();
  } catch (err) {
    console.error('dry_run error', err.message || err);
    res.status(500).json({ ok:false, error: 'Dry run operation failed' });
  }
});

// POST /api/order/execute
app.post('/api/order/execute', sensitiveLimiter, async (req, res) => {
  const { exchange, symbol, side, type, amount, price, execute, params } = req.body || {};
  if (params && (typeof params !== 'object' || Array.isArray(params))) {
    return res.status(400).json({ ok: false, error: 'params must be a valid JSON object' });
  }
  if (!exchange || typeof exchange !== 'string' || !symbol || typeof symbol !== 'string' || !side || typeof side !== 'string' || !type || typeof type !== 'string' || !amount) {
    return res.status(400).json({ ok:false, error: 'Missing or invalid required fields' });
  }
  if (exchange.length > 50 || symbol.length > 50 || side.length > 10 || type.length > 20) {
    return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });
  }
  const numericAmount = Number(amount);
  if (isNaN(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ ok:false, error: 'Amount must be a positive number' });
  }
  const numericPrice = price !== undefined && price !== null ? Number(price) : null;
  if (numericPrice !== null && (isNaN(numericPrice) || numericPrice <= 0)) {
    return res.status(400).json({ ok:false, error: 'Price must be a positive number' });
  }
  const allowedSides = ['buy', 'sell'];
  const allowedTypes = ['market', 'limit'];
  if (!side || typeof side !== 'string' || !allowedSides.includes(side.toLowerCase())) {
    return res.status(400).json({ ok:false, error: 'Invalid order side (must be buy or sell)' });
  }
  if (!type || typeof type !== 'string' || !allowedTypes.includes(type.toLowerCase())) {
    return res.status(400).json({ ok:false, error: 'Invalid order type (must be market or limit)' });
  }
  const symbolRegex = /^[A-Z0-9-]+\/[A-Z0-9-]+$/i;
  if (!symbolRegex || typeof symbol !== 'string' || !symbolRegex.test(symbol)) {
    return res.status(400).json({ ok:false, error: 'Invalid symbol format (expected e.g. BTC/USDT)' });
  }
  try {
    if (!execute) {
      return res.status(400).json({ ok:false, error: 'execute flag not set. Set execute=true to place live order.' });
    }

    const riskCheck = await evaluateOrderRisk({
      symbol,
      amount: numericAmount,
      price: numericPrice,
      estimatedUsd: null
    });
    if (!riskCheck.allowed) {
      recordAudit('order.execute', req, 'blocked', { exchange, symbol, side, type, amount: numericAmount, reason: riskCheck.error });
      return res.status(riskCheck.httpStatus).json({ ok: false, error: riskCheck.error });
    }

    // Ensure params is an object to prevent Array injection DoS
    let exchangeParams = Object.assign({}, (params && typeof params === 'object' && !Array.isArray(params)) ? params : {}, {
      approval_token: DASHBOARD_PASSWORD
    });

    const orderArgs = {
      exchange,
      symbol,
      side,
      type,
      amount: Number(amount),
      price: price !== undefined && price !== null ? Number(price) : null,
      params: exchangeParams
    };

    const orderResp = await callMCP(mcpUrls.MCP_CCXT, 'execute_approved_order', orderArgs);
    if (orderResp && orderResp.error) {
      recordAudit('order.execute', req, 'rejected_upstream', { exchange, symbol, side, type, amount: numericAmount, error: orderResp.error });
      return res.status(400).json({ ok: false, error: orderResp.error });
    }

    const stmt = db.prepare('INSERT INTO orders (exchange,symbol,side,type,amount,price,dry_run,status,response) VALUES (?,?,?,?,?,?,?,?,?)');
    stmt.run(exchange, symbol, side, type, amount, price || null, 0, 'placed', JSON.stringify(orderResp), function (err) {
      if (err) {
        console.error('DB error:', err);
        return res.status(500).json({ ok: false, error: 'Database operation failed' });
      }
      apiCache.delete('/api/orders');
      const orderPayload = { id: this.lastID, exchange, symbol, side, type, amount, price, status: 'placed', response: orderResp };
      io.emit('order_placed', orderPayload);
      recordAudit('order.execute', req, 'success', { orderId: this.lastID, exchange, symbol, side, type, amount: numericAmount, price: numericPrice });
      res.json({ ok: true, data: orderResp });
    });
    stmt.finalize();
  } catch (err) {
    console.error('execute order error', err.message || err);
    const stmt = db.prepare('INSERT INTO orders (exchange,symbol,side,type,amount,price,dry_run,status,response) VALUES (?,?,?,?,?,?,?,?,?)');
    // Security Fix: Replaced raw error message with generic string to prevent leaking backend stack traces to the database and frontend.
    stmt.run(exchange, symbol, side, type, amount, price || null, 0, 'error', "Order execution failed", (dbErr) => {
      if (dbErr) {
        console.error('DB error during error logging:', dbErr);
      }
      recordAudit('order.execute', req, 'error', { exchange, symbol, side, type, amount: numericAmount });
      res.status(500).json({ ok: false, error: 'Order execution failed' });
    });
    stmt.finalize();
  }
});

/* Socket.io + periodic polling */
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins.includes('*') ? '*' : allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  }
});

io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) {
    return next(new Error("Authentication error"));
  }
  if (!isValidAuthToken(token)) {
    return next(new Error("Authentication error"));
  }
  next();
});

// Helper to call and emit
async function callAndEmit(mcpUrl, toolName, args, eventName) {
  try {
    const data = await callMCP(mcpUrl, toolName, args);
    io.emit(eventName, data);
  } catch (e) {
    console.error('emit error', e && e.message ? e.message : e);
  }
}

// Recursive polling to prevent API piling
let isShuttingDown = false;
function startPolling(mcpUrl, toolName, args, eventName, intervalMs) {
  const timer = setTimeout(async () => {
    if (isShuttingDown) return;
    try {
      await callAndEmit(mcpUrl, toolName, args, eventName);
    } finally {
      if (!isShuttingDown) {
        startPolling(mcpUrl, toolName, args, eventName, intervalMs);
      }
    }
  }, intervalMs);
  if (timer.unref) timer.unref();
  activeTimers.push(timer);
}

// Polling intervals
if (process.env.NODE_ENV !== 'test') { startPolling(mcpUrls.MCP_PORTFOLIO, 'portfolio_value', { exchanges: ['binance'] }, 'portfolio', 60000); }
if (process.env.NODE_ENV !== 'test') { startPolling(mcpUrls.MCP_CCXT, 'get_ticker', { exchange: 'binance', symbol: 'BTC/USDT' }, 'ticker', 5000); }

// GET /api/strategies
app.get("/api/strategies", (req, res) => {
  const cacheKey = '/api/strategies';
  const cached = getFromCache(cacheKey);
  if (cached) return res.json(cached);

  db.all("SELECT * FROM strategies ORDER BY created_at DESC LIMIT 100", [], (err, rows) => {
    if (err) {
      console.error('Database query failed:', err);
      return res.status(500).json({ ok: false, error: 'Database query failed' });
    }
    const responseData = { ok: true, data: rows };
    setInCache(cacheKey, responseData);
    res.json(responseData);
  });
});

// POST /api/strategies
app.post("/api/strategies", sensitiveLimiter, (req, res) => {
  const { name, nodes, connections, active } = req.body || {};
  if (!name || !nodes || !connections) {
    return res.status(400).json({ ok: false, error: "Missing required fields" });
  }
  if (typeof name !== 'string' || name.length > 100) {
    return res.status(400).json({ ok: false, error: "Invalid name length" });
  }
  if (!Array.isArray(nodes) || nodes.length > 5000) {
    return res.status(400).json({ ok: false, error: "Invalid nodes array or too large" });
  }
  if (!Array.isArray(connections) || connections.length > 5000) {
    return res.status(400).json({ ok: false, error: "Invalid connections array or too large" });
  }
  const stmt = db.prepare("INSERT INTO strategies (name, nodes, connections, active) VALUES (?, ?, ?, ?)");
  stmt.run(name, JSON.stringify(nodes), JSON.stringify(connections), active ? 1 : 0, function(err) {
    if (err) {
      console.error('Database insert failed:', err);
      return res.status(500).json({ ok: false, error: 'Database insert failed' });
    }
    apiCache.delete('/api/strategies');
    recordAudit('strategy.create', req, 'success', { id: this.lastID, name });
    res.json({ ok: true, id: this.lastID });
  });
  stmt.finalize();
});

// DELETE /api/strategies/:id
app.delete("/api/strategies/:id", sensitiveLimiter, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    return res.status(400).json({ ok: false, error: "Invalid strategy id" });
  }
  db.run("DELETE FROM strategies WHERE id = ?", [id], function (err) {
    if (err) {
      console.error("Database delete failed:", err);
      return res.status(500).json({ ok: false, error: "Database delete failed" });
    }
    if (this.changes === 0) {
      return res.status(404).json({ ok: false, error: "Strategy not found" });
    }
    apiCache.delete("/api/strategies");
    recordAudit('strategy.delete', req, 'success', { id });
    res.json({ ok: true, deleted: this.changes });
  });
});

// POST /api/strategies/update_status
app.post("/api/strategies/update_status", sensitiveLimiter, (req, res) => {
  const { id, active } = req.body || {};
  const numericId = parseInt(id, 10);
  if (isNaN(numericId) || numericId <= 0 || typeof active !== "boolean") {
    return res.status(400).json({ ok: false, error: "Invalid id or active flag" });
  }
  db.run("UPDATE strategies SET active = ? WHERE id = ?", [active ? 1 : 0, numericId], function (err) {
    if (err) {
      console.error("Database update failed:", err);
      return res.status(500).json({ ok: false, error: "Database update failed" });
    }
    if (this.changes === 0) {
      return res.status(404).json({ ok: false, error: "Strategy not found" });
    }
    apiCache.delete("/api/strategies");
    recordAudit('strategy.update_status', req, 'success', { id: numericId, active });
    res.json({ ok: true, id: numericId, active });
  });
});

// POST /api/strategies/dry_run
app.post("/api/strategies/dry_run", sensitiveLimiter, (req, res) => {
  const { name, nodes, connections } = req.body || {};
  if (!name || typeof name !== "string" || name.length > 100) {
    return res.status(400).json({ ok: false, error: "Missing or invalid strategy name" });
  }
  if (!Array.isArray(nodes) || nodes.length > 5000 || !Array.isArray(connections) || connections.length > 5000) {
    return res.status(400).json({ ok: false, error: "Invalid nodes or connections array" });
  }
  res.json({
    ok: true,
    data: {
      name,
      nodeCount: nodes.length,
      connectionCount: connections.length,
      valid: nodes.length > 0,
      simulatedAt: new Date().toISOString(),
    },
  });
});

// GET /api/system/logs & /api/logs
function handleGetLogs(req, res) {
  db.all(
    `SELECT o.id, o.created_at, o.exchange, o.symbol, o.side, o.status, r.explanation as reasoning
     FROM orders o
     LEFT JOIN reasoning r ON o.id = r.trade_id
     ORDER BY o.created_at DESC
     LIMIT 50`,
    [],
    (err, rows) => {
      if (err) {
        console.error("Failed to fetch logs:", err);
        return res.status(500).json({ ok: false, error: "Failed to fetch logs" });
      }
      res.json({ ok: true, data: rows || [] });
    }
  );
}
app.get("/api/system/logs", handleGetLogs);
app.get("/api/logs", handleGetLogs);

// POST /api/settings/dashboard_password
app.post("/api/settings/dashboard_password", sensitiveLimiter, (req, res) => {
  const { password } = req.body || {};
  if (typeof password !== "string" || password.length < 4 || password.length > 128) {
    return res.status(400).json({ ok: false, error: "Password must be 4-128 characters" });
  }
  res.json({
    ok: true,
    message: "Password validated. Update DASHBOARD_PASSWORD in .env and restart to persist.",
  });
});

// Start server and handle errors (EADDRINUSE will be surfaced)
if (process.env.NODE_ENV !== 'test') { server.listen(PORT); }

server.on('error', (err) => {
  console.error('Server error:', err);
  process.exit(1);
});

// Graceful shutdown handlers
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[Shutdown] Received ${signal}, closing resources gracefully...`);
  for (const t of activeTimers) {
    clearTimeout(t);
  }
  activeTimers.length = 0;
  try {
    io.close();
  } catch (_) {}
  const finish = () => {
    db.close(() => {
      if (process.env.NODE_ENV !== 'test') process.exit(0);
    });
  };
  if (server.listening) {
    server.close(finish);
  } else {
    finish();
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('uncaughtException', (err) => {
  console.error('uncaughtException', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection', reason);
  process.exit(1);
});

// POST /api/order/pending
// Called by ccxt_mcp when AI tries to create an order
app.post('/api/order/pending', sensitiveLimiter, (req, res) => {
  const { exchange, symbol, side, type, amount, price, params, estimated_usd } = req.body || {};
  if (params && (typeof params !== 'object' || Array.isArray(params))) {
    return res.status(400).json({ ok: false, error: 'params must be a valid JSON object' });
  }
  if (!exchange || typeof exchange !== 'string' || !symbol || typeof symbol !== 'string' || !side || typeof side !== 'string' || !type || typeof type !== 'string' || !amount) {
    return res.status(400).json({ ok: false, error: 'Missing or invalid required fields' });
  }
  if (exchange.length > 50 || symbol.length > 50 || side.length > 10 || type.length > 20) {
    return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });
  }
  const numericAmount = Number(amount);
  if (isNaN(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ ok: false, error: 'Amount must be a positive number' });
  }
  const numericPrice = price !== undefined && price !== null ? Number(price) : null;
  if (numericPrice !== null && (isNaN(numericPrice) || numericPrice <= 0)) {
    return res.status(400).json({ ok: false, error: 'Price must be a positive number' });
  }
  const allowedSides = ['buy', 'sell'];
  const allowedTypes = ['market', 'limit'];
  if (!side || typeof side !== 'string' || !allowedSides.includes(side.toLowerCase())) {
    return res.status(400).json({ ok: false, error: 'Invalid order side (must be buy or sell)' });
  }
  if (!type || typeof type !== 'string' || !allowedTypes.includes(type.toLowerCase())) {
    return res.status(400).json({ ok: false, error: 'Invalid order type (must be market or limit)' });
  }
  const symbolRegex = /^[A-Z0-9-]+\/[A-Z0-9-]+$/i;
  if (!symbolRegex || typeof symbol !== 'string' || !symbolRegex.test(symbol)) {
    return res.status(400).json({ ok: false, error: 'Invalid symbol format (expected e.g. BTC/USDT)' });
  }

  try {
    const preview = {
      exchange, symbol, side, type, amount, price,
      estimatedCost: estimated_usd,
      note: 'Pending approval by human user.',
      params: params || {}
    };

    const stmt = db.prepare('INSERT INTO orders (exchange,symbol,side,type,amount,price,dry_run,status,response) VALUES (?,?,?,?,?,?,?,?,?)');
    stmt.run(exchange, symbol, side, type, amount, price, 1, 'pending', JSON.stringify(preview), function(err) {
      if (err) {
        console.error('Insert error:', err);
        return res.status(500).json({ ok: false, error: 'Database insert failed' });
      }
      const orderId = this.lastID;
      apiCache.delete('/api/orders');
      recordAudit('order.pending', req, 'success', { orderId, exchange, symbol, side, type, amount: numericAmount, estimatedUsd: estimated_usd });
      io.emit('order_pending', { id: orderId, exchange: preview.exchange, symbol: preview.symbol, side: preview.side, type: preview.type, amount: preview.amount, price: preview.price, estimatedCost: preview.estimatedCost, note: preview.note, status: 'pending' });
      res.json({ ok: true, id: orderId, data: preview });
    });
    stmt.finalize();
  } catch (err) {
    console.error('Pending order error', err.message || err);
    res.status(500).json({ ok: false, error: 'Pending order operation failed' });
  }
});

// POST /api/order/approve
// Called by Dashboard UI to approve a pending order (atomic claim + risk guard)
app.post('/api/order/approve', sensitiveLimiter, async (req, res) => {
  const { orderId } = req.body || {};
  const numericOrderId = parseInt(orderId, 10);
  if (isNaN(numericOrderId) || numericOrderId <= 0) {
    return res.status(400).json({ ok: false, error: 'Missing or invalid orderId' });
  }

  db.get('SELECT * FROM orders WHERE id = ?', [numericOrderId], async (err, order) => {
    if (err) {
      console.error('Database query failed:', err);
      return res.status(500).json({ ok: false, error: 'Database query failed' });
    }
    if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });
    if (order.status !== 'pending') return res.status(409).json({ ok: false, error: 'Order is not pending' });

    let savedParams = {};
    let savedEstimatedUsd = null;
    try {
      const parsedResp = order.response ? JSON.parse(order.response) : {};
      if (parsedResp && typeof parsedResp.params === 'object' && !Array.isArray(parsedResp.params)) {
        savedParams = parsedResp.params;
      }
      if (parsedResp && Number.isFinite(Number(parsedResp.estimatedCost)) && Number(parsedResp.estimatedCost) > 0) {
        savedEstimatedUsd = Number(parsedResp.estimatedCost);
      }
    } catch (_) {}

    try {
      const riskCheck = await evaluateOrderRisk({
        symbol: order.symbol,
        amount: Number(order.amount),
        price: order.price !== null ? Number(order.price) : null,
        estimatedUsd: savedEstimatedUsd
      });
      if (!riskCheck.allowed) {
        recordAudit('order.approve', req, 'blocked', { orderId: numericOrderId, symbol: order.symbol, reason: riskCheck.error });
        return res.status(riskCheck.httpStatus).json({ ok: false, error: riskCheck.error });
      }
    } catch (riskErr) {
      console.error('Risk check error:', riskErr);
      return res.status(500).json({ ok: false, error: 'Risk validation failed' });
    }

    // Atomically transition pending -> executing to prevent double-approval races
    db.run(
      "UPDATE orders SET status = 'executing' WHERE id = ? AND status = 'pending'",
      [numericOrderId],
      async function (claimErr) {
        if (claimErr) {
          console.error('DB claim error:', claimErr);
          return res.status(500).json({ ok: false, error: 'Database operation failed' });
        }
        if (this.changes === 0) {
          return res.status(409).json({ ok: false, error: 'Order is already being processed or no longer pending' });
        }

        try {
          const orderArgs = {
            exchange: order.exchange,
            symbol: order.symbol,
            side: order.side,
            type: order.type,
            amount: Number(order.amount),
            price: order.price !== null ? Number(order.price) : null,
            params: Object.assign({}, savedParams, { approval_token: DASHBOARD_PASSWORD })
          };

          const orderResp = await callMCP(mcpUrls.MCP_CCXT, 'execute_approved_order', orderArgs);
          if (orderResp && orderResp.error) {
            db.run("UPDATE orders SET status = 'pending' WHERE id = ?", [numericOrderId], () => {
              apiCache.delete('/api/orders');
              recordAudit('order.approve', req, 'rejected_upstream', { orderId: numericOrderId, error: orderResp.error });
              res.status(400).json({ ok: false, error: orderResp.error });
            });
            return;
          }

          db.run('UPDATE orders SET status = ?, response = ?, dry_run = 0 WHERE id = ?', ['placed', JSON.stringify(orderResp), numericOrderId], (uErr) => {
            if (uErr) {
              console.error('DB UPDATE error (placed):', uErr);
              return res.status(500).json({ ok: false, error: 'Database operation failed' });
            }
            apiCache.delete('/api/orders');
            const eventPayload = {
              id: numericOrderId,
              exchange: orderArgs.exchange,
              symbol: orderArgs.symbol,
              side: orderArgs.side,
              type: orderArgs.type,
              amount: orderArgs.amount,
              price: orderArgs.price,
              status: 'placed',
              response: JSON.stringify(orderResp)
            };
            io.emit('order_placed', eventPayload);
            io.emit('order_updated', eventPayload);
            recordAudit('order.approve', req, 'success', { orderId: numericOrderId, exchange: orderArgs.exchange, symbol: orderArgs.symbol, amount: orderArgs.amount });
            res.json({ ok: true, data: orderResp });
          });
        } catch (apiErr) {
          console.error('Execute error', apiErr);
          db.run('UPDATE orders SET status = ?, response = ? WHERE id = ?', ['error', 'Order execution failed', numericOrderId], (eErr) => {
            if (eErr) {
              console.error('DB UPDATE error (error status):', eErr);
            }
            apiCache.delete('/api/orders');
            io.emit('order_updated', { id: numericOrderId, status: 'error', response: 'Order execution failed' });
            recordAudit('order.approve', req, 'error', { orderId: numericOrderId });
            res.status(500).json({ ok: false, error: 'Order approval failed' });
          });
        }
      }
    );
  });
});

// POST /api/order/reject
// Called by Dashboard UI to reject a pending HITL order
app.post('/api/order/reject', sensitiveLimiter, (req, res) => {
  const { orderId, reason } = req.body || {};
  const numericOrderId = parseInt(orderId, 10);
  if (isNaN(numericOrderId) || numericOrderId <= 0) {
    return res.status(400).json({ ok: false, error: 'Missing or invalid orderId' });
  }
  const safeReason = (typeof reason === 'string' ? reason.trim().slice(0, 500) : '') || 'Rejected by operator';
  const rejectedPayload = JSON.stringify({ status: 'rejected', reason: safeReason, rejectedAt: new Date().toISOString() });

  db.run(
    "UPDATE orders SET status = 'rejected', response = ? WHERE id = ? AND status = 'pending'",
    [rejectedPayload, numericOrderId],
    function (err) {
      if (err) {
        console.error('DB reject error:', err);
        return res.status(500).json({ ok: false, error: 'Database operation failed' });
      }
      if (this.changes === 0) {
        return res.status(409).json({ ok: false, error: 'Order not found or not pending' });
      }
      apiCache.delete('/api/orders');
      io.emit('order_updated', { id: numericOrderId, status: 'rejected', response: rejectedPayload });
      recordAudit('order.reject', req, 'success', { orderId: numericOrderId, reason: safeReason });
      return res.json({ ok: true, id: numericOrderId, status: 'rejected', reason: safeReason });
    }
  );
});

// GET /api/risk/status
app.get('/api/risk/status', async (req, res) => {
  try {
    const status = await getRiskStatusData();
    res.json({ ok: true, data: status });
  } catch (err) {
    console.error('Risk status error:', err);
    res.status(500).json({ ok: false, error: 'Failed to load risk status' });
  }
});

// PUT /api/risk/config
app.put('/api/risk/config', sensitiveLimiter, (req, res) => {
  const { maxOrderUsd, maxDailyUsd, allowedPairs, blockedSymbols } = req.body || {};
  const maxOrder = Number(maxOrderUsd);
  const maxDaily = Number(maxDailyUsd);
  if (!Number.isFinite(maxOrder) || maxOrder <= 0 || maxOrder > 1e8) {
    return res.status(400).json({ ok: false, error: 'maxOrderUsd must be a positive number' });
  }
  if (!Number.isFinite(maxDaily) || maxDaily <= 0 || maxDaily > 1e9) {
    return res.status(400).json({ ok: false, error: 'maxDailyUsd must be a positive number' });
  }
  if (maxDaily < maxOrder) {
    return res.status(400).json({ ok: false, error: 'maxDailyUsd must be greater than or equal to maxOrderUsd' });
  }

  const normalizePairsInput = (val) => {
    if (Array.isArray(val)) return val.map(v => String(v).trim().toUpperCase()).filter(Boolean).slice(0, 100).join(',');
    if (typeof val === 'string') return parseCsvList(val).slice(0, 100).join(',');
    return '';
  };

  const allowedStr = normalizePairsInput(allowedPairs);
  const blockedStr = normalizePairsInput(blockedSymbols);

  db.run(
    `UPDATE risk_config
     SET max_order_usd = ?, max_daily_usd = ?, allowed_pairs = ?, blocked_symbols = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`,
    [maxOrder, maxDaily, allowedStr, blockedStr],
    async (err) => {
      if (err) {
        console.error('Risk config update failed:', err);
        return res.status(500).json({ ok: false, error: 'Failed to update risk configuration' });
      }
      try {
        const updated = await getRiskStatusData();
        io.emit('risk_updated', updated);
        recordAudit('risk.config_update', req, 'success', {
          maxOrderUsd: maxOrder,
          maxDailyUsd: maxDaily,
          allowedPairs: updated.allowedPairs,
          blockedSymbols: updated.blockedSymbols
        });
        res.json({ ok: true, data: updated });
      } catch (readErr) {
        res.status(500).json({ ok: false, error: 'Risk config saved but reload failed' });
      }
    }
  );
});

// POST /api/risk/kill-switch
app.post('/api/risk/kill-switch', sensitiveLimiter, (req, res) => {
  const { active, reason, haltBots } = req.body || {};
  if (typeof active !== 'boolean') {
    return res.status(400).json({ ok: false, error: 'active boolean is required' });
  }
  const safeReason = typeof reason === 'string' ? reason.trim().slice(0, 240) : '';
  const updatedAt = new Date().toISOString();

  db.run(
    `UPDATE risk_config
     SET kill_switch = ?, kill_switch_reason = ?, kill_switch_updated_at = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`,
    [active ? 1 : 0, safeReason, updatedAt],
    async (err) => {
      if (err) {
        console.error('Kill switch update failed:', err);
        return res.status(500).json({ ok: false, error: 'Failed to update kill switch' });
      }
      const botResults = {};
      if (active && haltBots) {
        const haltTasks = [
          { key: 'freqtrade', url: mcpUrls.MCP_FREQTRADE, tool: 'stopbuy', args: {} },
          { key: 'octobot', url: mcpUrls.MCP_OCTOBOT, tool: 'stop_bot', args: {} },
          {
            key: 'notifier',
            url: mcpUrls.MCP_NOTIFIER,
            tool: 'send_telegram',
            args: { message: `[EMERGENCY KILL SWITCH] Trading halted. Reason: ${safeReason || 'Manual operator trigger'}` }
          }
        ];
        await Promise.allSettled(
          haltTasks.map(async (t) => {
            try {
              await callMCP(t.url, t.tool, t.args, { timeoutMs: 3000, noCache: true });
              botResults[t.key] = 'ok';
            } catch (_) {
              botResults[t.key] = 'unreachable';
            }
          })
        );
      }

      try {
        const status = await getRiskStatusData();
        io.emit('risk_updated', status);
        recordAudit(active ? 'risk.kill_switch_on' : 'risk.kill_switch_off', req, 'success', {
          reason: safeReason,
          haltBots: Boolean(active && haltBots),
          botResults
        });
        res.json({ ok: true, data: status, botResults });
      } catch (readErr) {
        res.status(500).json({ ok: false, error: 'Kill switch updated but status reload failed' });
      }
    }
  );
});

// GET /api/system/health — Lightweight 13-node MCP mesh probe + backend telemetry
app.get('/api/system/health', async (req, res) => {
  const dbStart = Date.now();
  const dbHealth = await new Promise((resolve) => {
    db.get('SELECT 1 AS ok', [], (err) => {
      resolve({ status: err ? 'error' : 'ok', latencyMs: Date.now() - dbStart });
    });
  });

  const nodes = await Promise.all(
    Object.entries(mcpUrls).map(async ([name, url]) => {
      const started = Date.now();
      const breaker = getCircuitState(url);
      try {
        await callMCP(url, 'ping', {}, { timeoutMs: 2500, noCache: true, bypassCircuitBreaker: true });
        return {
          name,
          status: 'online',
          latencyMs: Date.now() - started,
          circuitBreaker: getCircuitState(url).state
        };
      } catch (err) {
        return {
          name,
          status: 'offline',
          latencyMs: Date.now() - started,
          circuitBreaker: breaker.state
        };
      }
    })
  );

  const onlineCount = nodes.filter(n => n.status === 'online').length;
  const totalCache = metrics.mcpCacheHits + metrics.mcpCacheMisses;
  const mem = process.memoryUsage();
  let killSwitch = false;
  try {
    const rStatus = await getRiskStatusData();
    killSwitch = rStatus.killSwitch;
  } catch (_) {}

  res.json({
    ok: true,
    timestamp: new Date().toISOString(),
    summary: {
      onlineNodes: onlineCount,
      totalNodes: nodes.length,
      overallStatus: dbHealth.status !== 'ok' ? 'degraded' : (onlineCount === nodes.length ? 'healthy' : 'partial')
    },
    backend: {
      uptimeSeconds: Math.round(process.uptime()),
      memoryRssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
      db: dbHealth,
      wsClients: io.engine ? io.engine.clientsCount : 0,
      activeSessions: activeSessions.size,
      cacheHitRatio: totalCache > 0 ? Math.round((metrics.mcpCacheHits / totalCache) * 1000) / 10 : 0,
      mcpCacheSize: mcpCache.size,
      apiCacheSize: apiCache.size,
      killSwitch
    },
    nodes
  });
});

// GET /api/metrics — JSON or Prometheus exposition format
app.get('/api/metrics', async (req, res) => {
  const mem = process.memoryUsage();
  const wsClients = io.engine ? io.engine.clientsCount : 0;
  let killSwitchVal = 0;
  let dailyUsd = 0;
  try {
    const r = await getRiskStatusData();
    killSwitchVal = r.killSwitch ? 1 : 0;
    dailyUsd = r.dailyExecutedUsd;
  } catch (_) {}

  const openBreakers = Array.from(mcpCircuitBreakers.values()).filter(b => b.state === 'open').length;

  if (req.query.format === 'prometheus') {
    const lines = [
      '# HELP crypto_mcp_uptime_seconds Backend process uptime in seconds.',
      '# TYPE crypto_mcp_uptime_seconds gauge',
      `crypto_mcp_uptime_seconds ${Math.round(process.uptime())}`,
      '# HELP crypto_mcp_requests_total Total HTTP requests processed.',
      '# TYPE crypto_mcp_requests_total counter',
      `crypto_mcp_requests_total ${metrics.totalRequests}`,
      '# HELP crypto_mcp_errors_total Total HTTP error responses (status >= 400).',
      '# TYPE crypto_mcp_errors_total counter',
      `crypto_mcp_errors_total ${metrics.errorResponses}`,
      '# HELP crypto_mcp_upstream_calls_total Total upstream MCP RPC calls.',
      '# TYPE crypto_mcp_upstream_calls_total counter',
      `crypto_mcp_upstream_calls_total ${metrics.mcpCalls}`,
      '# HELP crypto_mcp_upstream_errors_total Total upstream MCP RPC errors.',
      '# TYPE crypto_mcp_upstream_errors_total counter',
      `crypto_mcp_upstream_errors_total ${metrics.mcpErrors}`,
      '# HELP crypto_mcp_cache_hits_total MCP cache hits.',
      '# TYPE crypto_mcp_cache_hits_total counter',
      `crypto_mcp_cache_hits_total ${metrics.mcpCacheHits}`,
      '# HELP crypto_mcp_cache_misses_total MCP cache misses.',
      '# TYPE crypto_mcp_cache_misses_total counter',
      `crypto_mcp_cache_misses_total ${metrics.mcpCacheMisses}`,
      '# HELP crypto_mcp_circuit_breakers_open Number of open upstream MCP circuit breakers.',
      '# TYPE crypto_mcp_circuit_breakers_open gauge',
      `crypto_mcp_circuit_breakers_open ${openBreakers}`,
      '# HELP crypto_mcp_ws_clients Active Socket.IO client connections.',
      '# TYPE crypto_mcp_ws_clients gauge',
      `crypto_mcp_ws_clients ${wsClients}`,
      '# HELP crypto_mcp_active_sessions Active authenticated dashboard sessions.',
      '# TYPE crypto_mcp_active_sessions gauge',
      `crypto_mcp_active_sessions ${activeSessions.size}`,
      '# HELP crypto_mcp_memory_rss_bytes Process resident set size in bytes.',
      '# TYPE crypto_mcp_memory_rss_bytes gauge',
      `crypto_mcp_memory_rss_bytes ${mem.rss}`,
      '# HELP crypto_mcp_kill_switch_active Whether emergency kill switch is active (1=halted, 0=live).',
      '# TYPE crypto_mcp_kill_switch_active gauge',
      `crypto_mcp_kill_switch_active ${killSwitchVal}`,
      '# HELP crypto_mcp_daily_executed_usd Executed order notional today in USD.',
      '# TYPE crypto_mcp_daily_executed_usd gauge',
      `crypto_mcp_daily_executed_usd ${dailyUsd}`
    ];
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return res.send(lines.join('\n') + '\n');
  }

  return res.json({
    ok: true,
    data: {
      uptimeSeconds: Math.round(process.uptime()),
      totalRequests: metrics.totalRequests,
      errorResponses: metrics.errorResponses,
      mcpCalls: metrics.mcpCalls,
      mcpErrors: metrics.mcpErrors,
      mcpCacheHits: metrics.mcpCacheHits,
      mcpCacheMisses: metrics.mcpCacheMisses,
      apiCacheHits: metrics.apiCacheHits,
      apiCacheMisses: metrics.apiCacheMisses,
      openCircuitBreakers: openBreakers,
      wsClients,
      activeSessions: activeSessions.size,
      memoryRssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      killSwitch: Boolean(killSwitchVal),
      dailyExecutedUsd: dailyUsd
    }
  });
});

// GET /api/audit — Immutable audit trail
app.get('/api/audit', (req, res) => {
  const rawLimit = parseInt(req.query.limit, 10);
  const limit = (!isNaN(rawLimit) && rawLimit > 0) ? Math.min(rawLimit, 200) : 50;
  const action = typeof req.query.action === 'string' ? req.query.action.trim().slice(0, 80) : '';

  const sql = action
    ? 'SELECT id, created_at, action, actor, request_id, status, details FROM audit_logs WHERE action = ? ORDER BY id DESC LIMIT ?'
    : 'SELECT id, created_at, action, actor, request_id, status, details FROM audit_logs ORDER BY id DESC LIMIT ?';
  const params = action ? [action, limit] : [limit];

  db.all(sql, params, (err, rows) => {
    if (err) {
      console.error('Audit log query failed:', err);
      return res.status(500).json({ ok: false, error: 'Failed to load audit logs' });
    }
    res.json({ ok: true, data: rows || [] });
  });
});

// GET /api/orders/export — CSV or JSON compliance export with formula-injection neutralization
app.get('/api/orders/export', (req, res) => {
  const format = String(req.query.format || 'csv').toLowerCase();
  if (format !== 'csv' && format !== 'json') {
    return res.status(400).json({ ok: false, error: 'format must be csv or json' });
  }

  db.all(
    `SELECT o.id, o.created_at, o.exchange, o.symbol, o.side, o.type, o.amount, o.price, o.dry_run, o.status, r.explanation as reasoning
     FROM orders o
     LEFT JOIN reasoning r ON o.id = r.trade_id
     ORDER BY o.created_at DESC
     LIMIT 1000`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Export query failed:', err);
        return res.status(500).json({ ok: false, error: 'Failed to export orders' });
      }
      const list = rows || [];
      recordAudit('orders.export', req, 'success', { format, count: list.length });

      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="crypto-mcp-orders.json"');
        return res.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: list.length, orders: list }, null, 2));
      }

      const headers = ['id', 'created_at', 'exchange', 'symbol', 'side', 'type', 'amount', 'price', 'dry_run', 'status', 'reasoning'];
      const csvLines = [headers.join(',')];
      for (const row of list) {
        csvLines.push(headers.map(h => sanitizeCsvCell(row[h])).join(','));
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="crypto-mcp-orders.csv"');
      return res.send(csvLines.join('\n') + '\n');
    }
  );
});

// POST /api/order/reasoning
// Log AI reasoning for a specific order.
// Security Fix: Added sensitiveLimiter to prevent DoS attacks on the endpoint
app.post('/api/order/reasoning', sensitiveLimiter, (req, res) => {
  const { trade_id, explanation } = req.body || {};
  if ((typeof trade_id !== 'string' && typeof trade_id !== 'number') || typeof explanation !== 'string') return res.status(400).json({ ok: false, error: 'Invalid types for trade_id or explanation' });
  const tradeIdStr = String(trade_id);
  if (!tradeIdStr || !explanation) return res.status(400).json({ ok: false, error: 'Missing trade_id or explanation' });
  if (tradeIdStr.length > 50 || explanation.length > 10000) return res.status(400).json({ ok: false, error: 'Input length limit exceeded' });

  db.run('INSERT INTO reasoning (trade_id, explanation) VALUES (?, ?)', [tradeIdStr, explanation], function(err) {
    if (err) {
      console.error('Database insert failed:', err);
      return res.status(500).json({ ok: false, error: 'Database operation failed' });
    }
    apiCache.delete('/api/orders');
    res.json({ ok: true });
  });
});

app.get('/api/orders', (req, res) => {
  // Optimization: Added in-memory API caching for high-frequency polling endpoints.
  // Impact: Reduces SQLite database load and query latency during heavy frontend polling.
  const cacheKey = '/api/orders';
  const cached = getFromCache(cacheKey);
  if (cached) return res.json(cached);

  db.all(`
    SELECT o.*, r.explanation as reasoning
    FROM orders o
    LEFT JOIN reasoning r ON o.id = r.trade_id
    ORDER BY o.created_at DESC
    LIMIT 100
  `, [], (err, rows) => {
    // Graceful fallback if reasoning table doesn't exist yet
    if (err && err.message.includes('no such table: reasoning')) {
      db.all('SELECT * FROM orders ORDER BY created_at DESC LIMIT 100', [], (err2, rows2) => {
        if (err2) {
          console.error('Database query failed:', err2);
          return res.status(500).json({ ok:false, error: 'Database query failed' });
        }
        const responseData = { ok:true, data: rows2 };
        setInCache(cacheKey, responseData);
        return res.json(responseData);
      });
      return;
    }
    if (err) {
      console.error('Database query failed:', err);
      return res.status(500).json({ ok:false, error: 'Database query failed' });
    }
    const responseData = { ok:true, data: rows };
    setInCache(cacheKey, responseData);
    res.json(responseData);
  });
});

module.exports = { app, server, db };
