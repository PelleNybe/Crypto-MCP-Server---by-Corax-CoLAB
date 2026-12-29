🖥 Dashboard — what you can do (user manual)

*   **Command Palette (`Ctrl+K` / `Cmd+K`):** Quickly jump between tabs, toggle the Emergency Kill Switch, export orders CSV/JSON, switch sentiment themes, or sign out.
*   **Portfolio & Ticker:** View aggregated balances & USD value (via `portfolio_mcp`) and live market feeds (via `ccxt_mcp`).
*   **Order / Trade:**
    *   **Preview (`dry_run`):** Calculates estimated cost and optionally logs a preview to `orders.db`.
    *   **Slippage Check:** Walks the live L2 order book (`analyze_execution_impact`) to estimate VWAP fill price, spread (bps), slippage (bps), and book imbalance.
    *   **Two-Step Live Confirmation:** Replaces browser popups with an inline confirmation bar and respects the global Kill Switch.
*   **Risk & Audit Center (`RISK & AUDIT` tab):**
    *   Engage/resume the persistent **Emergency Kill Switch** (optionally halting Freqtrade & OctoBot).
    *   Edit persisted `max_order_usd`, `max_daily_usd`, `allowed_pairs`, and `blocked_symbols`.
    *   Run **Quant Risk Scans** (Sharpe, Sortino, Max Drawdown, VaR 95%, CVaR, ATR, Regime) and **Position Sizing / Fractional Kelly** calculations via `ta_mcp`.
    *   Inspect the **Immutable Audit Trail** and export orders as CSV or JSON.
*   **Execution Archive (Orders log):** Real-time updates via Socket.IO with status filters, symbol search, inline AI reasoning, atomic **Approve / Reject** HITL controls, and CSV export.
*   **System Mesh Health (`SYSTEM LOGS` tab):** Live 13-node MCP health probe with per-node latency, circuit breaker state (`CLOSED`/`OPEN`/`HALF-OPEN`), and backend memory/cache/WS KPIs.

Safety: Always test with testnet keys and keep the Kill Switch ready.
