#!/usr/bin/env python3
"""
portfolio_mcp.py
Aggregates balances (CEX via CCXT + on-chain) and prices (CoinGecko primary, CCXT fallback).
For Crypto MCP Server – Produced by Corax CoLAB - The Future of Edge AI & Blockchain
"""

import os
import logging
from typing import Dict, Any, List
import ccxt.async_support as ccxt_async
from pycoingecko import CoinGeckoAPI
from mcp.server.fastmcp import FastMCP
from dotenv import load_dotenv
import time
import asyncio

load_dotenv(dotenv_path=".env")
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("portfolio_mcp")

mcp = FastMCP(
    name="portfolio", stateless_http=True, json_response=True, host="0.0.0.0", port=7004
)
cg = CoinGeckoAPI()

import threading

_CACHE_LOCK = threading.Lock()
_CACHE = {"prices": {}, "timestamp": 0, "mapping": None, "mapping_timestamp": 0}
_SYMBOL_ALIASES = {
    "NANO": "XNO",  # Kraken reports Nano as NANO while CoinGecko lists it as XNO
    "XBT": "BTC",   # Legacy Kraken/exchange ticker alias for Bitcoin
    "XDG": "DOGE",  # Legacy Kraken ticker alias for Dogecoin
}
CACHE_TTL = int(os.getenv("PORTFOLIO_CACHE_TTL", "30"))
MAPPING_TTL = int(os.getenv("PORTFOLIO_MAPPING_TTL", "3600"))


def _update_mapping_if_needed(now: float) -> bool:
    if _CACHE["mapping"] is not None and (
        now - _CACHE["mapping_timestamp"] <= MAPPING_TTL
    ):
        return True
    try:
        coins = cg.get_coins_list()
        # Optimization: Using dictionary comprehensions for efficient mapping generation
        _CACHE["mapping"] = {c["symbol"].upper(): c["id"] for c in coins}
        _CACHE["mapping_timestamp"] = now
        return True
    except Exception as e:
        logger.debug("CoinGecko mapping lookup failed: %s", e)
        return _CACHE["mapping"] is not None


def _get_prices_coingecko(symbols: List[str]) -> Dict[str, float]:
    with _CACHE_LOCK:
        now = time.time()
        if now - _CACHE["timestamp"] > CACHE_TTL:
            _CACHE["prices"] = {}
            _CACHE["timestamp"] = now

        if not _update_mapping_if_needed(now):
            return {}

        missing_keys = []
        missing_ids = []

        upper_symbols = [s if s.isupper() else s.upper() for s in symbols]
        prices_cache = _CACHE["prices"]
        mapping_cache = _CACHE.get("mapping", {})
        for key in upper_symbols:
            if key not in prices_cache:
                lookup_key = _SYMBOL_ALIASES.get(key, key)
                if coin_id := mapping_cache.get(lookup_key):
                    missing_keys.append(key)
                    missing_ids.append(coin_id)

        if missing_ids:
            try:
                ids_str = ",".join(missing_ids)
                rp = cg.get_price(ids=ids_str, vs_currencies="usd")
                for key, coin_id in zip(missing_keys, missing_ids):
                    if price := rp.get(coin_id, {}).get("usd"):
                        _CACHE["prices"][key] = price
            except Exception as e:
                logger.debug("CoinGecko batch price lookup failed: %s", e)

        prices = _CACHE["prices"]
        return {k: prices[k] for k in upper_symbols if k in prices}


async def _get_price_ccxt(exchange, symbol):
    sym_upper = symbol.upper()
    if sym_upper in ("USD", "USDT", "USDC", "DAI", "BUSD"):
        return 1.0
    for quote in ("USDT", "USD"):
        pair = f"{symbol}/{quote}"
        try:
            t = await exchange.fetch_ticker(pair)
            if t and t.get("last") is not None:
                return t.get("last")
        except Exception:
            continue
    return None


async def fetch_exchange_balance(exch_low: str) -> Dict[str, Any]:
    if exch_low not in ccxt_async.exchanges:
        return {"exchange": exch_low, "details": [], "error": f"Unsupported exchange: {exch_low}"}

    cls = getattr(ccxt_async, exch_low)
    opts = {"enableRateLimit": True}
    exch_upper = exch_low.upper()
    api_key = os.getenv(f"{exch_upper}_API_KEY")
    api_secret = os.getenv(f"{exch_upper}_API_SECRET")
    if api_key and api_secret:
        opts.update({"apiKey": api_key, "secret": api_secret})
    else:
        return {"exchange": exch_low, "details": [], "error": "API keys missing"}

    ex = cls(opts)
    details = []
    error_msg = None

    try:
        bal = await ex.fetch_balance()

        # Optimization: Pre-calculate upper_coins separately to avoid repeated string creation inside comprehensions
        total_bals = {c: a for c, a in bal.get("total", {}).items() if a and a > 0}
        coins_list = list(total_bals.keys())
        upper_coins = [c.upper() for c in coins_list]
        balances = {c: (total_bals[c], uc) for c, uc in zip(coins_list, upper_coins)}

        cg_prices = (
            await asyncio.to_thread(_get_prices_coingecko, upper_coins)
            if upper_coins
            else {}
        )

        async def _get_asset_price_ccxt_fallback(coin, upper_coin, amount):
            price = cg_prices.get(upper_coin)
            if price is None:
                price = await _get_price_ccxt(ex, coin)

            return {
                "exchange": exch_low,
                "asset": coin,
                "amount": amount,
                "price_usd": price,
                "value_usd": amount * (price or 0.0),
            }

        tasks = []
        for coin, (amount, upper_coin) in balances.items():
            tasks.append(_get_asset_price_ccxt_fallback(coin, upper_coin, amount))

        if tasks:
            details = await asyncio.gather(*tasks)

    except Exception as e:
        logger.warning("fetch_balance failed for %s: %s", exch_low, e)
        error_msg = str(e)
    finally:
        await ex.close()

    return {"exchange": exch_low, "details": details, "error": error_msg}


@mcp.tool()
def ping() -> str:
    return "portfolio_mcp alive — Crypto MCP Server (Corax CoLAB)"


@mcp.tool()
async def portfolio_value(exchanges: List[str]) -> Dict[str, Any]:
    tasks = []
    for exch in exchanges:
        exch_low = exch.lower()
        tasks.append(fetch_exchange_balance(exch_low))

    results = await asyncio.gather(*tasks)

    total_usd = 0.0
    details = []
    errors = {}

    for res in results:
        if res.get("error"):
            errors[res["exchange"]] = res["error"]
        for detail in res.get("details", []):
            total_usd += detail["value_usd"]
            details.append(detail)

    return {
        "total_usd": total_usd,
        "details": details,
        "errors": errors,
        "cache_ttl": CACHE_TTL,
        "cached_at": _CACHE["timestamp"],
    }


if __name__ == "__main__":
    print(
        "Starting portfolio_mcp on http://127.0.0.1:7004/mcp — Crypto MCP Server (Corax CoLAB - The Future of Edge AI & Blockchain)"
    )
    mcp.run("streamable-http")
