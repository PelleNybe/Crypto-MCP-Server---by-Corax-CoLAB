#!/usr/bin/env python3
"""
ccxt_mcp.py
CCXT MCP server for Crypto MCP Server – Produced by Corax CoLAB - The Future of Edge AI & Blockchain
Exposes: get_ticker, fetch_ohlcv, fetch_balance, create_order, cancel_order, fetch_open_orders
Run via systemd or: python3 ccxt_mcp.py
"""

import os
import json
import logging
import time
import hmac
from functools import wraps, lru_cache
from typing import Optional, List, Any
import ccxt
import requests
from mcp.server.fastmcp import FastMCP
from dotenv import load_dotenv

load_dotenv(dotenv_path=".env")
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("ccxt_mcp")

mcp = FastMCP(
    name="ccxt", stateless_http=True, json_response=True, host="0.0.0.0", port=7001
)

# Guardrails
MAX_TRADE_USD = float(os.getenv("MAX_TRADE_USD", 100.0))
ALLOWED_PAIRS_STR = os.getenv("ALLOWED_PAIRS", "")
ALLOWED_PAIRS = (
    [p.strip() for p in ALLOWED_PAIRS_STR.split(",")] if ALLOWED_PAIRS_STR else []
)
# Example ALLOWED_PAIRS_STR="BTC/USDT,ETH/USDT"
# If ALLOWED_PAIRS is empty, we block all trades by default for security
if not ALLOWED_PAIRS:
    logger.error("No ALLOWED_PAIRS configured. AI trading is DISABLED for all pairs!")

# Endpoint to dashboard for HITL (Human In The Loop) approval
DASHBOARD_API_URL = os.getenv("DASHBOARD_API_URL", "http://backend:4000")


def ttl_cache(seconds: int, maxsize: int = 256):
    """Bounded TTL cache decorator that safely handles unhashable arguments."""

    def decorator(func):
        cache = {}

        @wraps(func)
        def wrapper(*args, **kwargs):
            key = json.dumps({"args": args, "kwargs": kwargs}, sort_keys=True, default=str)
            now = time.time()
            if key in cache:
                result, expiry = cache[key]
                if now < expiry:
                    return result
                del cache[key]
            result = func(*args, **kwargs)
            if len(cache) >= maxsize:
                expired = [k for k, (_, exp) in cache.items() if now >= exp]
                for k in expired:
                    del cache[k]
                if len(cache) >= maxsize:
                    oldest_key = min(cache, key=lambda k: cache[k][1])
                    del cache[oldest_key]
            cache[key] = (result, now + seconds)
            return result

        return wrapper

    return decorator


# Optimization: Cache exchange instances to prevent re-instantiation on every tool call.
# This reuses the underlying connection pool and rate limiter state.
@lru_cache(maxsize=16)
def _make_exchange(exchange_id: str) -> ccxt.Exchange:
    exchange_id = exchange_id.lower()
    if exchange_id not in ccxt.exchanges:
        raise ValueError(f"Unsupported exchange: {exchange_id}")
    cls = getattr(ccxt, exchange_id)
    exchange_upper = exchange_id.upper()
    api_key = os.getenv(f"{exchange_upper}_API_KEY")
    api_secret = os.getenv(f"{exchange_upper}_API_SECRET")
    opts = {"enableRateLimit": True}
    if api_key and api_secret:
        opts.update({"apiKey": api_key, "secret": api_secret})
    return cls(opts)


@mcp.tool()
def ping() -> str:
    return "ccxt_mcp alive — Crypto MCP Server (Corax CoLAB - The Future of Edge AI & Blockchain)"


@mcp.tool()
@ttl_cache(seconds=30)
def get_ticker(exchange: str, symbol: str) -> dict:
    try:
        ex = _make_exchange(exchange)
        return ex.fetch_ticker(symbol)
    except Exception as e:
        logger.error(f"Error in get_ticker: {e}")
        return {"error": str(e)}


@mcp.tool()
@ttl_cache(seconds=15)
def fetch_ohlcv(
    exchange: str, symbol: str, timeframe: str = "1h", limit: int = 200
) -> List[List[Any]]:
    ex = _make_exchange(exchange)
    return ex.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit)


@mcp.tool()
def fetch_balance(exchange: str) -> dict:
    try:
        ex = _make_exchange(exchange)
        return ex.fetch_balance()
    except Exception as e:
        logger.error(f"Error in fetch_balance: {e}")
        return {"error": str(e)}


