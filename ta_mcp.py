#!/usr/bin/env python3
"""
ta_mcp.py
Technical analysis MCP server for Crypto MCP Server – Produced by Corax CoLAB - The Future of Edge AI & Blockchain
Exposes: compute_indicators (RSI, MACD, SMA50, BB)
"""

import logging
from typing import Dict, Any, Optional
from functools import lru_cache
import pandas as pd
import pandas_ta as ta
import ccxt
from mcp.server.fastmcp import FastMCP
from dotenv import load_dotenv

load_dotenv(dotenv_path=".env")
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("ta_mcp")

mcp = FastMCP(
    name="ta", stateless_http=True, json_response=True, host="0.0.0.0", port=7003
)

@lru_cache(maxsize=16)
def _make_exchange(exchange_id: str) -> ccxt.Exchange:
    exchange_id = exchange_id.lower()
    if exchange_id not in ccxt.exchanges:
        raise ValueError(f"Unsupported exchange: {exchange_id}")
    cls = getattr(ccxt, exchange_id)
    return cls({"enableRateLimit": True})


def _fetch_ohlcv(exchange_id: str, symbol: str, timeframe: str, limit: int = 200):
    ex = _make_exchange(exchange_id)
    data = ex.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit)
    df = pd.DataFrame(data, columns=["ts", "open", "high", "low", "close", "volume"])
    df["ts"] = pd.to_datetime(df["ts"], unit="ms")
    df.set_index("ts", inplace=True)
    return df


@mcp.tool()
def ping() -> str:
    return "ta_mcp alive — Crypto MCP Server (Corax CoLAB)"


@mcp.tool()
def compute_indicators(
    exchange: str, symbol: str, timeframe: str = "1h", limit: int = 200
) -> Dict[str, Any]:
    try:
        df = _fetch_ohlcv(exchange, symbol, timeframe, limit)
        if df.empty:
            return {"error": f"No OHLCV data returned for {symbol} on {exchange}"}

        df["rsi"] = ta.rsi(df["close"], length=14)
        macd = ta.macd(df["close"])
        if macd is not None and "MACD_12_26_9" in macd and "MACDs_12_26_9" in macd:
            df["macd"] = macd["MACD_12_26_9"]
            df["macd_signal"] = macd["MACDs_12_26_9"]
        else:
            df["macd"] = None
            df["macd_signal"] = None

        df["sma50"] = ta.sma(df["close"], length=50)
        bb = ta.bbands(df["close"], length=20)
        if bb is not None and "BBL_20_2.0_2.0" in bb and "BBU_20_2.0_2.0" in bb:
            df["bb_lower"] = bb["BBL_20_2.0_2.0"]
            df["bb_upper"] = bb["BBU_20_2.0_2.0"]
        else:
            df["bb_lower"] = None
            df["bb_upper"] = None

        last = df.iloc[-1].to_dict()

        def _clean(val):
            return None if val is None or pd.isna(val) else float(val)

        rsi = _clean(last.get("rsi"))
        macd_val = _clean(last.get("macd"))
        macd_sig = _clean(last.get("macd_signal"))
        macd_hist = (
            macd_val - macd_sig
            if (macd_val is not None and macd_sig is not None)
            else None
        )
        signal = "hold"
        if rsi is not None and rsi < 30 and macd_hist is not None and macd_hist > 0:
            signal = "buy"
        elif rsi is not None and rsi > 70 and macd_hist is not None and macd_hist < 0:
            signal = "sell"
        return {
            "symbol": symbol,
            "timeframe": timeframe,
            "rsi": rsi,
            "macd_hist": macd_hist,
            "sma50": _clean(last.get("sma50")),
            "bb_lower": _clean(last.get("bb_lower")),
            "bb_upper": _clean(last.get("bb_upper")),
            "signal": signal,
        }
    except Exception as e:
        logger.error(f"Error in compute_indicators: {e}")
        return {"error": str(e)}


import numpy as np
from scipy.stats import norm


@mcp.tool()
def monte_carlo_simulation(
    exchange: str,
    symbol: str,
    timeframe: str = "1h",
    limit: int = 500,
    future_steps: int = 20,
    simulations: int = 1000,
) -> Dict[str, Any]:
    """
    Performs a Monte Carlo simulation based on historical OHLCV data to predict future price bounds.
    Returns the median predicted path, and the upper and lower 95% confidence intervals.
    """
    try:
        df = _fetch_ohlcv(exchange, symbol, timeframe, limit)
        if df.empty or len(df) < 50:
            return {"error": "Not enough historical data for a meaningful simulation"}

        # Calculate log returns
        df["log_ret"] = np.log(df["close"] / df["close"].shift(1))

        # Calculate drift and volatility
        u = df["log_ret"].mean()
        var = df["log_ret"].var()
        drift = u - (0.5 * var)
        stdev = df["log_ret"].std()

        current_price = df["close"].iloc[-1]

        rng = np.random.default_rng()
        Z = norm.ppf(rng.uniform(1e-9, 1 - 1e-9, size=(future_steps, simulations)))
        daily_returns = np.exp(drift + stdev * Z)

        price_paths = np.zeros((future_steps + 1, simulations))
        price_paths[0] = current_price

        for t in range(1, future_steps + 1):
            price_paths[t] = price_paths[t - 1] * daily_returns[t - 1]

        # Calculate percentiles (index 0 is current_price, indices 1..future_steps are simulated)
        median_path = np.percentile(price_paths, 50, axis=1).tolist()
        lower_bound = np.percentile(price_paths, 5, axis=1).tolist()  # 5th percentile
        upper_bound = np.percentile(price_paths, 95, axis=1).tolist()  # 95th percentile

        return {
            "symbol": symbol,
            "current_price": float(current_price),
            "future_steps": future_steps,
            "median_path": median_path,
            "lower_bound": lower_bound,
            "upper_bound": upper_bound,
        }
    except Exception as e:
        logger.error(f"Error in monte_carlo_simulation: {e}")
        return {"error": str(e)}


