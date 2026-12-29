import { useState, useEffect, useCallback, useMemo } from 'react'
import React from 'react'
import { AlertOctagon, Command, Loader, LogOut } from 'lucide-react'
import './styles.css'
import socket from './socket'

import PortfolioPanel from './components/PortfolioPanel'
import TickerPanel from './components/TickerPanel'
import OrderPanel from './components/OrderPanel'
import OrdersLogPanel from './components/OrdersLogPanel'
import ErrorBoundary from './components/ErrorBoundary'
import CommandPalette, { type CommandItem } from './components/CommandPalette'
import { downloadProtectedExport } from './utils/exportOrders'

const RiskRadarPanel = React.lazy(() => import('./components/features/RiskRadarPanel'))
const MarketSentimentAnalyzer = React.lazy(() => import('./components/features/MarketSentimentAnalyzer'))
const AlgoGridArchitect = React.lazy(() => import('./components/features/AlgoGridArchitect'))
const BacktestArenaPanel = React.lazy(() => import('./components/features/BacktestArenaPanel'))
const SystemOverview = React.lazy(() => import('./components/features/SystemOverview'))
const NeuralNetLiquidity = React.lazy(() => import('./components/features/NeuralNetLiquidity'))

const DarkPoolSonar = React.lazy(() => import('./components/features/DarkPoolSonar'))
const FlashCrashMatrix = React.lazy(() => import('./components/features/FlashCrashMatrix'))
const GalaxyView = React.lazy(() => import('./components/features/GalaxyView'))
const SentimentWordCloud = React.lazy(() => import('./components/features/SentimentWordCloud'))
const GasHologram = React.lazy(() => import('./components/features/GasHologram'))

const VolatilityMatrix = React.lazy(() => import('./components/features/VolatilityMatrix'))
const WhaleSonarSweep = React.lazy(() => import('./components/features/WhaleSonarSweep'))
const WhaleConstellations = React.lazy(() => import('./components/features/WhaleConstellations'))
const PredictiveGhosting = React.lazy(() => import('./components/features/PredictiveGhosting'))
const NewsSingularity = React.lazy(() => import('./components/features/NewsSingularity'))
const HoloTopographicOrderBook = React.lazy(() => import('./components/features/HoloTopographicOrderBook'))
const QuantumRiskMap = React.lazy(() => import('./components/features/QuantumRiskMap'))
const OrbitalPortfolio = React.lazy(() => import('./components/features/OrbitalPortfolio'))
const OracleCopilot = React.lazy(() => import('./components/features/OracleCopilot'))
const ArbitrageWormhole = React.lazy(() => import('./components/features/ArbitrageWormhole'))

const GlobalWeatherSystem = React.lazy(() => import('./components/features/GlobalWeatherSystem'))
const BotFleetPanel = React.lazy(() => import('./components/features/BotFleetPanel'))
const RiskCommandPanel = React.lazy(() => import('./components/features/RiskCommandPanel'))

import { TiltWrapper } from './components/TiltWrapper'
import { setAuthToken, clearAuthToken, authenticatedFetch } from './auth'
import NeonToasts from './components/NeonToasts'

const MatrixRain = React.memo(() => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$+-*/=%&|<>'.split('');
    const fontSize = 14;
    let columns = Math.floor(canvas.width / fontSize);
    let drops: number[] = [];
    for (let x = 0; x < columns; x++) drops[x] = 1;

    let resizeTimeout: ReturnType<typeof setTimeout>;
    const handleResize = () => {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(() => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        const newColumns = Math.floor(canvas.width / fontSize);
        if (newColumns > columns) {
          for (let x = columns; x < newColumns; x++) drops[x] = 1;
        } else if (newColumns < columns) {
          drops = drops.slice(0, newColumns);
        }
        columns = newColumns;
      }, 250);
    };
    window.addEventListener('resize', handleResize);

    let rafId: number;
    const draw = () => {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#0F0'; // Green text
      ctx.font = fontSize + 'px monospace';

      for (let i = 0; i < drops.length; i++) {
        const text = letters[Math.floor(Math.random() * letters.length)];
        ctx.fillText(text, i * fontSize, drops[i] * fontSize);
        if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) drops[i] = 0;
        drops[i]++;
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      clearTimeout(resizeTimeout);
    };
  }, []);

  return <canvas ref={canvasRef} style={{ position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', zIndex: 0, opacity: 0.1, pointerEvents: 'none' }} />;
});

