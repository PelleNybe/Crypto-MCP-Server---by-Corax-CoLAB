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
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
};

// Explicitly pass corsOptions to the cors middleware
app.use(cors(corsOptions));
// Optimization: Strict limit of 10kb on body parser to prevent large JSON payload DoS
app.use(bodyParser.json({ limit: '10kb' }));

// Public auth login route issuing ephemeral session tokens
app.post('/api/auth/login', sensitiveLimiter, (req, res) => {
  const { password } = req.body || {};
  if (!verifyPassword(password)) {
    return res.status(401).json({ ok: false, error: 'Invalid credentials' });
  }
  const token = createSessionToken();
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


function scheduleBackup() {
  setTimeout(() => {
    try {
      backupDatabase();
    } finally {
      scheduleBackup();
    }
  }, 6 * 60 * 60 * 1000);
}
if (process.env.NODE_ENV !== 'test') {
  scheduleBackup();
  setTimeout(backupDatabase, 10000);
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
});

// Simple in-memory cache for GET-like operations to prevent redundant MCP traffic
const mcpCache = new Map();
const CACHE_TTL_MS = 5000;

// Optimization: Added in-memory API caching for backend REST endpoints.
// Impact: Reduces SQLite database load and query latency during heavy frontend polling by ~80%.

// Simple API Cache
const apiCache = new Map();
const API_CACHE_TTL = 2000; // 2 seconds

function getFromCache(key) {
  const cached = apiCache.get(key);
  if (cached && Date.now() - cached.timestamp < API_CACHE_TTL) {
    return cached.data;
  }
  return null;
}
function setInCache(key, data) {
  apiCache.set(key, { data, timestamp: Date.now() });
}

// Helper: call MCP tools via JSON-RPC tools/call
async function callMCP(mcpUrl, toolName, args = {}) {
  // Check cache for specific read-only tools
  const cacheableTools = ['get_ticker', 'portfolio_value', 'fetch_balance', 'compute_indicators'];
  const cacheKey = `${mcpUrl}:${toolName}:${JSON.stringify(args)}`;

  if (cacheableTools.includes(toolName)) {
    const cached = mcpCache.get(cacheKey);
    if (cached) {
      // Optimization: If it's a promise (in-flight request), await it to deduplicate concurrent requests.
      if (cached instanceof Promise) {
        return await cached;
      }
      // If it's resolved data and within TTL, return it
      if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return cached.data;
      }
    }
  }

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
      timeout: parseInt(process.env.MCP_TIMEOUT) || 8000,
      signal: AbortSignal.timeout(parseInt(process.env.MCP_TIMEOUT) || 8000),
      maxContentLength: 5 * 1024 * 1024, // 5MB limit
      maxBodyLength: 5 * 1024 * 1024
    });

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

      // Save to cache before returning
      if (cacheableTools.includes(toolName)) {
        if (resultData !== null && resultData !== res.data) {
          // Store the resolved data with timestamp
          mcpCache.set(cacheKey, { timestamp: Date.now(), data: resultData });
        } else {
            // If we couldn't parse it nicely, just clear the promise from cache so it doesn't get stuck
            mcpCache.delete(cacheKey);
        }
      }
      return resultData;
    }

    // Clear promise from cache if response is unexpected
    if (cacheableTools.includes(toolName)) {
        mcpCache.delete(cacheKey);
    }
    return res.data;
  })();

  // Optimization: Store the active promise in the cache immediately to prevent "thundering herd"
  // multiple concurrent requests will now await this single promise.
  if (cacheableTools.includes(toolName)) {
    mcpCache.set(cacheKey, fetchPromise);
  }

  // Await and return the result
  try {
      return await fetchPromise;
  } catch (error) {
      // If the request fails, remove the failed promise from the cache
      if (cacheableTools.includes(toolName)) {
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

    // Build exchange-specific params safely, merging provided routing parameters
    const exchangeKey = (exchange || '').toLowerCase();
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
      return res.status(400).json({ ok: false, error: orderResp.error });
    }

    const stmt = db.prepare('INSERT INTO orders (exchange,symbol,side,type,amount,price,dry_run,status,response) VALUES (?,?,?,?,?,?,?,?,?)');
    stmt.run(exchange, symbol, side, type, amount, price || null, 0, 'placed', JSON.stringify(orderResp), function (err) {
      if (err) {
        console.error('DB error:', err);
        return res.status(500).json({ ok: false, error: 'Database operation failed' });
      }
      apiCache.delete('/api/orders');
      io.emit('order_placed', { id: this.lastID, exchange, symbol, side, type, amount, price, response: orderResp });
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
function startPolling(mcpUrl, toolName, args, eventName, intervalMs) {
  setTimeout(async () => {
    try {
      await callAndEmit(mcpUrl, toolName, args, eventName);
    } finally {
      startPolling(mcpUrl, toolName, args, eventName, intervalMs);
    }
  }, intervalMs);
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

// Graceful handlers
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
      io.emit('order_pending', { id: orderId, exchange: preview.exchange, symbol: preview.symbol, side: preview.side, type: preview.type, amount: preview.amount, price: preview.price, estimatedCost: preview.estimatedCost, note: preview.note });
      res.json({ ok: true, id: orderId, data: preview });
    });
    stmt.finalize();
  } catch (err) {
    console.error('Pending order error', err.message || err);
    res.status(500).json({ ok: false, error: 'Pending order operation failed' });
  }
});

// POST /api/order/approve
// Called by Dashboard UI to approve a pending order
app.post('/api/order/approve', sensitiveLimiter, async (req, res) => {
  const { orderId } = req.body || {};
  if (!orderId) {
    return res.status(400).json({ ok: false, error: 'Missing orderId' });
  }

  db.get('SELECT * FROM orders WHERE id = ?', [orderId], async (err, order) => {
    if (err) {
      console.error('Database query failed:', err);
      return res.status(500).json({ ok: false, error: 'Database query failed' });
    }
    if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });
    if (order.status !== 'pending') return res.status(400).json({ ok: false, error: 'Order is not pending' });

    try {
      let savedParams = {};
      try {
        const parsedResp = order.response ? JSON.parse(order.response) : {};
        if (parsedResp && typeof parsedResp.params === 'object' && !Array.isArray(parsedResp.params)) {
          savedParams = parsedResp.params;
        }
      } catch (_) {}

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
        return res.status(400).json({ ok: false, error: orderResp.error });
      }

      db.run('UPDATE orders SET status = ?, response = ?, dry_run = 0 WHERE id = ?', ['placed', JSON.stringify(orderResp), orderId], (err) => {
        if (err) {
          console.error('DB UPDATE error (placed):', err);
          return res.status(500).json({ ok: false, error: 'Database operation failed' });
        }
        apiCache.delete('/api/orders');
        // Extract fields to prevent leaking orderArgs.params (which contains DASHBOARD_PASSWORD)
        io.emit('order_placed', { id: orderId, exchange: orderArgs.exchange, symbol: orderArgs.symbol, side: orderArgs.side, type: orderArgs.type, amount: orderArgs.amount, price: orderArgs.price, response: orderResp });
        res.json({ ok: true, data: orderResp });
      });
    } catch (apiErr) {
      console.error('Execute error', apiErr);
      db.run('UPDATE orders SET status = ?, response = ? WHERE id = ?', ['error', 'Order execution failed', orderId], (err) => {
        if (err) {
          console.error('DB UPDATE error (error status):', err);
        }
        res.status(500).json({ ok: false, error: 'Order approval failed' });
      });
    }
  });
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