_TIMEFRAME_ANNUAL_FACTORS = {
    "1m": 525600,
    "3m": 175200,
    "5m": 105120,
    "15m": 35040,
    "30m": 17520,
    "1h": 8760,
    "2h": 4380,
    "4h": 2190,
    "6h": 1460,
    "8h": 1095,
    "12h": 730,
    "1d": 365,
    "3d": 121.67,
    "1w": 52,
}


def _safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    return None if (np.isnan(f) or np.isinf(f)) else f


@mcp.tool()
def compute_quant_risk_metrics(
    exchange: str,
    symbol: str,
    timeframe: str = "1h",
    limit: int = 500,
    confidence: float = 0.95,
) -> Dict[str, Any]:
    """
    Computes institutional quantitative risk & regime metrics from historical OHLCV:
    Sharpe, Sortino, Calmar, Max Drawdown, Historical VaR/CVaR (Expected Shortfall),
    VaR 99%, Skewness, Kurtosis, ATR-14, VWAP, EMAs (20/50/200), and market regime.
    """
    if not (0.5 < confidence < 1.0):
        return {"error": "confidence must be strictly between 0.5 and 1.0"}
    try:
        df = _fetch_ohlcv(exchange, symbol, timeframe, limit)
        if df.empty or len(df) < 30:
            return {"error": "Not enough historical data (minimum 30 candles required)"}

        close = df["close"].astype(float)
        log_ret = np.log(close / close.shift(1)).dropna()
        if log_ret.empty:
            return {"error": "Insufficient return series for risk calculations"}

        ann_factor = float(_TIMEFRAME_ANNUAL_FACTORS.get(timeframe.lower(), 8760))
        mean_ret = float(log_ret.mean())
        std_ret = float(log_ret.std(ddof=1))
        ann_return = mean_ret * ann_factor
        ann_vol = std_ret * np.sqrt(ann_factor)

        sharpe = (ann_return / ann_vol) if ann_vol > 0 else 0.0

        downside = log_ret[log_ret < 0]
        downside_std = float(downside.std(ddof=1)) if len(downside) > 1 else 0.0
        downside_ann_vol = downside_std * np.sqrt(ann_factor)
        sortino = (ann_return / downside_ann_vol) if downside_ann_vol > 0 else None

        cum_returns = close / close.iloc[0]
        running_max = cum_returns.cummax()
        drawdowns = (cum_returns / running_max) - 1.0
        max_drawdown = float(drawdowns.min())
        max_drawdown_pct = max_drawdown * 100.0
        calmar = (ann_return / abs(max_drawdown)) if max_drawdown < 0 else None

        tail_prob = (1.0 - confidence) * 100.0
        var_cutoff = float(np.percentile(log_ret, tail_prob))
        tail_losses = log_ret[log_ret <= var_cutoff]
        cvar = float(tail_losses.mean()) if not tail_losses.empty else var_cutoff
        var_99 = float(np.percentile(log_ret, 1.0))

        skewness = _safe_float(log_ret.skew())
        kurtosis = _safe_float(log_ret.kurt())

        current_price = float(close.iloc[-1])

        atr_14 = None
        atr_pct = None
        if {"high", "low", "close"}.issubset(df.columns):
            atr_series = ta.atr(df["high"].astype(float), df["low"].astype(float), close, length=14)
            if atr_series is not None and not atr_series.dropna().empty:
                atr_14 = _safe_float(atr_series.iloc[-1])
                if atr_14 is not None and current_price > 0:
                    atr_pct = (atr_14 / current_price) * 100.0

        vwap = None
        if {"high", "low", "close", "volume"}.issubset(df.columns):
            vol = df["volume"].astype(float)
            total_vol = float(vol.sum())
            if total_vol > 0:
                typical_price = (df["high"].astype(float) + df["low"].astype(float) + close) / 3.0
                vwap = _safe_float((typical_price * vol).sum() / total_vol)

        ema_20 = _safe_float(close.ewm(span=20, adjust=False).mean().iloc[-1])
        ema_50 = _safe_float(close.ewm(span=50, adjust=False).mean().iloc[-1])
        ema_200 = _safe_float(close.ewm(span=200, adjust=False).mean().iloc[-1])

        if ann_vol >= 1.2 or abs(max_drawdown_pct) >= 25.0:
            regime = "high_vol_stress"
        elif ema_20 is not None and ema_50 is not None and current_price > ema_20 > ema_50:
            regime = "trending_bull"
        elif ema_20 is not None and ema_50 is not None and current_price < ema_20 < ema_50:
            regime = "trending_bear"
        else:
            regime = "mean_reverting"

        return {
            "symbol": symbol,
            "exchange": exchange,
            "timeframe": timeframe,
            "observations": int(len(df)),
            "confidence": float(confidence),
            "current_price": _safe_float(current_price),
            "annualized_return": _safe_float(ann_return),
            "annualized_volatility": _safe_float(ann_vol),
            "sharpe_ratio": _safe_float(sharpe),
            "sortino_ratio": _safe_float(sortino),
            "calmar_ratio": _safe_float(calmar),
            "max_drawdown_pct": _safe_float(max_drawdown_pct),
            "historical_var_pct": _safe_float(abs(var_cutoff) * 100.0),
            "cvar_expected_shortfall_pct": _safe_float(abs(cvar) * 100.0),
            "var_99_pct": _safe_float(abs(var_99) * 100.0),
            "skewness": skewness,
            "kurtosis": kurtosis,
            "atr_14": atr_14,
            "atr_pct": _safe_float(atr_pct),
            "vwap": vwap,
            "ema_20": ema_20,
            "ema_50": ema_50,
            "ema_200": ema_200,
            "regime": regime,
        }
    except Exception as e:
        logger.error(f"Error in compute_quant_risk_metrics: {e}")
        return {"error": str(e)}