export default function App() {
  const [password, setPassword] = useState('')
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [socketConnected, setSocketConnected] = useState(false)
  const [activeTab, setActiveTab] = useState('dashboard') // dashboard, analytics, risk, system, bots
  const [sentiment, setSentiment] = useState<'bull' | 'bear' | 'neutral'>('neutral')
  const [killSwitchActive, setKillSwitchActive] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const handleSetBull = useCallback(() => {
    setSentiment('bull');
    document.body.setAttribute('data-sentiment', 'bull');
  }, []);

  const handleSetNeutral = useCallback(() => {
    setSentiment('neutral');
    document.body.setAttribute('data-sentiment', 'neutral');
  }, []);

  const handleSetBear = useCallback(() => {
    setSentiment('bear');
    document.body.setAttribute('data-sentiment', 'bear');
  }, []);

  useEffect(() => {
    const handleConnect = () => setSocketConnected(true)
    const handleDisconnect = () => setSocketConnected(false)
    const handleRiskUpdate = (status: any) => {
      if (status && typeof status.killSwitch === 'boolean') {
        setKillSwitchActive(status.killSwitch);
      }
    };
    const handleAuthError = () => {
      clearAuthToken();
      socket.disconnect();
      setIsAuthenticated(false);
      setPaletteOpen(false);
      setAuthError('Session expired or unauthorized. Please sign in again.');
    };
    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('risk_updated', handleRiskUpdate)
    window.addEventListener('auth_error', handleAuthError)
    if(socket.connected) { setTimeout(() => setSocketConnected(true), 0) }
    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('risk_updated', handleRiskUpdate)
      window.removeEventListener('auth_error', handleAuthError)
    }
  }, [])

  useEffect(() => {
    if (!isAuthenticated) return;
    authenticatedFetch('/api/risk/status')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.data) {
          setKillSwitchActive(Boolean(d.data.killSwitch));
        }
      })
      .catch(() => {});

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthenticated]);

  const handleLogout = useCallback(async () => {
    try {
      await authenticatedFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network error
    }
    clearAuthToken();
    socket.disconnect();
    setPaletteOpen(false);
    setIsAuthenticated(false);
  }, []);

  const handleQuickKillSwitch = useCallback(async (active: boolean) => {
    try {
      const res = await authenticatedFetch('/api/risk/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          active,
          reason: active ? 'Header emergency halt' : 'Resumed from command bar',
          haltBots: active
        })
      });
      const data = await res.json();
      if (data?.ok && data.data) {
        setKillSwitchActive(Boolean(data.data.killSwitch));
      }
    } catch {
      // Handled via Risk & Audit panel toast when user inspects status
    }
  }, []);

  const commandItems = useMemo<CommandItem[]>(() => [
    { id: 'tab-dashboard', label: 'Go to Dashboard', group: 'Navigation', action: () => setActiveTab('dashboard') },
    { id: 'tab-analytics', label: 'Go to Analytics & 3D Visualizers', group: 'Navigation', action: () => setActiveTab('analytics') },
    { id: 'tab-risk', label: 'Go to Risk & Audit Command Center', group: 'Navigation', action: () => setActiveTab('risk') },
    { id: 'tab-system', label: 'Go to System Health & Logs', group: 'Navigation', action: () => setActiveTab('system') },
    { id: 'tab-bots', label: 'Go to Bot Fleet', group: 'Navigation', action: () => setActiveTab('bots') },
    {
      id: 'kill-toggle',
      label: killSwitchActive ? 'Resume Trading (Disengage Kill Switch)' : 'Engage Emergency Kill Switch',
      group: 'Safety',
      hint: killSwitchActive ? 'LIVE' : 'HALT',
      action: () => handleQuickKillSwitch(!killSwitchActive)
    },
    { id: 'export-csv', label: 'Export Orders Compliance CSV', group: 'Compliance', action: () => { downloadProtectedExport('csv').catch(() => {}); } },
    { id: 'export-json', label: 'Export Orders Compliance JSON', group: 'Compliance', action: () => { downloadProtectedExport('json').catch(() => {}); } },
    { id: 'sent-bull', label: 'Switch Theme: Bull Mode', group: 'Theme', action: handleSetBull },
    { id: 'sent-neutral', label: 'Switch Theme: Neutral Mode', group: 'Theme', action: handleSetNeutral },
    { id: 'sent-bear', label: 'Switch Theme: Bear Mode', group: 'Theme', action: handleSetBear },
    { id: 'logout', label: 'Sign Out', group: 'Session', action: handleLogout }
  ], [killSwitchActive, handleQuickKillSwitch, handleSetBull, handleSetNeutral, handleSetBear, handleLogout]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.token) {
        setAuthError(data?.error || 'Invalid Access Key');
        return;
      }
      setAuthToken(data.token);
      setPassword('');
      socket.auth = { token: data.token };
      socket.connect();
      setIsAuthenticated(true);
    } catch {
      setAuthError('Unable to reach authentication service');
    } finally {
      setIsLoggingIn(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'linear-gradient(135deg, #0f172a 0%, #000 100%)' }}>
        <TiltWrapper>
        <form onSubmit={handleLogin} className="card interactive-element" style={{ width: 350, display: 'flex', flexDirection: 'column', gap: 16, border: '1px solid #334155', boxShadow: '0 0 30px rgba(16, 185, 129, 0.1)' }}>
          <div style={{display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'center'}}>
            <div style={{width: '20px', height: '20px', background: '#10b981', borderRadius: '50%', boxShadow: '0 0 10px #10b981'}}></div>
            <h3 className="glitch" data-text="SYSTEM AUTHENTICATION" style={{ margin: 0, textTransform: "uppercase", letterSpacing: "2px", color: "#fff" }}>SYSTEM AUTHENTICATION</h3>
          </div>
          <p className="small-muted" style={{textAlign: 'center', fontFamily: 'monospace', fontSize: '11px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
            <a href="https://coraxcolab.com" target="_blank" rel="noopener noreferrer" style={{color: '#38bdf8', textDecoration: 'none'}}>Corax CoLAB</a>
            <span style={{color: '#475569'}}>|</span>
            <a href="https://github.com/PelleNybe" target="_blank" rel="noopener noreferrer" style={{color: '#10b981', textDecoration: 'none'}}>Pelle</a>
            <span style={{color: '#475569'}}>|</span>
            <a href="https://buymeacoffee.com/pellenybe" target="_blank" rel="noopener noreferrer" style={{color: '#fbbf24', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px'}}>
              <span>☕</span> <span>Sponsor</span>
            </a>
          </p>
          <label htmlFor="accessKeyInput" className="sr-only" style={{ position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', borderWidth: 0 }}>Enter Access Key</label>
          <input
            id="accessKeyInput"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label="Enter Access Key"
            placeholder="Enter Access Key"
            style={{ padding: '12px', borderRadius: '4px', border: '1px solid #334155', background: 'rgba(0,0,0,0.5)', color: '#10b981', fontFamily: 'monospace', outline: 'none', transition: 'border 0.3s' }}
            onFocus={(e) => e.target.style.border = '1px solid #10b981'}
            onBlur={(e) => e.target.style.border = '1px solid #334155'}
            disabled={isLoggingIn}
          />
          {authError && (
            <div role="alert" style={{ color: '#f87171', fontFamily: 'monospace', fontSize: '12px', textAlign: 'center' }}>
              {authError}
            </div>
          )}
          <button
            aria-label="Submit Authentication"
            type="submit"
            className="btn-primary"
            style={{fontFamily: 'monospace', letterSpacing: '2px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px'}}
            disabled={isLoggingIn}
            aria-busy={isLoggingIn}
            aria-live="polite"
            aria-atomic="true"
          >
            {isLoggingIn ? <><Loader size={16} className="lucide-spin" style={{ animation: 'spin 2s linear infinite' }} /> INITIALIZING...</> : "INITIALIZE LINK"}
          </button>
        </form>
        </TiltWrapper>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', minHeight: '100vh', background: '#020205' }}>
      <GlobalWeatherSystem sentiment={sentiment} />
      <MatrixRain />
      <NeonToasts />
      <div className="bg-sentiment" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 0, pointerEvents: 'none' }}></div>
      <div className="scanline-effect"></div>
      {/* Background grid effect */}
      <div style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        backgroundImage: 'linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px)',
        backgroundSize: '30px 30px',
        zIndex: 0,
        pointerEvents: 'none'
      }}></div>

      {/* Persistent Emergency Kill Switch Banner */}
      {killSwitchActive && (
        <div role="alert" className="mono" style={{ position: 'relative', zIndex: 20, background: 'rgba(153, 27, 27, 0.92)', color: '#fecaca', padding: '10px 20px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', borderBottom: '1px solid #ef4444', fontSize: '12px', flexWrap: 'wrap' }}>
          <AlertOctagon size={16} />
          <strong>EMERGENCY KILL SWITCH ENGAGED — ALL LIVE ORDERS &amp; APPROVALS ARE HALTED</strong>
          <button type="button" onClick={() => setActiveTab('risk')} className="btn-outline" style={{ padding: '3px 10px', fontSize: '11px', borderColor: '#fecaca', color: '#fff' }}>
            Open Risk Center
          </button>
        </div>
      )}

      {/* Top Command Bar */}
      <div style={{ position: 'relative', zIndex: 15, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '8px', padding: '10px 20px', flexWrap: 'wrap', background: 'rgba(2, 2, 5, 0.75)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginRight: 'auto' }}>
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: socketConnected ? '#10b981' : '#ef4444', boxShadow: `0 0 8px ${socketConnected ? '#10b981' : '#ef4444'}` }}></div>
          <span style={{ color: '#fff', fontSize: '11px', fontFamily: 'monospace' }}>{socketConnected ? 'WS LIVE' : 'WS DISCONNECTED'}</span>
        </div>
        <button type="button" aria-label="Open Command Palette" onClick={() => setPaletteOpen(true)} className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '11px' }}>
          <Command size={12} /> ⌘K
        </button>
        <button
          type="button"
          onClick={() => handleQuickKillSwitch(!killSwitchActive)}
          className={killSwitchActive ? 'btn-primary' : 'btn-danger'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '11px' }}
        >
          <AlertOctagon size={12} /> {killSwitchActive ? 'RESUME' : 'KILL SWITCH'}
        </button>
        <button aria-label="Set Bull Market Mode" aria-pressed={sentiment === 'bull'} onClick={handleSetBull} className="btn-outline" style={{ padding: '5px 10px', fontSize: '11px', color: '#10b981', borderColor: sentiment === 'bull' ? '#10b981' : '#333' }}>BULL</button>
        <button aria-label="Set Neutral Market Mode" aria-pressed={sentiment === 'neutral'} onClick={handleSetNeutral} className="btn-outline" style={{ padding: '5px 10px', fontSize: '11px', color: '#60a5fa', borderColor: sentiment === 'neutral' ? '#60a5fa' : '#333' }}>NEUTRAL</button>
        <button aria-label="Set Bear Market Mode" aria-pressed={sentiment === 'bear'} onClick={handleSetBear} className="btn-outline" style={{ padding: '5px 10px', fontSize: '11px', color: '#ef4444', borderColor: sentiment === 'bear' ? '#ef4444' : '#333' }}>BEAR</button>
        <button type="button" aria-label="Sign Out" onClick={handleLogout} className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '11px' }}>
          <LogOut size={12} /> LOGOUT
        </button>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commandItems} />

      {/* Cyberpunk Navigation Tabs */}
      <div role="tablist" style={{ display: 'flex', justifyContent: 'center', gap: '14px', padding: '16px 20px', position: 'relative', zIndex: 10, borderBottom: '1px solid rgba(16, 185, 129, 0.2)', marginBottom: '20px', background: 'rgba(2, 2, 5, 0.8)', backdropFilter: 'blur(10px)', flexWrap: 'wrap' }}>
        <button role="tab" aria-selected={activeTab === 'dashboard'} aria-label="Dashboard Tab"
          onClick={() => setActiveTab('dashboard')}
          className="btn-outline"
          style={{
            borderColor: activeTab === 'dashboard' ? 'var(--primary-border)' : 'rgba(255,255,255,0.2)',
            color: activeTab === 'dashboard' ? 'var(--primary-border)' : '#fff',
            boxShadow: activeTab === 'dashboard' ? '0 0 10px var(--primary-glow)' : 'none',
            fontSize: '14px', padding: '9px 18px', fontWeight: activeTab === 'dashboard' ? 'bold' : 'normal'
          }}
        >DASHBOARD</button>
        <button role="tab" aria-selected={activeTab === 'analytics'} aria-label="Analytics Tab"
          onClick={() => setActiveTab('analytics')}
          className="btn-outline"
          style={{
            borderColor: activeTab === 'analytics' ? 'var(--primary-border)' : 'rgba(255,255,255,0.2)',
            color: activeTab === 'analytics' ? 'var(--primary-border)' : '#fff',
            boxShadow: activeTab === 'analytics' ? '0 0 10px var(--primary-glow)' : 'none',
            fontSize: '14px', padding: '9px 18px', fontWeight: activeTab === 'analytics' ? 'bold' : 'normal'
          }}
        >ANALYTICS</button>
        <button role="tab" aria-selected={activeTab === 'risk'} aria-label="Risk and Audit Tab"
          onClick={() => setActiveTab('risk')}
          className="btn-outline"
          style={{
            borderColor: activeTab === 'risk' ? '#f59e0b' : 'rgba(255,255,255,0.2)',
            color: activeTab === 'risk' ? '#f59e0b' : '#fff',
            boxShadow: activeTab === 'risk' ? '0 0 10px rgba(245, 158, 11, 0.4)' : 'none',
            fontSize: '14px', padding: '9px 18px', fontWeight: activeTab === 'risk' ? 'bold' : 'normal'
          }}
        >RISK &amp; AUDIT</button>
        <button role="tab" aria-selected={activeTab === 'system'} aria-label="System Logs Tab"
          onClick={() => setActiveTab('system')}
          className="btn-outline"
          style={{
            borderColor: activeTab === 'system' ? 'var(--primary-border)' : 'rgba(255,255,255,0.2)',
            color: activeTab === 'system' ? 'var(--primary-border)' : '#fff',
            boxShadow: activeTab === 'system' ? '0 0 10px var(--primary-glow)' : 'none',
            fontSize: '14px', padding: '9px 18px', fontWeight: activeTab === 'system' ? 'bold' : 'normal'
          }}
        >SYSTEM LOGS</button>
        <button role="tab" aria-selected={activeTab === 'bots'} aria-label="Bot Fleet Tab"
          onClick={() => setActiveTab('bots')}
          className="btn-outline"
          style={{
            borderColor: activeTab === 'bots' ? 'var(--primary-border)' : 'rgba(255,255,255,0.2)',
            color: activeTab === 'bots' ? 'var(--primary-border)' : '#fff',
            boxShadow: activeTab === 'bots' ? '0 0 10px var(--primary-glow)' : 'none',
            fontSize: '14px', padding: '9px 18px', fontWeight: activeTab === 'bots' ? 'bold' : 'normal'
          }}
        >BOT FLEET</button>
      </div>

      <div className="main-grid" style={{ position: 'relative', zIndex: 1, padding: '20px', maxWidth: '1600px', margin: '0 auto' }}>
      <ErrorBoundary moduleName={activeTab} key={activeTab}>
      <React.Suspense fallback={<div style={{color: '#10b981', textAlign: 'center', padding: '20px'}}>Loading Holographic Components...</div>}>
        {activeTab === 'dashboard' && (
          <div className="dashboard-two-col">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <PortfolioPanel />
              <TickerPanel />
              <OrderPanel />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <OrbitalPortfolio />
              <HoloTopographicOrderBook />
              <NeuralNetLiquidity />
            </div>
          </div>
        )}

        {activeTab === 'analytics' && (
          <div className="dashboard-two-col">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <QuantumRiskMap />
              <RiskRadarPanel />
              <VolatilityMatrix />
              <FlashCrashMatrix />
              <MarketSentimentAnalyzer />
              <SentimentWordCloud />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <WhaleSonarSweep />
              <WhaleConstellations />
              <DarkPoolSonar />
              <GasHologram />
              <PredictiveGhosting />
              <NewsSingularity />
              <GalaxyView />
            </div>
          </div>
        )}

        {activeTab === 'risk' && (
          <RiskCommandPanel />
        )}

        {activeTab === 'system' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <SystemOverview />
            <div className="dashboard-two-col">
              <OrdersLogPanel />
              <AlgoGridArchitect />
            </div>
            <ArbitrageWormhole />
            <BacktestArenaPanel />
            <OracleCopilot />
          </div>
        )}

        {activeTab === 'bots' && (
          <BotFleetPanel />
        )}

      </React.Suspense>
      </ErrorBoundary>
      </div>

      {/* Cyberpunk Footer with subtle credits & sponsor link */}
      <footer style={{
        position: 'relative',
        zIndex: 10,
        padding: '24px 20px',
        borderTop: '1px solid rgba(16, 185, 129, 0.15)',
        background: 'rgba(2, 2, 5, 0.9)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '16px',
        flexWrap: 'wrap',
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#64748b'
      }}>
        <span>
          ⚡ Developed by{' '}
          <a
            href="https://github.com/PelleNybe"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#10b981', textDecoration: 'none', fontWeight: 'bold' }}
          >
            Pelle Nyberg
          </a>
        </span>
        <span style={{ color: '#334155' }}>|</span>
        <span>
          Produced by{' '}
          <a
            href="https://coraxcolab.com"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#38bdf8', textDecoration: 'none', fontWeight: 'bold' }}
          >
            Corax CoLAB
          </a>
        </span>
        <span style={{ color: '#334155' }}>|</span>
        <a
          href="https://buymeacoffee.com/pellenybe"
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            color: '#fbbf24',
            textDecoration: 'none',
            background: 'rgba(251, 191, 36, 0.08)',
            border: '1px solid rgba(251, 191, 36, 0.25)',
            padding: '4px 10px',
            borderRadius: '4px',
            transition: 'all 0.2s ease'
          }}
        >
          <span>☕</span>
          <span style={{ fontWeight: 'bold' }}>Sponsor on Buy Me a Coffee</span>
        </a>
      </footer>
    </div>
  )
}