@mcp.tool()
def create_order(
    exchange: str,
    symbol: str,
    side: str,
    type: str,
    amount: float,
    price: Optional[float] = None,
    params: Optional[dict] = None,
) -> dict:
    """
    Creates an order.
    IMPORTANT: This does NOT execute immediately. It sends a pending request to the dashboard for human approval.
    """
    if symbol not in ALLOWED_PAIRS:
        return {
            "error": f"Symbol {symbol} is not in ALLOWED_PAIRS list: {ALLOWED_PAIRS}"
        }

    try:
        ex = _make_exchange(exchange)
        ticker = ex.fetch_ticker(symbol)
        current_price = ticker.get("last", 0)

        # Guardrail: Check MAX_TRADE_USD
        estimated_usd = amount * (price if price else current_price)
        if estimated_usd > MAX_TRADE_USD:
            return {
                "error": f"Estimated trade size ${estimated_usd:.2f} exceeds MAX_TRADE_USD ${MAX_TRADE_USD:.2f}"
            }

        # Instead of executing, send to Dashboard API as "pending"
        payload = {
            "exchange": exchange,
            "symbol": symbol,
            "side": side,
            "type": type,
            "amount": amount,
            "price": price,
            "params": params or {},
            "estimated_usd": estimated_usd,
        }

        # Call backend to register pending order
        headers = {"Authorization": f"Bearer {os.getenv('DASHBOARD_PASSWORD', '')}"}
        res = requests.post(
            f"{DASHBOARD_API_URL}/api/order/pending",
            json=payload,
            headers=headers,
            timeout=5,
        )
        if res.status_code == 200:
            return {
                "status": "pending_approval",
                "message": f"Order for {amount} {symbol} requires human approval in the dashboard.",
                "details": payload,
            }
        else:
            return {"error": f"Failed to register pending order: {res.text}"}

    except Exception as e:
        logger.error(f"Error in create_order: {e}")
        return {"error": str(e)}


@mcp.tool()
def execute_approved_order(
    exchange: str,
    symbol: str,
    side: str,
    type: str,
    amount: float,
    price: Optional[float] = None,
    params: Optional[dict] = None,
) -> dict:
    """Internal tool called by the backend to actually execute the order after human approval."""
    params = dict(params) if params else {}
    db_pass = os.getenv("DASHBOARD_PASSWORD")
    token = params.pop("approval_token", "")
    if not db_pass or not hmac.compare_digest(
        str(token or "").encode("utf-8"), str(db_pass).encode("utf-8")
    ):
        return {
            "error": "Unauthorized: Dashboard approval required. Use create_order instead."
        }
    if symbol not in ALLOWED_PAIRS:
        return {
            "error": f"Symbol {symbol} is not in ALLOWED_PAIRS list: {ALLOWED_PAIRS}"
        }
    try:
        ex = _make_exchange(exchange)
        ref_price = price
        if ref_price is None:
            ticker = ex.fetch_ticker(symbol)
            ref_price = ticker.get("last", 0) or 0
        estimated_usd = amount * ref_price
        if estimated_usd > MAX_TRADE_USD:
            return {
                "error": f"Estimated trade size ${estimated_usd:.2f} exceeds MAX_TRADE_USD ${MAX_TRADE_USD:.2f}"
            }
        if type == "market":
            order = ex.create_order(symbol, type, side, amount, None, params)
        else:
            order = ex.create_order(symbol, type, side, amount, price, params)
        return order
    except Exception as e:
        logger.error(f"Error in execute_approved_order: {e}")
        return {"error": str(e)}


@mcp.tool()
def cancel_order(exchange: str, order_id: str, symbol: Optional[str] = None) -> dict:
    try:
        ex = _make_exchange(exchange)
        return ex.cancel_order(order_id, symbol) if symbol else ex.cancel_order(order_id)
    except Exception as e:
        logger.error(f"Error in cancel_order: {e}")
        return {"error": str(e)}


@mcp.tool()
def fetch_open_orders(exchange: str, symbol: Optional[str] = None) -> list:
    try:
        ex = _make_exchange(exchange)
        if symbol:
            return ex.fetch_open_orders(symbol)
        return ex.fetch_open_orders()
    except Exception as e:
        logger.error(f"Error in fetch_open_orders: {e}")
        return [{"error": str(e)}]


@mcp.tool()
def log_reasoning(trade_id: str, explanation: str) -> dict:
    """
    Logs the AI's reasoning for a specific pending trade or general market observation.
    Must be called BEFORE executing a trade or immediately after a dry_run.
    """
    try:
        payload = {"trade_id": trade_id, "explanation": explanation}
        headers = {"Authorization": f"Bearer {os.getenv('DASHBOARD_PASSWORD', '')}"}
        res = requests.post(
            f"{DASHBOARD_API_URL}/api/order/reasoning",
            json=payload,
            headers=headers,
            timeout=5,
        )
        if res.status_code == 200:
            return {"status": "success", "message": "Reasoning logged successfully."}
        else:
            return {"error": f"Failed to log reasoning: {res.text}"}
    except Exception as e:
        logger.error(f"Error in log_reasoning: {e}")
        return {"error": str(e)}


