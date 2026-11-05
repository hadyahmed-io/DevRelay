import React from 'react';
import { AlertTriangle, RotateCcw, Home, Copy, Check, Terminal } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scope?: 'root' | 'route';
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: null,
      copied: false,
    };
  }

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[DevRelay Diagnostic] Uncaught React render error:', {
      scope: this.props.scope || 'route',
      message: error.message,
      name: error.name,
      stack: error.stack,
      componentStack: errorInfo.componentStack,
    });
    this.setState({
      componentStack: errorInfo.componentStack || null,
    });
  }

  public componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({
        hasError: false,
        error: null,
        componentStack: null,
        copied: false,
      });
    }
  }

  private handleReset = (): void => {
    this.setState({
      hasError: false,
      error: null,
      componentStack: null,
      copied: false,
    });
  };

  private handleReturnHome = (): void => {
    this.handleReset();
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/dashboard');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  private handleCopyDiagnostics = async (): Promise<void> => {
    const payload = [
      `DevRelay Desktop v2.0 — UI Render Exception`,
      `Scope: ${this.props.scope || 'route'}`,
      `Route: ${typeof window !== 'undefined' ? window.location.pathname : 'unknown'}`,
      `Error: ${this.state.error?.name}: ${this.state.error?.message}`,
      `Stack:\n${this.state.error?.stack || 'N/A'}`,
      `Component Stack:\n${this.state.componentStack || 'N/A'}`,
    ].join('\n\n');

    try {
      await navigator.clipboard.writeText(payload);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  public render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isRoot = this.props.scope === 'root';

    return (
      <div
        role="alert"
        className={
          isRoot
            ? 'min-h-screen bg-[#0B0D12] text-slate-100 flex items-center justify-center p-6'
            : 'rounded-xl bg-[#11151E] border border-rose-500/30 p-6 my-4 text-slate-100 shadow-xl'
        }
      >
        <div className="max-w-2xl w-full space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Component Render Exception Caught
                  </h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    {this.props.scope === 'root' ? 'ROOT BOUNDARY' : 'VIEW BOUNDARY'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  DevRelay isolated a runtime rendering error so the desktop workspace remains operational.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-[#0B0D12] border border-slate-800/90 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                {this.state.error?.name || 'Error'}: {this.state.error?.message || 'Unexpected render error'}
              </span>
              <button
                type="button"
                onClick={this.handleCopyDiagnostics}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-800 text-[11px] text-slate-300 border border-slate-700"
              >
                {this.state.copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" /> Copy Diagnostics
                  </>
                )}
              </button>
            </div>
            {(this.state.error?.stack || this.state.componentStack) && (
              <pre className="text-[11px] font-mono text-slate-400 overflow-x-auto max-h-44 whitespace-pre-wrap leading-relaxed pt-1 border-t border-slate-800/80">
                {this.state.error?.stack || this.state.componentStack}
              </pre>
            )}
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry View Render
            </button>
            <button
              type="button"
              onClick={this.handleReturnHome}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-800 text-slate-200 border border-slate-700 text-xs font-medium transition-colors"
            >
              <Home className="w-3.5 h-3.5" />
              Return to Overview
            </button>
          </div>
        </div>
      </div>
    );
  }
}
