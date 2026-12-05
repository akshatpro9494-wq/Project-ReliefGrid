import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  path?: string | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    try {
      const parsed = JSON.parse(error.message) as { error?: string; path?: string | null };
      if (parsed && typeof parsed.error === 'string') {
        return {
          hasError: true,
          message: parsed.error,
          path: parsed.path ?? null,
        };
      }
    } catch {
      // Plain error message
    }
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) console.error('ReliefGrid interface error', error.name, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-[var(--field-bg)] text-[var(--field-ink)] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[var(--field-surface)] border border-[var(--field-danger)] rounded-md p-6 space-y-4">
          <div className="flex items-center gap-3 text-[var(--field-danger)]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="font-display text-lg font-semibold text-[var(--field-ink)]">
              Unable to render this view
            </h1>
          </div>
          <p className="text-sm text-[var(--field-muted)] leading-relaxed">Something interrupted this workspace. Try opening it again.</p>
          <div className="pt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '', path: null });
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#F4B942] text-[#101C28] text-sm font-semibold hover:brightness-105 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-md border border-[var(--field-border)] text-sm text-[var(--field-ink)] hover:bg-[var(--field-active)] cursor-pointer"
            >
              Reload app
            </button>
          </div>
        </div>
      </div>
    );
  }
}
