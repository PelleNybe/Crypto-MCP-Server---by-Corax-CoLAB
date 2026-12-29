import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Download } from 'lucide-react';
import socket from '../socket';
import { authenticatedFetch } from '../auth';
import TypewriterText from './TypewriterText';
import Tooltip from './Tooltip';
import { useToast } from '../hooks/useToast';
import { downloadProtectedExport } from '../utils/exportOrders';

const STATUS_STYLES: Record<string, React.CSSProperties> = {
  placed: { color: '#10b981', textShadow: '0 0 5px rgba(16, 185, 129, 0.5)' },
  pending: { color: '#f59e0b', textShadow: '0 0 5px rgba(245, 158, 11, 0.5)' },
  executing: { color: '#38bdf8', textShadow: '0 0 5px rgba(56, 189, 248, 0.5)' },
  rejected: { color: '#f97316', textShadow: '0 0 5px rgba(249, 115, 22, 0.4)' },
  preview: { color: '#94a3b8' },
  error: { color: '#ef4444', textShadow: '0 0 5px rgba(239, 68, 68, 0.5)' },
  default: { color: '#94a3b8' }
};

const FILTER_STATUSES = ['all', 'pending', 'placed', 'rejected', 'preview', 'error'] as const;

const OrderRow = React.memo(({
  o,
  idx,
  approveOrder,
  rejectOrder
}: {
  o: any;
  idx: number;
  approveOrder: (id: number) => void;
  rejectOrder: (id: number) => void;
}) => {
  return (
    <>
      <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', transition: 'background 0.3s' }} className="table-row-hover">
        <td style={{ padding: '12px 10px', fontSize: '12px', color: '#cbd5e1' }}>{new Date(o.created_at || new Date()).toLocaleString()}</td>
        <td style={{ padding: '12px 10px', fontWeight: 'bold', color: '#f8fafc' }}>{o.symbol}</td>
        <td style={{ padding: '12px 10px', textTransform: 'uppercase' }}>
          <span style={{ color: o.side === 'buy' ? '#10b981' : '#ef4444', fontWeight: 'bold' }}>{o.side}</span> / <span style={{ color: '#94a3b8' }}>{o.type}</span>
        </td>
        <td style={{ padding: '12px 10px', color: '#cbd5e1' }}>{o.amount} <span style={{ color: '#64748b' }}>@</span> {o.price || 'Market'}</td>
        <td style={{ padding: '12px 10px', textTransform: 'uppercase', fontWeight: 'bold', ...(STATUS_STYLES[o.status] || STATUS_STYLES.default) }}>
          {o.status}
        </td>
        <td style={{ padding: '12px 10px' }}>
          {o.status === 'pending' && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <Tooltip text="Manually approve this pending autonomous trade">
                <button onClick={() => approveOrder(o.id)} aria-label={`Approve order ${o.id || idx}`} className="btn-primary" style={{ padding: '5px 10px', fontSize: '10px', letterSpacing: '1px' }}>
                  APPROVE
                </button>
              </Tooltip>
              <Tooltip text="Veto and reject this pending autonomous trade">
                <button onClick={() => rejectOrder(o.id)} aria-label={`Reject order ${o.id || idx}`} className="btn-danger" style={{ padding: '5px 10px', fontSize: '10px', letterSpacing: '1px' }}>
                  REJECT
                </button>
              </Tooltip>
            </div>
          )}
        </td>
      </tr>
      {o.reasoning && (
        <tr style={{ background: 'rgba(15, 23, 42, 0.45)', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
          <td colSpan={6} style={{ padding: '6px 12px', fontSize: '11px', color: '#94a3b8' }}>
            <strong style={{ color: '#38bdf8' }}>AI Reasoning:</strong> {o.reasoning}
          </td>
        </tr>
      )}
    </>
  );
});

export default function OrdersLogPanel() {
  const [orders, setOrders] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [symbolQuery, setSymbolQuery] = useState<string>('');
  const rowsPerPage = 6;
  const { addToast } = useToast();

  useEffect(() => {
    let active = true;
    const fetchOrders = async () => {
      try {
        const res = await authenticatedFetch('/api/orders');
        const data = await res.json();
        if (data.ok && active) setOrders(data.data);
      } catch (err) {
        console.error('Failed to fetch orders', err);
      }
    };
    fetchOrders();

    const handleOrderPlaced = (o: any) => {
      setOrders((prev) => {
        const exists = prev.some((item) => item.id === o.id);
        if (exists) {
          return prev.map((item) => (item.id === o.id ? { ...item, ...o, status: 'placed' } : item));
        }
        return [o, ...prev];
      });
      const sideUpper = o.side ? o.side.toUpperCase() : 'UNKNOWN';
      addToast(`Order placed: ${sideUpper} ${o.amount} ${o.symbol}`, 'success');
    };
    const handleOrderPending = (o: any) => {
      setOrders((prev) => [o, ...prev]);
      const sideUpper = o.side ? o.side.toUpperCase() : 'UNKNOWN';
      addToast(`Order pending approval: ${sideUpper} ${o.amount} ${o.symbol}`, 'warning');
    };
    const handleOrderUpdated = (u: any) => {
      setOrders((prev) => prev.map((item) => (item.id === u.id ? { ...item, ...u } : item)));
    };

    socket.on('order_placed', handleOrderPlaced);
    socket.on('order_pending', handleOrderPending);
    socket.on('order_updated', handleOrderUpdated);

    return () => {
      active = false;
      socket.off('order_placed', handleOrderPlaced);
      socket.off('order_pending', handleOrderPending);
      socket.off('order_updated', handleOrderUpdated);
    };
  }, [addToast]);

  const filteredOrders = useMemo(() => {
    const q = symbolQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const matchStatus = statusFilter === 'all' || String(o.status || '').toLowerCase() === statusFilter;
      const matchSymbol = !q || String(o.symbol || '').toLowerCase().includes(q) || String(o.exchange || '').toLowerCase().includes(q);
      return matchStatus && matchSymbol;
    });
  }, [orders, statusFilter, symbolQuery]);

  const totalPages = useMemo(() => Math.ceil(filteredOrders.length / rowsPerPage) || 1, [filteredOrders.length, rowsPerPage]);
  const safePage = Math.min(page, totalPages);
  const currentOrders = useMemo(() => filteredOrders.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage), [filteredOrders, safePage, rowsPerPage]);

  const approveOrder = useCallback(async (orderId: number) => {
    try {
      const res = await authenticatedFetch('/api/order/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId })
      });
      const data = await res.json();
      if (data.ok) {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'placed', response: JSON.stringify(data.data) } : o)));
        addToast('Order successfully approved', 'success');
      } else {
        addToast('Approve failed: ' + data.error, 'error');
      }
    } catch (err: any) {
      addToast('Approve Error: ' + err.message, 'error');
    }
  }, [addToast]);

  const rejectOrder = useCallback(async (orderId: number) => {
    try {
      const res = await authenticatedFetch('/api/order/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, reason: 'Manual veto via dashboard' })
      });
      const data = await res.json();
      if (data.ok) {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'rejected' } : o)));
        addToast('Order rejected', 'warning');
      } else {
        addToast('Reject failed: ' + data.error, 'error');
      }
    } catch (err: any) {
      addToast('Reject Error: ' + err.message, 'error');
    }
  }, [addToast]);

  const handleExportCsv = async () => {
    try {
      await downloadProtectedExport('csv');
      addToast('Exported orders CSV', 'success');
    } catch (err: any) {
      addToast(err?.message || 'CSV export failed', 'error');
    }
  };

  return (
    <div className="card interactive-element glass-panel" style={{ overflowX: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <h2 className="glitch" data-text="Execution Archive" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#10b981', textTransform: 'uppercase', margin: 0 }}>
          Execution Archive
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button type="button" onClick={handleExportCsv} className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '10px' }}>
            <Download size={12} /> CSV
          </button>
          <div className="status-indicator-live" role="status" aria-live="polite" aria-label="Socket Connected" style={{ width: '8px', height: '8px', background: '#3b82f6', borderRadius: '50%', boxShadow: '0 0 10px #3b82f6' }}></div>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {FILTER_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className="btn-outline"
              style={{
                padding: '4px 9px',
                fontSize: '10px',
                borderColor: statusFilter === st ? '#10b981' : '#334155',
                color: statusFilter === st ? '#10b981' : '#94a3b8'
              }}
            >
              {st}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={symbolQuery}
          onChange={(e) => {
            setSymbolQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Search symbol/exchange..."
          aria-label="Filter orders by symbol"
          style={{ fontSize: '11px', padding: '5px 10px', width: '190px' }}
        />
      </div>

      <div style={{ flexGrow: 1, minHeight: '280px' }}>
        <table className="table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontFamily: 'monospace' }}>
          <caption className="sr-only">Execution Archive Orders Log</caption>
          <thead>
            <tr style={{ borderBottom: '2px solid rgba(255,255,255,0.1)', color: '#94a3b8', textTransform: 'uppercase', fontSize: '11px', letterSpacing: '1px' }}>
              <th style={{ padding: '10px' }}>Timestamp</th>
              <th style={{ padding: '10px' }}>Vector</th>
              <th style={{ padding: '10px' }}>Directive</th>
              <th style={{ padding: '10px' }}>Quantity</th>
              <th style={{ padding: '10px' }}>Status</th>
              <th style={{ padding: '10px' }}>Auth</th>
            </tr>
          </thead>
          <tbody>
            {currentOrders.map((o: any, idx) => (
              <OrderRow key={o.id || idx} o={o} idx={idx} approveOrder={approveOrder} rejectOrder={rejectOrder} />
            ))}
            {currentOrders.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '40px 20px', color: '#64748b' }}>
                  <div style={{ fontSize: '24px', marginBottom: '10px', opacity: 0.5 }}>∅</div>
                  <TypewriterText text="No execution records found in current timeline." speed={30} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filteredOrders.length > rowsPerPage && (
        <nav aria-label="Orders log pagination" style={{ display: 'flex', justifyContent: 'center', gap: '15px', marginTop: 'auto', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
          <Tooltip text={safePage === 1 ? 'Already on the first page' : 'Go to previous page'}>
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage === 1} aria-label="Previous page" className="btn-outline" style={{ padding: '6px 15px', fontSize: '12px' }}>
              &larr; PREV
            </button>
          </Tooltip>
          <span aria-live="polite" aria-atomic="true" style={{ color: '#94a3b8', display: 'flex', alignItems: 'center', fontFamily: 'monospace', fontSize: '12px', background: 'rgba(0,0,0,0.3)', padding: '0 15px', borderRadius: '4px' }}>
            PAGE <span style={{ color: '#fff', margin: '0 5px' }}>{safePage}</span> OF <span style={{ color: '#fff', margin: '0 5px' }}>{totalPages}</span>
          </span>
          <Tooltip text={safePage === totalPages ? 'Already on the last page' : 'Go to next page'}>
            <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages} aria-label="Next page" className="btn-outline" style={{ padding: '6px 15px', fontSize: '12px' }}>
              NEXT &rarr;
            </button>
          </Tooltip>
        </nav>
      )}
    </div>
  );
}
