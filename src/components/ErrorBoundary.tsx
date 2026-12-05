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
    console.error('ReliefGrid boundary caught error:', error.message, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-[#101C28] text-[#F2F5F7] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#1B2C3B] border border-[#E56860]/40 rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-3 text-[#E56860]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="font-display text-lg font-semibold text-[#F2F5F7]">
              Unable to render this view
            </h1>
          </div>
          <p className="text-sm text-[#B6C3CE] leading-relaxed">{this.state.message}</p>
          {this.state.path && (
            <p className="text-xs font-mono text-[#B6C3CE]/80">Resource path: {this.state.path}</p>
          )}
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
              className="px-4 py-2 rounded-md border border-[#F2F5F7]/20 text-sm text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
            >
              Reload app
            </button>
          </div>
        </div>
      </div>
    );
  }
}
