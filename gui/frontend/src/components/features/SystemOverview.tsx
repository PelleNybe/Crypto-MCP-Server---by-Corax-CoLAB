import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Server } from 'lucide-react';
import { authenticatedFetch } from '../../auth';

interface NodeHealth {
  name: string;
  status: 'online' | 'offline';
  latencyMs: number;
  circuitBreaker: 'closed' | 'open' | 'half-open';
}

interface SystemHealthResponse {
  ok: boolean;
  timestamp: string;
  summary: {
    onlineNodes: number;
    totalNodes: number;
    overallStatus: string;
  };
  backend: {
    uptimeSeconds: number;
    memoryRssMb: number;
    heapUsedMb: number;
    db: { status: string; latencyMs: number };
    wsClients: number;
    activeSessions: number;
    cacheHitRatio: number;
    mcpCacheSize: number;
    apiCacheSize: number;
    killSwitch: boolean;
  };
  nodes: NodeHealth[];
}

const NODE_LABELS: Record<string, string> = {
  MCP_CCXT: 'CCXT Exchange (:7001)',
  MCP_ONCHAIN: 'On-Chain Web3 (:7002)',
  MCP_TA: 'Quant / TA (:7003)',
  MCP_PORTFOLIO: 'Portfolio Sync (:7004)',
  MCP_NOTIFIER: 'Notifier (:7005)',
  MCP_COINGECKO: 'CoinGecko (:7010)',
  MCP_FREQTRADE: 'Freqtrade (:7011)',
  MCP_OCTOBOT: 'OctoBot (:7012)',
  MCP_HUMMINGBOT: 'Hummingbot (:7013)',
  MCP_SUPERALGOS: 'Superalgos (:7014)',
  MCP_LLM: 'Neural Net LLM (:7015)',
  MCP_NEWS: 'Crypto News (:7017)',
  MCP_HEADLINEARENA: 'HeadlineArena (:7018)'
};

const formatUptime = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

const StatusIndicator = React.memo(({ status }: { status: 'online' | 'offline' | 'checking' }) => {
  const color = status === 'online' ? '#10b981' : status === 'offline' ? '#ef4444' : '#f59e0b';
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={`Node status is ${status}`}
      style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
    >
      <div
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          backgroundColor: color,
          boxShadow: `0 0 8px ${color}`,
          animation: status === 'online' ? 'soft-pulse 2s infinite ease-in-out' : 'none'
        }}
      />
      <span className="mono" style={{ color, textTransform: 'uppercase', fontSize: '10px', fontWeight: 'bold' }}>
        {status}
      </span>
    </div>
  );
});

export default function SystemOverview() {
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchHealth = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authenticatedFetch('/api/system/health');
      const data = await res.json();
      if (data?.ok) {
        setHealth(data);
      }
    } catch (err) {
      console.error('Failed to fetch system health:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const init = setTimeout(fetchHealth, 0);
    const interval = setInterval(fetchHealth, 30000);
    return () => {
      clearTimeout(init);
      clearInterval(interval);
    };
  }, [fetchHealth]);

  return (
    <div className="card glass-panel" style={{ gridColumn: '1 / -1', border: '1px solid #334155', background: 'rgba(2, 2, 5, 0.8)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px', borderBottom: '1px solid #1e293b', paddingBottom: '10px' }}>
        <h2 style={{ margin: 0, color: '#10b981', textTransform: 'uppercase', letterSpacing: '2px', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Server size={22} /> Enterprise Mesh Health (13 MCP Nodes)
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span className="mono" style={{ fontSize: '12px', color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Activity size={14} color="#10b981" />
            {health ? `${health.summary.onlineNodes}/${health.summary.totalNodes} ONLINE` : 'PROBING...'}
          </span>
          <button type="button" onClick={fetchHealth} className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 12px', fontSize: '11px' }}>
            <RefreshCw size={13} className={loading ? 'lucide-spin' : ''} /> Probe
          </button>
        </div>
      </div>

      {/* Backend KPI Strip */}
      {health && (
        <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px', marginBottom: '18px' }}>
          {[
            ['UPTIME', formatUptime(health.backend.uptimeSeconds), '#10b981'],
            ['SQLITE', `${health.backend.db.status.toUpperCase()} (${health.backend.db.latencyMs}ms)`, health.backend.db.status === 'ok' ? '#10b981' : '#ef4444'],
            ['MEMORY RSS', `${health.backend.memoryRssMb} MB`, '#38bdf8'],
            ['CACHE HIT', `${health.backend.cacheHitRatio}%`, '#f59e0b'],
            ['WS CLIENTS', String(health.backend.wsClients), '#cbd5e1'],
            ['SESSIONS', String(health.backend.activeSessions), '#cbd5e1']
          ].map(([label, val, color]) => (
            <div key={label} style={{ background: 'rgba(15,23,42,0.75)', padding: '10px', borderRadius: '6px', border: '1px solid #1e293b' }}>
              <div style={{ fontSize: '10px', color: '#64748b' }}>{label}</div>
              <div style={{ fontSize: '14px', fontWeight: 'bold', color }}>{val}</div>
            </div>
          ))}
        </div>
      )}

      {/* 13 MCP Node Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
        {(health?.nodes || Object.keys(NODE_LABELS).map((name) => ({ name, status: 'checking' as const, latencyMs: 0, circuitBreaker: 'closed' as const }))).map((node) => {
          const cbColor = node.circuitBreaker === 'open' ? '#ef4444' : node.circuitBreaker === 'half-open' ? '#f59e0b' : '#64748b';
          return (
            <div key={node.name} style={{ background: 'rgba(0,0,0,0.5)', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span style={{ color: '#cbd5e1', fontWeight: 'bold', fontSize: '12px' }}>{NODE_LABELS[node.name] || node.name}</span>
                <StatusIndicator status={node.status} />
              </div>
              <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#64748b' }}>
                <span>Latency: {node.status === 'checking' ? '--' : `${node.latencyMs}ms`}</span>
                <span style={{ color: cbColor }}>CB: {node.circuitBreaker.toUpperCase()}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