@mcp.tool()
@ttl_cache(seconds=15)
def fetch_order_book(exchange: str, symbol: str, limit: int = 20) -> dict:
    """
    Fetch the order book (L2) for a given symbol.
    """
    try:
        ex = _make_exchange(exchange)
        return ex.fetch_order_book(symbol, limit)
    except Exception as e:
        return {"error": str(e)}


@mcp.tool()
@ttl_cache(seconds=15)
def fetch_trades(exchange: str, symbol: str, limit: int = 50) -> list:
    """
    Fetch the list of recent trades for a given symbol.
    """
    try:
        ex = _make_exchange(exchange)
        return ex.fetch_trades(symbol, limit=limit)
    except Exception as e:
        return [{"error": str(e)}]


@mcp.tool()
def analyze_execution_impact(
    exchange: str,
    symbol: str,
    side: str,
    amount: float,
    limit: int = 50,
) -> dict:
    """
    Walks the live L2 order book to estimate VWAP execution price, slippage (bps),
    bid-ask spread (bps), order-book imbalance, and liquidity sufficiency pre-trade.
    """
    side_low = (side or "").lower().strip()
    if side_low not in ("buy", "sell"):
        return {"error": "side must be 'buy' or 'sell'"}
    if amount <= 0:
        return {"error": "amount must be greater than 0"}
    try:
        ex = _make_exchange(exchange)
        book = ex.fetch_order_book(symbol, limit)
        bids = book.get("bids") or []
        asks = book.get("asks") or []
        if not bids or not asks:
            return {"error": f"Insufficient order book depth for {symbol} on {exchange}"}

        best_bid = float(bids[0][0])
        best_ask = float(asks[0][0])
        mid_price = (best_bid + best_ask) / 2.0
        spread_bps = ((best_ask - best_bid) / mid_price) * 10000.0 if mid_price > 0 else 0.0

        bid_vol = sum(float(level[1]) for level in bids)
        ask_vol = sum(float(level[1]) for level in asks)
        total_vol = bid_vol + ask_vol
        imbalance = ((bid_vol - ask_vol) / total_vol) if total_vol > 0 else 0.0

        levels = asks if side_low == "buy" else bids
        top_price = best_ask if side_low == "buy" else best_bid

        remaining = float(amount)
        filled = 0.0
        cost = 0.0
        levels_consumed = 0

        for level in levels:
            lvl_price = float(level[0])
            lvl_qty = float(level[1])
            if lvl_qty <= 0:
                continue
            take = min(remaining, lvl_qty)
            cost += take * lvl_price
            filled += take
            remaining -= take
            levels_consumed += 1
            if remaining <= 1e-12:
                remaining = 0.0
                break

        sufficient_liquidity = remaining == 0.0
        vwap_fill_price = (cost / filled) if filled > 0 else top_price
        if side_low == "buy":
            slippage_bps = ((vwap_fill_price - top_price) / top_price) * 10000.0 if top_price > 0 else 0.0
        else:
            slippage_bps = ((top_price - vwap_fill_price) / top_price) * 10000.0 if top_price > 0 else 0.0
        slippage_bps = max(0.0, slippage_bps)

        warning = None
        if not sufficient_liquidity:
            warning = (
                f"Insufficient L2 depth in top {limit} levels: filled {filled:.6f} of {amount:.6f}."
            )
        elif slippage_bps > 50.0:
            warning = f"High estimated slippage ({slippage_bps:.1f} bps). Consider splitting or using a limit order."

        return {
            "exchange": exchange,
            "symbol": symbol,
            "side": side_low,
            "amount": float(amount),
            "filled_amount": round(filled, 8),
            "sufficient_liquidity": sufficient_liquidity,
            "best_bid": round(best_bid, 8),
            "best_ask": round(best_ask, 8),
            "mid_price": round(mid_price, 8),
            "spread_bps": round(spread_bps, 2),
            "vwap_fill_price": round(vwap_fill_price, 8),
            "slippage_bps": round(slippage_bps, 2),
            "estimated_notional_usd": round(cost, 4),
            "order_book_imbalance": round(imbalance, 4),
            "levels_consumed": levels_consumed,
            "warning": warning,
        }
    except Exception as e:
        logger.error(f"Error in analyze_execution_impact: {e}")
        return {"error": str(e)}


if __name__ == "__main__":
    print(
        "Starting ccxt_mcp on http://0.0.0.0:7001/mcp — Crypto MCP Server (Corax CoLAB - The Future of Edge AI & Blockchain)"
    )
    mcp.run("streamable-http")
