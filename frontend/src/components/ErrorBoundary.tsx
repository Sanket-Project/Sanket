import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error("[ErrorBoundary]", error, info.componentStack);
    if (import.meta.env.PROD && import.meta.env.VITE_SENTRY_DSN) {
      void import("@sentry/react").then((sentry) => {
        if (!sentry.getClient()) sentry.init({
          dsn: import.meta.env.VITE_SENTRY_DSN,
          defaultIntegrations: false,
          dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false },
          beforeSend: ({ type, event_id, timestamp }) => ({
            type, event_id, timestamp, level: "error", message: "React render failed",
          }),
        });
        sentry.captureMessage("React render failed", "error");
      }).catch(() => undefined);
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            minHeight: 300,
            gap: 16,
            padding: 32,
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: "rgba(239,68,68,0.1)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
            }}
          >
            ⚠️
          </div>
          <div>
            <p style={{ fontWeight: 700, fontSize: 15, color: "var(--text)", marginBottom: 6 }}>
              Something went wrong
            </p>
            <p style={{ fontSize: 13, color: "var(--text-muted)", maxWidth: 380 }}>
              {(import.meta.env.DEV ? this.state.error?.message : null) ?? "An unexpected error occurred in this section."}
            </p>
          </div>
          <button
            onClick={() => this.setState({ hasError: false, error: null })}
            style={{
              padding: "8px 20px",
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "var(--surface)",
              color: "var(--text)",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
