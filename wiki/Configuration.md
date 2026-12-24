⚙️ Configuration: .env (backend)

Copy and edit `/home/pelle/cryptomcpserver/gui/backend/.env.example` → `.env` (or use the root `.env.example` when running the full MCP stack / Docker Compose):

```env
PORT=4000
DASHBOARD_PASSWORD=your_secure_password_here
# ALLOWED_ORIGINS=http://localhost:5173,http://localhost:4000

MCP_CCXT=http://127.0.0.1:7001/mcp
MCP_ONCHAIN=http://127.0.0.1:7002/mcp
MCP_TA=http://127.0.0.1:7003/mcp
MCP_PORTFOLIO=http://127.0.0.1:7004/mcp
MCP_NOTIFIER=http://127.0.0.1:7005/mcp
MCP_COINGECKO=http://127.0.0.1:7010/mcp
MCP_FREQTRADE=http://127.0.0.1:7011/mcp
MCP_OCTOBOT=http://127.0.0.1:7012/mcp
MCP_HUMMINGBOT=http://127.0.0.1:7013/mcp
MCP_SUPERALGOS=http://127.0.0.1:7014/mcp
MCP_LLM=http://127.0.0.1:7015/mcp
MCP_NEWS=http://127.0.0.1:7017/mcp
MCP_HEADLINEARENA=http://127.0.0.1:7018/mcp
```

* `DASHBOARD_PASSWORD` — **Required** password used to authenticate dashboard login (`POST /api/auth/login`), `/api/*` requests, WebSocket handshakes, and live trade approvals.
* `ALLOWED_ORIGINS` — Comma-separated CORS origin allowlist (defaults to localhost/127.0.0.1 origins on ports `5173`, `4000`, `80`).
* `MCP_CCXT` / `MCP_PORTFOLIO` / `MCP_*` — Local MCP HTTP JSON-RPC endpoints.
* `PORT` — Backend port (default `4000`).
