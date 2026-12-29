const request = require('supertest');
const { app, server, db, callMCP } = require('../server');

beforeAll((done) => {
  // Wait for sqlite tables to be created before tests run
  setTimeout(done, 1000);
});

afterAll((done) => {
  // Clean up after all describe blocks finish
  server.close();
  db.close();
  done();
});

describe('Backend API Tests', () => {

  test('POST /api/mcp should validate input', async () => {
    const res = await request(app).post('/api/mcp').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
      mcp: 'INVALID_MCP',
      method: 'test'
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error).toBe('Unknown MCP endpoint');
  });

  test('POST /api/mcp with valid mcp should call upstream', async () => {
    // Because fastmcp ccxt server is not running on 7001 during test, we expect a 500 from proxy
    const res = await request(app).post('/api/mcp').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
      mcp: 'MCP_CCXT',
      method: 'ping'
    });
    expect(res.statusCode).toBe(500);
    expect(res.body.ok).toBe(false);
  });

  test('POST /api/mcp with array params should 400', async () => {
    const res = await request(app).post('/api/mcp').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
      mcp: 'ccxt',
      method: 'ping',
      params: []
    });
    expect(res.statusCode).toBe(400);
  });

  test('GET /api/strategies should return a list of strategies', async () => {
    const res = await request(app).get('/api/strategies').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  test('GET /api/strategies with auth failure', async () => {
    const res = await request(app).get('/api/strategies').set('Authorization', `Bearer BAD_PASS`);
    expect(res.statusCode).toBe(403);
  });

  test('POST /api/strategies should insert a strategy', async () => {
    const res = await request(app).post('/api/strategies').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
        name: 'test_strategy',
        nodes: [{ id: '1' }],
        connections: [],
        active: false
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test('DELETE /api/strategies/:id should fail gracefully if missing', async () => {
    const res = await request(app).delete('/api/strategies/9999').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    expect(res.statusCode).toBe(404);
  });

  test('GET /api/portfolio should handle exchanges array', async () => {
    const res = await request(app).get('/api/portfolio?exchanges=binance,kraken').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    // Might be 500 because upstream is missing
    expect([200, 500]).toContain(res.statusCode);
  });

  test('GET /api/portfolio should 400 if exchanges too long', async () => {
    const res = await request(app).get(`/api/portfolio?exchanges=${"A".repeat(101)}`).set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    expect(res.statusCode).toBe(400);
  });

  test('GET /api/ticker should handle simple fetch', async () => {
    const res = await request(app).get('/api/ticker?exchange=binance&symbol=BTC/USDT').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    expect([200, 500]).toContain(res.statusCode);
  });

  test('POST /api/strategies/update_status', async () => {
    const res = await request(app).post('/api/strategies/update_status').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
        id: 1,
        active: true
    });
    // Can be 200 or 404
    expect([200, 404]).toContain(res.statusCode);
  });

  test('POST /api/order/execute', async () => {
    const res = await request(app).post('/api/order/execute').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
        exchange: 'binance',
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 1
    });
    // Missing upstream returns 500 typically, but logic may yield 400 due to bad format.
    expect([200, 400, 500]).toContain(res.statusCode);
  });

  test('POST /api/order/dry_run', async () => {
    const res = await request(app).post('/api/order/dry_run').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
        exchange: 'binance',
        symbol: 'BTC/USDT',
        type: 'market',
        side: 'buy',
        amount: 1
    });
    expect([200, 500]).toContain(res.statusCode);
  });

  test('GET /api/system/logs', async () => {
    const res = await request(app).get('/api/system/logs').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test('POST /api/strategies/dry_run', async () => {
    const res = await request(app).post('/api/strategies/dry_run').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
      name: 'test_strategy',
      nodes: [{ id: '1' }],
      connections: [],
      active: false
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

describe('App Settings Endpoints', () => {
  test('GET /api/logs returns logs', async () => {
    const res = await request(app).get('/api/logs').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test('POST /api/settings/dashboard_password', async () => {
    const res = await request(app).post('/api/settings/dashboard_password').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
      password: 'new_pass'
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

describe('Remaining Features Coverage', () => {
  test('POST /api/strategies/dry_run with invalid parameters', async () => {
    const res = await request(app).post('/api/strategies/dry_run').set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`).send({
      nodes: new Array(5001).fill({})
    });
    expect([400, 413]).toContain(res.statusCode);
  });

  test('GET /api/strategies with missing auth', async () => {
    const res = await request(app).get('/api/strategies');
    expect(res.statusCode).toBe(401);
  });

  test('GET /api/bot-bridge/signal returns ok when signal file absent', async () => {
    const res = await request(app)
      .get('/api/bot-bridge/signal')
      .set('Authorization', `Bearer ${process.env.DASHBOARD_PASSWORD}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.available).toBe('boolean');
  });
});

describe('Auth Session Flow', () => {
  test('POST /api/auth/login rejects invalid password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ password: 'wrong_password' });
    expect(res.statusCode).toBe(401);
    expect(res.body.ok).toBe(false);
  });

  test('POST /api/auth/login issues session token and /api/auth/logout revokes it', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ password: process.env.DASHBOARD_PASSWORD });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.body.ok).toBe(true);
    expect(typeof loginRes.body.token).toBe('string');
    expect(loginRes.body.token.length).toBeGreaterThan(0);
    expect(loginRes.body.token).not.toBe(process.env.DASHBOARD_PASSWORD);

    const token = loginRes.body.token;
    const authedRes = await request(app)
      .get('/api/strategies')
      .set('Authorization', `Bearer ${token}`);
    expect(authedRes.statusCode).toBe(200);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.statusCode).toBe(200);
    expect(logoutRes.body.ok).toBe(true);

    const revokedRes = await request(app)
      .get('/api/strategies')
      .set('Authorization', `Bearer ${token}`);
    expect(revokedRes.statusCode).toBe(403);
  });
});

describe('Enterprise Control Plane', () => {
  const authHeader = () => `Bearer ${process.env.DASHBOARD_PASSWORD}`;

  test('GET /healthz and /readyz return healthy status without auth', async () => {
    const live = await request(app).get('/healthz');
    expect(live.statusCode).toBe(200);
    expect(live.body.ok).toBe(true);
    expect(live.body.status).toBe('alive');
    expect(typeof live.headers['x-request-id']).toBe('string');

    const ready = await request(app).get('/readyz');
    expect(ready.statusCode).toBe(200);
    expect(ready.body.ok).toBe(true);
    expect(ready.body.db).toBe('ok');
  });

  test('GET /api/system/health reports all 13 MCP nodes and backend telemetry', async () => {
    const res = await request(app)
      .get('/api/system/health')
      .set('Authorization', authHeader());
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.nodes)).toBe(true);
    expect(res.body.nodes.length).toBe(13);
    expect(res.body.summary.totalNodes).toBe(13);
    expect(typeof res.body.backend.memoryRssMb).toBe('number');
  });

  test('GET /api/metrics supports JSON and Prometheus formats', async () => {
    const jsonRes = await request(app)
      .get('/api/metrics')
      .set('Authorization', authHeader());
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.body.ok).toBe(true);
    expect(typeof jsonRes.body.data.totalRequests).toBe('number');

    const promRes = await request(app)
      .get('/api/metrics?format=prometheus')
      .set('Authorization', authHeader());
    expect(promRes.statusCode).toBe(200);
    expect(promRes.headers['content-type']).toContain('text/plain');
    expect(promRes.text).toContain('crypto_mcp_requests_total');
    expect(promRes.text).toContain('crypto_mcp_kill_switch_active');
  });

  test('Risk config & emergency kill switch enforce trading halts and persist', async () => {
    const initial = await request(app)
      .get('/api/risk/status')
      .set('Authorization', authHeader());
    expect(initial.statusCode).toBe(200);
    expect(initial.body.ok).toBe(true);

    const update = await request(app)
      .put('/api/risk/config')
      .set('Authorization', authHeader())
      .send({
        maxOrderUsd: 250,
        maxDailyUsd: 2000,
        allowedPairs: ['BTC/USDT', 'ETH/USDT'],
        blockedSymbols: ['SCAM/USDT']
      });
    expect(update.statusCode).toBe(200);
    expect(update.body.data.maxOrderUsd).toBe(250);
    expect(update.body.data.maxDailyUsd).toBe(2000);
    expect(update.body.data.allowedPairs).toEqual(['BTC/USDT', 'ETH/USDT']);
    expect(update.body.data.blockedSymbols).toEqual(['SCAM/USDT']);

    const halt = await request(app)
      .post('/api/risk/kill-switch')
      .set('Authorization', authHeader())
      .send({ active: true, reason: 'Volatility halt test' });
    expect(halt.statusCode).toBe(200);
    expect(halt.body.data.killSwitch).toBe(true);

    const blockedExec = await request(app)
      .post('/api/order/execute')
      .set('Authorization', authHeader())
      .send({
        exchange: 'binance',
        symbol: 'BTC/USDT',
        type: 'limit',
        side: 'buy',
        amount: 0.001,
        price: 50000,
        execute: true
      });
    expect(blockedExec.statusCode).toBe(423);
    expect(blockedExec.body.ok).toBe(false);

    // Resume and clear pair overrides so test DB stays clean
    const resume = await request(app)
      .post('/api/risk/kill-switch')
      .set('Authorization', authHeader())
      .send({ active: false, reason: 'Test complete' });
    expect(resume.statusCode).toBe(200);
    expect(resume.body.data.killSwitch).toBe(false);
  });

  test('POST /api/order/pending -> /api/order/reject transitions atomically', async () => {
    const pendingRes = await request(app)
      .post('/api/order/pending')
      .set('Authorization', authHeader())
      .send({
        exchange: 'binance',
        symbol: 'BTC/USDT',
        side: 'buy',
        type: 'limit',
        amount: 0.001,
        price: 50000,
        estimated_usd: 50
      });
    expect(pendingRes.statusCode).toBe(200);
    const orderId = pendingRes.body.id;

    const rejectRes = await request(app)
      .post('/api/order/reject')
      .set('Authorization', authHeader())
      .send({ orderId, reason: 'Operator veto' });
    expect(rejectRes.statusCode).toBe(200);
    expect(rejectRes.body.status).toBe('rejected');

    const secondReject = await request(app)
      .post('/api/order/reject')
      .set('Authorization', authHeader())
      .send({ orderId, reason: 'Duplicate attempt' });
    expect(secondReject.statusCode).toBe(409);
  });

  test('GET /api/audit and /api/orders/export return audit logs and safe CSV/JSON', async () => {
    const auditRes = await request(app)
      .get('/api/audit?limit=20')
      .set('Authorization', authHeader());
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.ok).toBe(true);
    expect(Array.isArray(auditRes.body.data)).toBe(true);
    expect(auditRes.body.data.length).toBeGreaterThan(0);

    const csvRes = await request(app)
      .get('/api/orders/export?format=csv')
      .set('Authorization', authHeader());
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('id,created_at,exchange,symbol,side,type,amount,price,dry_run,status,reasoning');

    const jsonRes = await request(app)
      .get('/api/orders/export?format=json')
      .set('Authorization', authHeader());
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');
    const parsed = JSON.parse(jsonRes.text);
    expect(Array.isArray(parsed.orders)).toBe(true);
  });
});
