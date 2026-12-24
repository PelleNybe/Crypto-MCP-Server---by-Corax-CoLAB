🔁 REST API examples (curl)

Authenticate first to obtain an ephemeral Bearer session token:

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"password":"your_secure_password_here"}' | jq -r '.token')
```

Ticker:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "http://127.0.0.1:4000/api/ticker?exchange=binance&symbol=BTC/USDT"
```

Portfolio:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "http://127.0.0.1:4000/api/portfolio?exchanges=binance"
```

Preview order (dry_run):

```bash
curl -s -X POST http://127.0.0.1:4000/api/order/dry_run \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"exchange":"binance","symbol":"BTC/USDT","side":"buy","type":"market","amount":0.001}' | jq
```

Execute order:

```bash
curl -s -X POST http://127.0.0.1:4000/api/order/execute \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"exchange":"binance","symbol":"BTC/USDT","side":"buy","type":"market","amount":0.001,"execute":true}' | jq
```

Orders list:

```bash
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4000/api/orders | jq
```

Logout (revoke session token):

```bash
curl -s -X POST http://127.0.0.1:4000/api/auth/logout \
  -H "Authorization: Bearer $TOKEN" | jq
```