@mcp.tool()
def calculate_position_size(
    account_balance_usd: float,
    risk_per_trade_pct: float,
    entry_price: float,
    stop_loss_price: float,
    win_rate: Optional[float] = None,
    reward_risk_ratio: Optional[float] = None,
    max_position_usd: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Calculates disciplined institutional position sizing using fixed-fractional risk,
    optional fractional Kelly criterion, max notional cap, and R-multiple take-profit targets.
    """
    if account_balance_usd <= 0:
        return {"error": "account_balance_usd must be positive"}
    if not (0 < risk_per_trade_pct <= 100):
        return {"error": "risk_per_trade_pct must be between 0 and 100"}
    if entry_price <= 0 or stop_loss_price <= 0:
        return {"error": "entry_price and stop_loss_price must be positive"}
    if entry_price == stop_loss_price:
        return {"error": "entry_price and stop_loss_price cannot be equal"}
    if max_position_usd is not None and max_position_usd <= 0:
        return {"error": "max_position_usd must be positive when provided"}

    side = "long" if entry_price > stop_loss_price else "short"
    stop_distance = abs(entry_price - stop_loss_price)
    stop_distance_pct = (stop_distance / entry_price) * 100.0
    risk_usd = account_balance_usd * (risk_per_trade_pct / 100.0)

    recommended_units = risk_usd / stop_distance
    notional_usd = recommended_units * entry_price
    capped = False

    if max_position_usd is not None and notional_usd > max_position_usd:
        notional_usd = float(max_position_usd)
        recommended_units = notional_usd / entry_price
        risk_usd = recommended_units * stop_distance
        capped = True

    sign = 1.0 if side == "long" else -1.0
    take_profit_targets = {
        "1R": round(entry_price + sign * stop_distance * 1.0, 8),
        "2R": round(entry_price + sign * stop_distance * 2.0, 8),
        "3R": round(entry_price + sign * stop_distance * 3.0, 8),
    }

    result: Dict[str, Any] = {
        "side": side,
        "entry_price": float(entry_price),
        "stop_loss_price": float(stop_loss_price),
        "stop_distance_pct": round(stop_distance_pct, 4),
        "risk_usd": round(risk_usd, 4),
        "recommended_units": round(recommended_units, 8),
        "notional_usd": round(notional_usd, 4),
        "capped": capped,
        "take_profit_targets": take_profit_targets,
    }

    if win_rate is not None and reward_risk_ratio is not None:
        if not (0.0 <= win_rate <= 1.0):
            return {"error": "win_rate must be between 0.0 and 1.0"}
        if reward_risk_ratio <= 0:
            return {"error": "reward_risk_ratio must be positive"}
        raw_kelly = win_rate - ((1.0 - win_rate) / reward_risk_ratio)
        full_kelly_pct = max(0.0, raw_kelly * 100.0)
        half_kelly_pct = full_kelly_pct * 0.5
        result["full_kelly_pct"] = round(full_kelly_pct, 4)
        result["half_kelly_pct"] = round(half_kelly_pct, 4)
        result["kelly_notional_usd"] = round(
            account_balance_usd * (half_kelly_pct / 100.0), 4
        )

    return result


if __name__ == "__main__":
    print(
        "Starting ta_mcp on http://127.0.0.1:7003/mcp — Crypto MCP Server (Corax CoLAB - The Future of Edge AI & Blockchain)"
    )
    # transport, bind (address:port), mount_path
    mcp.run("streamable-http")
