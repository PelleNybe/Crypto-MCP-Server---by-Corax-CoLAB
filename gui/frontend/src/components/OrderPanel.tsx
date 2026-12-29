import React, { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, Layers } from 'lucide-react';
import NeuralTradeVisualizer from './features/NeuralTradeVisualizer';
import { authenticatedFetch } from '../auth';
import { callMcpEndpoint } from '../api_mcp';
import socket from '../socket';
import { useDebounce } from '../hooks/useDebounce';
import { useToast } from '../hooks/useToast';
import Tooltip from './Tooltip';

export default function OrderPanel() {
  const [exchange, setExchange] = useState('binance');
  const [symbol, setSymbol] = useState('BTC/USDT');
  const [side, setSide] = useState('buy');
  const [type, setType] = useState('market');
  const [amount, setAmount] = useState<number>(0.001);
  const [price, setPrice] = useState<number | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [slippage, setSlippage] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [routingActive, setRoutingActive] = useState(false);
  const [confirmingLive, setConfirmingLive] = useState(false);
  const [killSwitchActive, setKillSwitchActive] = useState(false);
  const { addToast } = useToast();

  const debouncedExchange = useDebounce(exchange, 500);
  const debouncedSymbol = useDebounce(symbol, 500);
  const debouncedSide = useDebounce(side, 500);
  const debouncedType = useDebounce(type, 500);
  const debouncedAmount = useDebounce(amount, 500);
  const debouncedPrice = useDebounce(price, 500);
  const isMounted = React.useRef(true);

  useEffect(() => {
    isMounted.current = true;
    authenticatedFetch('/api/risk/status')
      .then((r) => r.json())
      .then((d) => {
        if (isMounted.current && d?.ok && d.data) {
          setKillSwitchActive(Boolean(d.data.killSwitch));
        }
      })
      .catch(() => {});

    const handleRiskUpdate = (status: any) => {
      if (isMounted.current && status) {
        setKillSwitchActive(Boolean(status.killSwitch));
      }
    };
    socket.on('risk_updated', handleRiskUpdate);
    return () => {
      isMounted.current = false;
      socket.off('risk_updated', handleRiskUpdate);
    };
  }, []);

  const previewOrderDebounced = useCallback(async () => {
    setRoutingActive(true);
    try {
      const resp = await authenticatedFetch('/api/order/dry_run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exchange: debouncedExchange,
          symbol: debouncedSymbol,
          side: debouncedSide,
          type: debouncedType,
          amount: debouncedAmount,
          price: debouncedPrice,
          persist: false
        })
      });
      const j = await resp.json();
      if (j.ok && isMounted.current) setPreview(j.data);
    } catch {
      // Suppress auto-preview network errors
    } finally {
      setTimeout(() => {
        if (isMounted.current) setRoutingActive(false);
      }, 400);
    }
  }, [debouncedExchange, debouncedSymbol, debouncedSide, debouncedType, debouncedAmount, debouncedPrice]);

  useEffect(() => {
    if (debouncedExchange && debouncedSymbol && debouncedAmount > 0) {
      const timeoutId = setTimeout(() => {
        previewOrderDebounced();
      }, 0);
      return () => clearTimeout(timeoutId);
    }
  }, [debouncedExchange, debouncedSymbol, debouncedSide, debouncedType, debouncedAmount, debouncedPrice, previewOrderDebounced]);

  const previewOrder = useCallback(async () => {
    setRoutingActive(true);
    try {
      const resp = await authenticatedFetch('/api/order/dry_run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exchange, symbol, side, type, amount, price })
      });
      const j = await resp.json();
      if (j.ok && isMounted.current) setPreview(j.data);
      else if (isMounted.current) addToast(j.error, 'error');
    } catch (err: any) {
      if (isMounted.current) addToast(err?.message || 'Preview failed', 'error');
    } finally {
      setTimeout(() => {
        if (isMounted.current) setRoutingActive(false);
      }, 1500);
    }
  }, [exchange, symbol, side, type, amount, price, addToast]);

  const checkSlippage = useCallback(async () => {
    setRoutingActive(true);
    try {
      const data = await callMcpEndpoint('MCP_CCXT', 'analyze_execution_impact', {
        exchange,
        symbol,
        side,
        amount,
        limit: 50
      }, 1);
      if (data?.error) {
        addToast(data.error, 'error');
      } else if (isMounted.current) {
        setSlippage(data);
        if (data?.warning) addToast(data.warning, 'warning');
      }
    } catch (err: any) {
      addToast(err?.message || 'Slippage check unavailable', 'error');
    } finally {
      setTimeout(() => {
        if (isMounted.current) setRoutingActive(false);
      }, 400);
    }
  }, [exchange, symbol, side, amount, addToast]);

  const executeLiveOrder = useCallback(async () => {
    setConfirmingLive(false);
    setRoutingActive(true);
    try {
      const resp = await authenticatedFetch('/api/order/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exchange, symbol, side, type, amount, price, execute: true })
      });
      const j = await resp.json();
      if (isMounted.current) {
        if (j.ok) {
          setResult(j.data);
          addToast('Order placed', 'success');
        } else {
          addToast(j.error, 'error');
        }
      }
    } catch (err: any) {
      if (isMounted.current) addToast(err?.message || 'Order execution failed', 'error');
    } finally {
      setTimeout(() => {
        if (isMounted.current) setRoutingActive(false);
      }, 1500);
    }
  }, [exchange, symbol, side, type, amount, price, addToast]);

  const sideUpper = React.useMemo(() => side.toUpperCase(), [side]);

  return (
    <div className="card interactive-element glass-panel">
      <h3 className="glitch" data-text="Terminal Order Execution">Terminal Order Execution</h3>

      {killSwitchActive && (
        <div role="alert" className="mono" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px', marginBottom: '12px', borderRadius: '6px', background: 'rgba(127, 29, 29, 0.35)', border: '1px solid #ef4444', color: '#fca5a5', fontSize: '12px' }}>
          <AlertOctagon size={16} />
          <span>Emergency Kill Switch engaged — live execution is locked.</span>
        </div>
      )}

      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="exchangeInput" className="sr-only">Exchange Node</label>
          <input id="exchangeInput" aria-label="Enter Exchange Name" placeholder="Exchange (e.g. binance)" value={exchange} onChange={(e) => setExchange(e.target.value)} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="symbolInput" className="sr-only">Asset Target</label>
          <input id="symbolInput" aria-label="Enter Trading Symbol" placeholder="Symbol (e.g. BTC/USDT)" value={symbol} onChange={(e) => setSymbol(e.target.value)} />
        </div>

        <div style={{ display: 'flex', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
            <label htmlFor="sideSelect" className="sr-only">Protocol Directive</label>
            <select id="sideSelect" aria-label="Order Side" value={side} onChange={(e) => setSide(e.target.value)} style={{ color: side === 'buy' ? '#10b981' : '#ef4444', textTransform: 'uppercase' }}>
              <option value="buy">Initiate Buy</option>
              <option value="sell">Execute Sell</option>
            </select>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
            <label htmlFor="typeSelect" className="sr-only">Execution Type</label>
            <select id="typeSelect" aria-label="Order Type" value={type} onChange={(e) => setType(e.target.value)} style={{ color: '#60a5fa', textTransform: 'uppercase' }}>
              <option value="market">Market</option>
              <option value="limit">Limit</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="amountInput" className="sr-only">Quantity Vector</label>
          <input id="amountInput" aria-label="Enter Trade Amount" placeholder="Amount" type="number" step="any" value={amount} onChange={(e) => setAmount(Number(e.target.value))} style={{ color: '#f8fafc' }} />
        </div>

        {type === 'limit' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label htmlFor="priceInput" className="sr-only">Target Limit</label>
            <input id="priceInput" aria-label="Enter Limit Price" placeholder="Price" type="number" step="any" value={price ?? ''} onChange={(e) => setPrice(Number(e.target.value))} style={{ color: '#f8fafc' }} />
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: '6px', flexWrap: 'wrap' }}>
          <Tooltip text="Calculate potential fees and exact amounts without placing real order">
            <button type="button" className="btn-outline" onClick={previewOrder} disabled={routingActive} style={{ flex: '1 1 110px', padding: '10px', fontSize: '11px' }}>
              Preview
            </button>
          </Tooltip>
          <Tooltip text="Walk live L2 order book to estimate VWAP fill & slippage">
            <button type="button" className="btn-outline" onClick={checkSlippage} disabled={routingActive} style={{ flex: '1 1 120px', padding: '10px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', borderColor: '#38bdf8', color: '#7dd3fc' }}>
              <Layers size={13} /> Slippage
            </button>
          </Tooltip>
          <Tooltip text="Requires inline confirmation before live submission">
            <button
              type="button"
              className={side === 'buy' ? 'btn-primary' : 'btn-danger'}
              onClick={() => setConfirmingLive(true)}
              disabled={routingActive || killSwitchActive}
              aria-label={routingActive ? 'Placing order...' : 'Place Order'}
              style={{ flex: '1 1 140px', padding: '10px', fontSize: '12px' }}
            >
              {killSwitchActive ? 'HALTED' : `${sideUpper} LIVE`}
            </button>
          </Tooltip>
        </div>

        {/* Inline two-step live confirmation (replaces window.confirm) */}
        {confirmingLive && !killSwitchActive && (
          <div role="alertdialog" aria-label="Confirm live order" className="mono" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', borderRadius: '6px', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid #f59e0b', fontSize: '12px' }}>
            <div style={{ color: '#fde68a' }}>
              Confirm live <strong>{sideUpper}</strong> of <strong>{amount} {symbol}</strong> ({type}) on <strong>{exchange}</strong>?
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" onClick={executeLiveOrder} className={side === 'buy' ? 'btn-primary' : 'btn-danger'} style={{ flex: 1, fontSize: '11px' }}>
                Confirm Live Order
              </button>
              <button type="button" onClick={() => setConfirmingLive(false)} className="btn-outline" style={{ flex: 1, fontSize: '11px' }}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {slippage && (
          <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px', background: 'rgba(15, 23, 42, 0.85)', border: `1px solid ${slippage.warning ? '#f59e0b' : '#38bdf8'}`, padding: '10px', borderRadius: '4px', fontSize: '11px', color: '#cbd5e1' }}>
            <div>VWAP Fill: <strong>{slippage.vwap_fill_price}</strong></div>
            <div>Slippage: <strong style={{ color: slippage.slippage_bps > 50 ? '#ef4444' : '#10b981' }}>{slippage.slippage_bps} bps</strong></div>
            <div>Spread: <strong>{slippage.spread_bps} bps</strong></div>
            <div>Imbalance: <strong>{slippage.order_book_imbalance}</strong></div>
          </div>
        )}

        {preview && <pre aria-live="polite" role="status" style={{ background: 'rgba(15, 23, 42, 0.8)', border: '1px solid #334155', padding: 10, overflowX: 'auto', borderRadius: '4px', fontSize: '11px', color: '#94a3b8' }}>{JSON.stringify(preview, null, 2)}</pre>}
        {result && <pre aria-live="polite" role="status" style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid #10b981', padding: 10, overflowX: 'auto', borderRadius: '4px', fontSize: '11px', color: '#10b981' }}>{JSON.stringify(result, null, 2)}</pre>}
      </div>

      <div style={{ marginTop: '20px' }}>
        <h4 style={{ fontSize: '12px', color: '#888', textTransform: 'uppercase', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <div className={routingActive ? 'status-indicator-live' : ''} style={{ width: '6px', height: '6px', borderRadius: '50%', background: routingActive ? '#10b981' : '#334155' }}></div>
          Smart Routing Diagnostics
        </h4>
        <NeuralTradeVisualizer active={routingActive} exchange={exchange} symbol={symbol} />
      </div>
    </div>
  );
}
