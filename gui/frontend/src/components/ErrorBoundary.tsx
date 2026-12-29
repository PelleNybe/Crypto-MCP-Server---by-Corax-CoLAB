import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  moduleName?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export default class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ErrorBoundary:${this.props.moduleName || 'module'}]`, error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="card glass-panel"
          style={{
            border: '1px solid #ef4444',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            padding: '28px',
            textAlign: 'center'
          }}
        >
          <AlertTriangle size={28} color="#ef4444" />
          <div style={{ color: '#f8fafc', fontWeight: 'bold', letterSpacing: '1px' }}>
            MODULE FAULT ISOLATED: {(this.props.moduleName || 'COMPONENT').toUpperCase()}
          </div>
          <div className="mono" style={{ color: '#94a3b8', fontSize: '12px', maxWidth: '520px' }}>
            {this.state.errorMessage}
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="btn-outline"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', borderColor: '#ef4444', color: '#fca5a5' }}
          >
            <RotateCcw size={14} /> Retry Module
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
