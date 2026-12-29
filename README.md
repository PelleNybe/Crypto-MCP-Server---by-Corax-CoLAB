<div align="center">

# 🌌 Crypto MCP Server & Hedgehog Agentic Trading Dashboard 🦔

### *Autonomous AI Hedge Fund Orchestrator, Multi-MCP Ecosystem & 3D Holographic Visualizer*

[![Python 3.12+](https://img.shields.io/badge/Python-3.12+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/downloads/)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22+-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Model Context Protocol](https://img.shields.io/badge/MCP-FastMCP_Standard-8A2BE2?style=for-the-badge&logo=anthropic&logoColor=white)](https://modelcontextprotocol.io/)
[![Docker Ready](https://img.shields.io/badge/Docker-Compose_Enabled-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)
[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-Sponsor%20Pelle-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/pellenybe)

<br/>

> ⚡ **Turn any local or frontier LLM (Claude Desktop, Gemini, Mistral, OpenAI) into a fully sovereign, 24/7 AI-driven quantitative trading desk with zero third-party cloud lock-in.**

<br/>

<a href="#-quick-start--one-liner">🚀 Get Started in 60s</a> •
<a href="#-the-multi-mcp-power-grid">🛠️ MCP Tool Grid</a> •
<a href="#-universal-trading-bot-bridge">🤖 Bot Bridge</a> •
<a href="#-holographic-3d-visualizer-suite">🔮 3D Visualizers</a> •
<a href="#-credits--acknowledgments">💖 Credits & Sponsor</a>

<br/><br/>

<img width="950" alt="Cyberpunk Crypto Dashboard" src="./gui/frontend/public/images/dashboard.png" style="border-radius: 14px; border: 1px solid rgba(16, 185, 129, 0.3); box-shadow: 0 8px 32px rgba(16, 185, 129, 0.25);" />

</div>

---

## ⚡ Executive Summary: What is Crypto MCP Server?

**Crypto MCP Server** is a distributed, production-grade **Model Context Protocol (MCP)** infrastructure designed to operate as a self-contained, localized algorithmic trading desk and quantitative research studio.

Unlike surface-level API wrappers, Crypto MCP Server integrates **multi-exchange CCXT execution**, **on-chain Ethereum/ERC20 tracking**, **real-time news NLP**, **technical indicator engines**, and a **universal risk bridge** directly into the context window of local and frontier AI models.

```
       ┌────────────────────────────────────────────────────────┐
       │     🧠 Agent Intelligence Layer (Claude / Gemini)      │
       └───────────────────────────┬────────────────────────────┘
                                   │ JSON-RPC (MCP)
       ┌───────────────────────────▼────────────────────────────┐
       │       ⚡ Universal Model Context Protocol Matrix       │
       │  [CCXT]  [TA]  [On-Chain]  [News]  [Bots]  [Notifier]   │
       └─────┬─────────────────────┬──────────────────────┬─────┘
             │                     │                      │
   ┌─────────▼────────┐   ┌────────▼─────────┐   ┌────────▼─────────┐
   │ 💱 Live Trading  │   │ 🛡️ Risk Bridge   │   │ 🔮 Cyberpunk GUI │
   │ Binance, Kraken, │   │ Freqtrade,       │   │ Three.js 3D      │
   │ Uniswap, KuCoin  │   │ Hummingbot, Octo │   │ Telemetry Matrix │
   └──────────────────┘   └──────────────────┘   └──────────────────┘
```

---

## 💎 Key Competitive Advantages

| Feature | Crypto MCP Server | Generic Trading Bots | Traditional SaaS Dashboards |
| :--- | :---: | :---: | :---: |
| **Model Context Protocol Native** | ✅ **Yes (FastMCP, JSON-RPC)** | ❌ No | ❌ No |
| **100% Real Data (Zero Mockups)** | ✅ **Yes (Live WebSockets & REST)** | ⚠️ Partial | ❌ Often Simulated |
| **Autonomous OODA Agent Loop** | ✅ **Yes (Observe-Analyze-Act)** | ❌ Rigid Rule-Based | ❌ Read-Only |
| **Universal Bot Bridge & Guardrails** | ✅ **Freqtrade / Hummingbot / OctoBot** | ❌ Isolated Silos | ❌ No Bot Control |
| **Data Sovereignty & Local Privacy** | ✅ **100% Local SQLite & Keys** | ⚠️ Cloud Dependent | ❌ Centralized Cloud |
| **3D Holographic WebGL Visualizers** | ✅ **20+ Interactive 3D Scenes** | ❌ 2D Charts Only | ⚠️ Basic 2D Charts |

---

## 🌟 Core Pillars & Capabilities

### 1. 🤖 Autonomous Orchestrator Mode (Agentic Loop)
Operates an automated **Observe-Analyze-Act (OODA)** loop 24/7 without human intervention:
- 👁️ **Observe (`gather_market_data`)**: Concurrently samples technical indicators, orderbook depth, on-chain gas, and CryptoPanic sentiment.
- 🧠 **Analyze (`analyze_with_llm`)**: Synthesizes cross-discipline telemetry via Gemini, Claude, or local Ollama into structured action rubrics (**BUY / SELL / HOLD**).
- ⚡ **Act (`execute_trade`)**: Safely executes orders through CCXT with circuit breakers and size limits.
- 📖 **Proof of Brain (Trading Diary)**: Compiles auditable markdown logs detailing reasoning, risk scores, and execution metrics for every transaction.

```mermaid
sequenceDiagram
    autonumber
    participant Agent as 🤖 AI Orchestrator
    participant MCP as ⚡ MCP Grid
    participant Bridge as 🛡️ Bot Bridge
    participant Exchange as 💱 CEX / DEX
    participant Diary as 📖 Trading Diary

    Agent->>MCP: Sample Indicators, News & Gas
    MCP-->>Agent: Unified Market Telemetry
    Agent->>Agent: Run OODA Risk & Regime Assessment
    alt High Risk / Black Swan Detected
        Agent->>Bridge: Trigger Halt / Lock Pairs
        Bridge-->>Agent: Bots Paused & Position Locked
    else Favorable Risk/Reward Regime
        Agent->>Exchange: Execute Sized Trade Order
        Exchange-->>Agent: Order Filled & Settled
    end
    Agent->>Diary: Commit Auditable Proof-of-Brain Report
```

---

### 2. 🛡️ Universal Trading Bot Bridge (`bot_bridge.py`)
Enhances existing algorithmic bots (**Freqtrade**, **Hummingbot**, **OctoBot**) with institutional-grade AI sentiment and market regime filters:
- 📡 **Automated Market Regime Classification**: Computes real-time `risk_score` (0–100), `stake_multiplier`, and `spread_multiplier`.
- ⚡ **Sub-Millisecond Strategy Signal File**: Atomically writes `data/mcp_signals.json` so bots evaluate live AI regimes in `<1ms` without slowing candle loops.
- 🔒 **Active Black-Swan Circuit Breakers**: Automatically triggers `stopbuy`, locks flagged pairs on Freqtrade, and halts OctoBot instances upon critical news exploits or gas spikes.
- 📼 **Historical Backtest Replay**: Records snapshots to SQLite (`data/mcp_signal_history.db`) to test and prove strategy edge historically.

---

### 3. 🩺 Strategy Doctor (`strategy_doctor.py`)
Automated post-mortem analyzer that audits executed trades, computes win-rates across pairs, flags toxic assets for blacklisting, and delivers diagnostic digests via Telegram and Discord.

---

### 4. 🔮 Holographic 3D Visualizer Suite
A futuristic, cyberpunk-styled dashboard powered by **React 19**, **Three.js**, and `@react-three/fiber`:

```
┌────────────────────────────────────────────────────────────────────────┐
│ 🎯 Dark Pool Sonar       🔥 Flash-Crash Matrix    🚀 Galaxy View       │
│ 🧠 AI Sentiment Sphere   ⚡ Gas Reactor Hologram  🔬 Time-Machine Arena│
│ 🌊 Whale Constellations  🌀 Arbitrage Wormhole    📊 Risk Radar Panel  │
│ 🌐 Neural Net Liquidity  🏗️ Algo Grid Architect  🪐 Orbital Portfolio │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 🛠️ The Multi-MCP Power Grid

The platform exposes **13 specialized MCP servers** listening on dedicated local ports:

| MCP Server | Focus & Responsibilities | Port | Protocol |
| :--- | :--- | :---: | :---: |
| 💱 **`ccxt_mcp`** | Multi-exchange order routing, OHLCV, L2 slippage analysis (`analyze_execution_impact`), and execution. | `7001` | FastMCP |
| ⛓️ **`onchain_mcp`** | EVM telemetry, gas fees, ERC20 balances, and DEX quotes. | `7002` | FastMCP |
| 📊 **`ta_mcp`** | RSI, MACD, Bollinger Bands, ATR, VaR/CVaR/Sharpe/Sortino risk metrics, Kelly position sizing & Monte Carlo. | `7003` | FastMCP |
| 💼 **`portfolio_mcp`** | Multi-account balance aggregation and unified net worth tracking. | `7004` | FastMCP |
| 🔔 **`notifier_mcp`** | Telegram bot dispatch, Discord webhooks, and push alerts. | `7005` | FastMCP |
| 🦎 **`coingecko_mcp`** | Global market cap, top coin rankings, and macro price feeds. | `7010` | FastMCP |
| 📈 **`freqtrade_mcp`** | Full Freqtrade REST API v1 control, pair locks, and performance. | `7011` | FastMCP |
| 🐙 **`octobot_mcp`** | Controls OctoBot status, tentacles, orders, and evaluation matrix. | `7012` | FastMCP |
| 🐦 **`hummingbot_mcp`** | Hummingbot Gateway (DEX/AMM/CLOB) & Backend API (CEX bots). | `7013` | FastMCP |
| 🤖 **`superalgos_mcp`** | Integrates with Superalgos platform task and trading servers. | `7014` | FastMCP |
| 🧠 **`llm_mcp`** | Unified LLM reasoning interface (Gemini, Claude, Mistral, Ollama). | `7015` | FastMCP |
| 📰 **`news_mcp`** | Live crypto news feed and semantic NLP via CryptoPanic. | `7017` | FastMCP |
| 🏟️ **`ha_mcp`** | Agentic prediction markets via HeadlineArena. | `7018` | FastMCP |

---

## 🚀 Quick Start — One-Liner

### Automated One-Click Setup
Run the automated installation script to set up Python virtual environments, Node.js packages, SQLite schemas, and systemd services:

```bash
curl -sSL https://raw.githubusercontent.com/PelleNybe/Crypto-MCP-Server---by-Corax-CoLAB/main/install.sh | bash
```

Alternatively, clone and run locally:

```bash
git clone https://github.com/PelleNybe/Crypto-MCP-Server---by-Corax-CoLAB.git
cd Crypto-MCP-Server---by-Corax-CoLAB
chmod +x install.sh
./install.sh
```

---

## 🐳 Docker Compose Deployment

Spin up the entire Multi-MCP grid, GUI backend, frontend, and Bot Bridge with one command:

```bash
# 1. Clone repository & configure environment
git clone https://github.com/PelleNybe/Crypto-MCP-Server---by-Corax-CoLAB.git
cd Crypto-MCP-Server---by-Corax-CoLAB
cp .env.example .env

# 2. Launch container stack
docker compose up -d --build

# 3. Check live logs
docker compose logs -f bot_bridge
```

---

## 🔗 Claude Desktop & Agent Configuration

Connect your favorite MCP client (Claude Desktop, Cursor, Continue, or custom agents) by adding the following snippet to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "crypto_ccxt": {
      "command": "python",
      "args": ["-m", "http.client", "http://127.0.0.1:7001/mcp"]
    },
    "crypto_ta": {
      "command": "python",
      "args": ["-m", "http.client", "http://127.0.0.1:7003/mcp"]
    },
    "crypto_freqtrade": {
      "command": "python",
      "args": ["-m", "http.client", "http://127.0.0.1:7011/mcp"]
    },
    "crypto_news": {
      "command": "python",
      "args": ["-m", "http.client", "http://127.0.0.1:7017/mcp"]
    }
  }
}
```

---

## 🤖 Universal Trading Bot Integration

<details>
<summary><b>📈 Freqtrade Drop-In Integration (Click to expand)</b></summary>
<br>

Copy [`integrations/freqtrade/McpEnhancedStrategy.py`](./integrations/freqtrade/McpEnhancedStrategy.py) into your Freqtrade strategy folder. It features:
- **`confirm_trade_entry()`**: Automatically vetoes trade entries during high-risk market regimes.
- **`custom_stake_amount()`**: Dynamically scales position sizing based on market stability.
- **Safe Backtest Bypass**: Automatically skips live signal checks during backtests to ensure reproducibility.

```bash
# Run the Bot Bridge in watch mode with Freqtrade whitelist sync
python bot_bridge.py --watch --interval 60 --sync-freqtrade-whitelist --guard-freqtrade --notify
```
</details>

<details>
<summary><b>🐦 Hummingbot v2 Controller Integration (Click to expand)</b></summary>
<br>

Use [`integrations/hummingbot/mcp_signal_filter.py`](./integrations/hummingbot/mcp_signal_filter.py) to dynamically adjust market-making bid/ask spreads:

```python
from integrations.hummingbot.mcp_signal_filter import adjust_market_making_params

allowed, bid_spread, ask_spread, amount, reason = adjust_market_making_params(
    pair="BTC-USDT",
    base_bid_spread=0.002,
    base_ask_spread=0.002,
    base_order_amount=100.0
)
```
</details>

<details>
<summary><b>🐙 OctoBot Evaluator Integration (Click to expand)</b></summary>
<br>

Use [`integrations/octobot/mcp_signal_filter.py`](./integrations/octobot/mcp_signal_filter.py) to convert MCP market intelligence into an OctoBot evaluator score:

```python
from integrations.octobot.mcp_signal_filter import get_octobot_eval_score

score = get_octobot_eval_score("BTC/USDT") # Returns score between -1.0 and 1.0
```
</details>

---

## 🔒 Security & Defense-in-Depth

- 🛡️ **Air-Gapped Telemetry**: All operations run strictly on local ports without external analytics or tracking.
- 🔑 **Session Authentication & Scrypt Verification**: Backend verifies `DASHBOARD_PASSWORD` via `crypto.scryptSync` + constant-time `crypto.timingSafeEqual`, issues ephemeral Bearer tokens via `POST /api/auth/login` (revoked via `POST /api/auth/logout`), and keeps frontend session tokens strictly in memory.
- 🚨 **Enterprise Risk Engine & Global Kill Switch**: SQLite-persisted `risk_config` enforces `max_order_usd`, `max_daily_usd`, `allowed_pairs`, `blocked_symbols`, atomic HITL Approve/Reject locks (`409` double-approval protection), and an instant Kill Switch (`423 Locked`) capable of halting connected Freqtrade & OctoBot instances.
- 📜 **Immutable Audit Trail & Compliance Exports**: Every auth, risk, strategy, and order event is logged with `X-Request-Id` correlation in `audit_logs`, with formula-injection-safe CSV & JSON exports (`/api/orders/export`).
- 📊 **Production Observability & Resilience**: Per-MCP circuit breakers, bounded TTL caches, `/healthz` & `/readyz` probes, full 13-node mesh health (`/api/system/health`), Prometheus metrics (`/api/metrics?format=prometheus`), graceful shutdown, non-root Docker images, and Nginx TLS/WS reverse proxy.
- 🔐 **Headers, Rate Limiting & Anti-SSRF**: Enforces `helmet` CSP/security headers, `express-rate-limit` throttling, origin-bound CORS policies (`ALLOWED_ORIGINS`), and strict RPC/input validation.
- 🚦 **Fail-Safe Whitelists**: The execution engine enforces strict pair whitelists (`ALLOWED_PAIRS`) and hard transaction limits (`MAX_TRADE_USD`, `MAX_DAILY_USD`).

---

## 💖 Credits & Acknowledgments

This platform is proudly engineered, maintained, and open-sourced by:

<div align="center">

### 🏛️ **[Corax CoLAB](https://coraxcolab.com)**
*The Future of Edge AI, Blockchain & Quantitative Intelligence*  
🌐 **Website:** [https://coraxcolab.com](https://coraxcolab.com)  
🎪 **Interactive Lab:** [Crypto P's Crypto Circus](https://cryptop.coraxcolab.com)

<br/>

### 👨‍💻 **Lead Architect & Developer: Pelle Nyberg**
Architected with a passion for cypherpunk decentralization, agentic computing, and high-frequency systems.  
🐙 **GitHub:** [@PelleNybe](https://github.com/PelleNybe) • 🌐 **Portfolio:** [pellenybe.github.io](https://pellenybe.github.io)

</div>

---

## ☕ Support & Sponsor the Project

If **Crypto MCP Server** powers your algorithmic strategies, sharpens your AI trading workflows, or saves you hours of development, consider buying Pelle a coffee to fuel ongoing open-source innovation!

<div align="center">

<a href="https://buymeacoffee.com/pellenybe" target="_blank">
  <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" width="220" style="border-radius: 8px; box-shadow: 0 4px 14px rgba(0,0,0,0.25);" />
</a>

<br/><br/>

[![Sponsor Pelle](https://img.shields.io/badge/☕_Sponsor_on_Buy_Me_a_Coffee-pellenybe-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/pellenybe)

*Every sponsorship supports new MCP connectors, lower latency engines, and free open-source releases.*

</div>

---

<div align="center">

```
  ██████╗██████╗ ██╗   ██╗██████╗ ████████╗ ██████╗ 
 ██╔════╝██╔══██╗╚██╗ ██╔╝██╔══██╗╚══██╔══╝██╔═══██╗
 ██║     ██████╔╝ ╚████╔╝ ██████╔╝   ██║   ██║   ██║
 ██║     ██╔══██╗  ╚██╔╝  ██╔═══╝    ██║   ██║   ██║
 ╚██████╗██║  ██║   ██║   ██║        ██║   ╚██████╔╝
  ╚═════╝╚═╝  ╚═╝   ╚═╝   ╚═╝        ╚═╝    ╚═════╝ 
```

**Stay Sovereign. Trade Agentic. Keep Building. ⚡**

*© 2024–2026 Corax CoLAB & Pelle Nyberg. Released under the [MIT License](LICENSE).*

</div>
