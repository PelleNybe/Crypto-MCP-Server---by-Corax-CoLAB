import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  Calculator,
  CheckCircle2,
  Download,
  FileText,
  RefreshCw,
  Save,
  ShieldAlert,
  TrendingUp
} from 'lucide-react';
import { authenticatedFetch } from '../../auth';
import { callMcpEndpoint } from '../../api_mcp';
import socket from '../../socket';
import { useToast } from '../../hooks/useToast';
import { downloadProtectedExport } from '../../utils/exportOrders';

interface RiskStatus {
  killSwitch: boolean;
  killSwitchReason: string;
  killSwitchUpdatedAt: string | null;
  maxOrderUsd: number;
  maxDailyUsd: number;
  allowedPairs: string[];
  blockedSymbols: string[];
  dailyExecutedUsd: number;
  dailyRemainingUsd: number;
  pendingOrdersCount: number;
}

interface AuditEntry {
  id: number;
  created_at: string;
  action: string;
  actor: string;
  request_id: string | null;
  status: string;
  details: string;
}

export default function RiskCommandPanel() {
  const { addToast } = useToast();
  const [risk, setRisk] = useState<RiskStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(false);

  // Risk policy editor fields
  const [maxOrderUsd, setMaxOrderUsd] = useState('100');
  const [maxDailyUsd, setMaxDailyUsd] = useState('1000');
  const [allowedPairsText, setAllowedPairsText] = useState('');
  const [blockedSymbolsText, setBlockedSymbolsText] = useState('');
  const [killReason, setKillReason] = useState('');
  const [haltBots, setHaltBots] = useState(true);

  // Quant risk lab
  const [quantExchange, setQuantExchange] = useState('binance');
  const [quantSymbol, setQuantSymbol] = useState('BTC/USDT');
  const [quantTimeframe, setQuantTimeframe] = useState('1h');
  const [quantResult, setQuantResult] = useState<any>(null);
  const [quantLoading, setQuantLoading] = useState(false);

  // Position sizing calculator
  const [acctBalance, setAcctBalance] = useState('10000');
  const [riskPct, setRiskPct] = useState('1');
  const [entryPrice, setEntryPrice] = useState('50000');
  const [stopPrice, setStopPrice] = useState('48500');
  const [winRate, setWinRate] = useState('0.55');
  const [rrRatio, setRrRatio] = useState('2.0');
  const [sizeResult, setSizeResult] = useState<any>(null);
  const [sizeLoading, setSizeLoading] = useState(false);

  const syncForm = useCallback((status: RiskStatus) => {
    setMaxOrderUsd(String(status.maxOrderUsd));
    setMaxDailyUsd(String(status.maxDailyUsd));
    setAllowedPairsText(status.allowedPairs.join(', '));
    setBlockedSymbolsText(status.blockedSymbols.join(', '));
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [riskRes, auditRes] = await Promise.all([
        authenticatedFetch('/api/risk/status').then((r) => r.json()),
        authenticatedFetch(
          `/api/audit?limit=50${actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : ''}`
        ).then((r) => r.json())
      ]);
      if (riskRes?.ok && riskRes.data) {
        setRisk(riskRes.data);
        syncForm(riskRes.data);
      }
      if (auditRes?.ok && Array.isArray(auditRes.data)) {
        setAuditLogs(auditRes.data);
      }
    } catch (err: any) {
      addToast(err?.message || 'Failed to load risk & audit telemetry', 'error');
    } finally {
      setLoading(false);
    }
  }, [actionFilter, addToast, syncForm]);

  useEffect(() => {
    const t = setTimeout(loadAll, 0);
    const handleRiskUpdate = (updated: RiskStatus) => {
      setRisk(updated);
      syncForm(updated);
    };
    socket.on('risk_updated', handleRiskUpdate);
    return () => {
      clearTimeout(t);
      socket.off('risk_updated', handleRiskUpdate);
    };
  }, [loadAll, syncForm]);

  const handleToggleKillSwitch = async (nextActive: boolean) => {
    try {
      const res = await authenticatedFetch('/api/risk/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: nextActive, reason: killReason, haltBots: nextActive && haltBots })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        addToast(data?.error || 'Kill switch toggle failed', 'error');
        return;
      }
      setRisk(data.data);
      addToast(
        nextActive ? 'EMERGENCY KILL SWITCH ACTIVATED — trading halted' : 'Trading resumed',
        nextActive ? 'error' : 'success'
      );
      loadAll();
    } catch (err: any) {
      addToast(err?.message || 'Kill switch request failed', 'error');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authenticatedFetch('/api/risk/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maxOrderUsd: Number(maxOrderUsd),
          maxDailyUsd: Number(maxDailyUsd),
          allowedPairs: allowedPairsText,
          blockedSymbols: blockedSymbolsText
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        addToast(data?.error || 'Failed to save risk policy', 'error');
        return;
      }
      setRisk(data.data);
      addToast('Risk policy updated & persisted', 'success');
      loadAll();
    } catch (err: any) {
      addToast(err?.message || 'Risk policy update failed', 'error');
    }
  };

  const runQuantMetrics = async () => {
    setQuantLoading(true);
    try {
      const data = await callMcpEndpoint('MCP_TA', 'compute_quant_risk_metrics', {
        exchange: quantExchange,
        symbol: quantSymbol,
        timeframe: quantTimeframe,
        limit: 300,
        confidence: 0.95
      }, 1);
      if (data?.error) {
        addToast(data.error, 'error');
      } else {
        setQuantResult(data);
      }
    } catch (err: any) {
      addToast(err?.message || 'TA MCP unavailable', 'error');
    } finally {
      setQuantLoading(false);
    }
  };

  const runPositionSizer = async () => {
    setSizeLoading(true);
    try {
      const params: Record<string, any> = {
        account_balance_usd: Number(acctBalance),
        risk_per_trade_pct: Number(riskPct),
        entry_price: Number(entryPrice),
        stop_loss_price: Number(stopPrice),
        max_position_usd: risk?.maxOrderUsd || undefined
      };
      if (winRate && rrRatio) {
        params.win_rate = Number(winRate);
        params.reward_risk_ratio = Number(rrRatio);
      }
      const data = await callMcpEndpoint('MCP_TA', 'calculate_position_size', params, 1);
      if (data?.error) {
        addToast(data.error, 'error');
      } else {
        setSizeResult(data);
      }
    } catch (err: any) {
      addToast(err?.message || 'Position sizing calculation failed', 'error');
    } finally {
      setSizeLoading(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      await downloadProtectedExport(format);
      addToast(`Exported orders.${format}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Export failed', 'error');
    }
  };

  const dailyPct = risk && risk.maxDailyUsd > 0
    ? Math.min(100, (risk.dailyExecutedUsd / risk.maxDailyUsd) * 100)
    : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Emergency Kill Switch Banner Card */}
      <div
        className="card glass-panel"
        style={{
          border: `1px solid ${risk?.killSwitch ? '#ef4444' : '#10b981'}`,
          background: risk?.killSwitch ? 'rgba(127, 29, 29, 0.28)' : 'rgba(2, 2, 5, 0.7)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {risk?.killSwitch ? <AlertOctagon size={22} color="#ef4444" /> : <CheckCircle2 size={22} color="#10b981" />}
            <div>
              <h3 style={{ margin: 0, color: risk?.killSwitch ? '#fca5a5' : '#10b981', letterSpacing: '1px' }}>
                {risk?.killSwitch ? 'GLOBAL KILL SWITCH: ENGAGED' : 'RISK ENGINE: ARMED & ACTIVE'}
              </h3>
              <div className="mono" style={{ fontSize: '11px', color: '#94a3b8' }}>
                {risk?.killSwitch
                  ? (risk.killSwitchReason || 'All live executions and approvals are locked.')
                  : `Pending HITL approvals: ${risk?.pendingOrdersCount ?? 0} • Daily budget used: $${risk?.dailyExecutedUsd?.toFixed(2) ?? '0.00'} / $${risk?.maxDailyUsd?.toFixed(2) ?? '0.00'}`}
              </div>
            </div>
          </div>
          <button type="button" onClick={loadAll} className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <RefreshCw size={14} className={loading ? 'lucide-spin' : ''} /> Refresh
          </button>
        </div>

        {/* Daily spend progress bar */}
        <div style={{ marginBottom: '14px' }}>
          <div style={{ height: '8px', width: '100%', background: 'rgba(255,255,255,0.08)', borderRadius: '4px', overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${dailyPct}%`,
                background: dailyPct > 85 ? '#ef4444' : dailyPct > 60 ? '#f59e0b' : '#10b981',
                transition: 'width 0.3s ease'
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <input
            type="text"
            value={killReason}
            onChange={(e) => setKillReason(e.target.value)}
            placeholder="Reason (e.g. abnormal volatility / exchange outage)"
            style={{ flex: '1 1 260px', fontSize: '12px' }}
          />
          <label className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#cbd5e1', cursor: 'pointer' }}>
            <input type="checkbox" checked={haltBots} onChange={(e) => setHaltBots(e.target.checked)} />
            Also halt Freqtrade & OctoBot
          </label>
          {risk?.killSwitch ? (
            <button type="button" onClick={() => handleToggleKillSwitch(false)} className="btn-primary">
              Resume Trading
            </button>
          ) : (
            <button type="button" onClick={() => handleToggleKillSwitch(true)} className="btn-danger">
              Engage Kill Switch
            </button>
          )}
        </div>
      </div>

      {/* Risk Policy Editor + Institutional Quant Lab */}
      <div className="dashboard-two-col">
        <form onSubmit={handleSaveConfig} className="card glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldAlert size={18} color="#38bdf8" />
            <h3 style={{ margin: 0, color: '#38bdf8' }}>Risk Policy Limits</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#94a3b8' }}>
              MAX ORDER (USD)
              <input type="number" min="1" step="any" value={maxOrderUsd} onChange={(e) => setMaxOrderUsd(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#94a3b8' }}>
              MAX DAILY NOTIONAL (USD)
              <input type="number" min="1" step="any" value={maxDailyUsd} onChange={(e) => setMaxDailyUsd(e.target.value)} />
            </label>
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#94a3b8' }}>
            ALLOWED PAIRS (comma-separated, empty = allow all in backend)
            <input type="text" placeholder="BTC/USDT, ETH/USDT" value={allowedPairsText} onChange={(e) => setAllowedPairsText(e.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#94a3b8' }}>
            BLOCKED SYMBOLS (comma-separated blacklist)
            <input type="text" placeholder="LUNA/USDT, MEME/USDT" value={blockedSymbolsText} onChange={(e) => setBlockedSymbolsText(e.target.value)} />
          </label>
          <button type="submit" className="btn-primary" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            <Save size={14} /> Save Risk Policy
          </button>
        </form>

        <div className="card glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Calculator size={18} color="#f59e0b" />
            <h3 style={{ margin: 0, color: '#f59e0b' }}>Position Sizing & Kelly Lab</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '10px', color: '#94a3b8' }}>
              BALANCE ($)
              <input type="number" value={acctBalance} onChange={(e) => setAcctBalance(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '10px', color: '#94a3b8' }}>
              RISK (%)
              <input type="number" step="0.1" value={riskPct} onChange={(e) => setRiskPct(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '10px', color: '#94a3b8' }}>
              ENTRY ($)
              <input type="number" value={entryPrice} onChange={(e) => setEntryPrice(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '10px', color: '#94a3b8' }}>
              STOP LOSS ($)
              <input type="number" value={stopPrice} onChange={(e) => setStopPrice(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '10px', color: '#94a3b8' }}>
              WIN RATE (0-1)
              <input type="number" step="0.01" value={winRate} onChange={(e) => setWinRate(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '10px', color: '#94a3b8' }}>
              R:R RATIO
              <input type="number" step="0.1" value={rrRatio} onChange={(e) => setRrRatio(e.target.value)} />
            </label>
          </div>
          <button type="button" onClick={runPositionSizer} disabled={sizeLoading} className="btn-outline" style={{ borderColor: '#f59e0b', color: '#fcd34d' }}>
            {sizeLoading ? 'Computing...' : 'Calculate Size (ta_mcp)'}
          </button>
          {sizeResult && (
            <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', fontSize: '11px', background: 'rgba(15,23,42,0.7)', padding: '10px', borderRadius: '6px' }}>
              <div>Side: <strong style={{ color: '#10b981', textTransform: 'uppercase' }}>{sizeResult.side}</strong></div>
              <div>Risk USD: <strong>${sizeResult.risk_usd}</strong></div>
              <div>Units: <strong>{sizeResult.recommended_units}</strong></div>
              <div>Notional: <strong>${sizeResult.notional_usd}{sizeResult.capped ? ' (CAPPED)' : ''}</strong></div>
              <div>Half-Kelly: <strong>{sizeResult.half_kelly_pct ?? 'N/A'}%</strong></div>
              <div>TP 2R: <strong>${sizeResult.take_profit_targets?.['2R']}</strong></div>
            </div>
          )}
        </div>
      </div>

      {/* Institutional Quant Risk Metrics */}
      <div className="card glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <TrendingUp size={18} color="#10b981" />
            <h3 style={{ margin: 0, color: '#10b981' }}>Quant Risk Analytics (VaR / CVaR / Sharpe / Sortino)</h3>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input type="text" value={quantExchange} onChange={(e) => setQuantExchange(e.target.value)} style={{ width: '110px', fontSize: '12px' }} aria-label="Quant exchange" />
            <input type="text" value={quantSymbol} onChange={(e) => setQuantSymbol(e.target.value)} style={{ width: '120px', fontSize: '12px' }} aria-label="Quant symbol" />
            <select value={quantTimeframe} onChange={(e) => setQuantTimeframe(e.target.value)} style={{ fontSize: '12px' }} aria-label="Quant timeframe">
              <option value="15m">15m</option>
              <option value="1h">1h</option>
              <option value="4h">4h</option>
              <option value="1d">1d</option>
            </select>
            <button type="button" onClick={runQuantMetrics} disabled={quantLoading} className="btn-primary">
              {quantLoading ? 'Analyzing...' : 'Run Risk Scan'}
            </button>
          </div>
        </div>
        {quantResult && (
          <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px' }}>
            {[
              ['REGIME', String(quantResult.regime || '--').toUpperCase(), '#38bdf8'],
              ['SHARPE', quantResult.sharpe_ratio?.toFixed(2) ?? '--', '#10b981'],
              ['SORTINO', quantResult.sortino_ratio?.toFixed(2) ?? '--', '#10b981'],
              ['MAX DD', `${quantResult.max_drawdown_pct?.toFixed(2) ?? '--'}%`, '#ef4444'],
              ['VaR 95%', `${quantResult.historical_var_pct?.toFixed(2) ?? '--'}%`, '#f59e0b'],
              ['CVaR 95%', `${quantResult.cvar_expected_shortfall_pct?.toFixed(2) ?? '--'}%`, '#ef4444'],
              ['ANN VOL', `${((quantResult.annualized_volatility ?? 0) * 100).toFixed(1)}%`, '#cbd5e1'],
              ['ATR %', `${quantResult.atr_pct?.toFixed(2) ?? '--'}%`, '#cbd5e1']
            ].map(([label, val, color]) => (
              <div key={label} style={{ background: 'rgba(15,23,42,0.75)', padding: '10px', borderRadius: '6px', border: '1px solid #1e293b' }}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>{label}</div>
                <div style={{ fontSize: '15px', fontWeight: 'bold', color }}>{val}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Immutable Audit Trail & Compliance Export */}
      <div className="card glass-panel" style={{ overflowX: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={18} color="#94a3b8" />
            <h3 style={{ margin: 0, color: '#f8fafc' }}>Immutable Audit Trail</h3>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="text"
              placeholder="Filter action (e.g. order.reject)"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              style={{ fontSize: '12px', width: '210px' }}
            />
            <button type="button" onClick={() => handleExport('csv')} className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px' }}>
              <Download size={13} /> Orders CSV
            </button>
            <button type="button" onClick={() => handleExport('json')} className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px' }}>
              <Download size={13} /> Orders JSON
            </button>
          </div>
        </div>
        <table className="table mono" style={{ fontSize: '11px' }}>
          <thead>
            <tr>
              <th>Time</th>
              <th>Action</th>
              <th>Status</th>
              <th>Actor</th>
              <th>Request ID</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {auditLogs.map((entry) => (
              <tr key={entry.id} className="table-row-hover">
                <td style={{ whiteSpace: 'nowrap', color: '#94a3b8' }}>{entry.created_at}</td>
                <td style={{ color: '#38bdf8' }}>{entry.action}</td>
                <td style={{ color: entry.status === 'success' ? '#10b981' : entry.status === 'blocked' || entry.status === 'denied' ? '#f59e0b' : '#ef4444' }}>
                  {entry.status.toUpperCase()}
                </td>
                <td style={{ color: '#cbd5e1' }}>{entry.actor}</td>
                <td style={{ color: '#64748b' }}>{entry.request_id ? entry.request_id.slice(0, 8) : '-'}</td>
                <td style={{ color: '#94a3b8', maxWidth: '340px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.details}>
                  {entry.details}
                </td>
              </tr>
            ))}
            {auditLogs.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '20px', color: '#64748b' }}>
                  No audit events recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
