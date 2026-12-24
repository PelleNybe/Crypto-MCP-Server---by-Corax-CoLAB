🔒 Security & best practices

*   Always set a strong `DASHBOARD_PASSWORD` — the backend refuses to start without it, verifies passwords via `scrypt` + `crypto.timingSafeEqual`, and issues ephemeral session tokens via `POST /api/auth/login`.
*   Configure `ALLOWED_PAIRS` (fail-closed if empty) and `MAX_TRADE_USD` to enforce strict trading guardrails.
*   Use testnet keys while testing.
*   Keep API keys out of repo — store them in secure `.env` files not committed to git.
*   Restrict `ALLOWED_ORIGINS` and bind MCP endpoints to localhost/LAN (UFW rules) or VPN/SSH tunnels.
*   For remote exposure: use an authenticated reverse proxy (NGINX + TLS) — never expose trading endpoints publicly over plain HTTP.
