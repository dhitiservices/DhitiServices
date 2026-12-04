import { Component } from "react";
import { AlertTriangle, CloudOff, RotateCw } from "lucide-react";
import { isChunkError } from "../lib/lazy.js";

/**
 * Catches a render error in one page so the rest of the app (sidebar, tab bar, ⌘K) keeps working.
 * "Try again" remounts the page (and imports a failed page chunk again); "Reload" fetches the app again. `resetKey`
 * clears the error on navigation. A part of the page that failed to download (a dropped connection, or a tab left open
 * across a deploy) gets its own plain words and Reload first: the raw browser message is never shown for it.
 * quiet: render nothing on error and call onError (the search palette shows a toast instead).
 */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(isChunkError(error) ? "Part of Studio couldn't load:" : "Page crashed:", error, info?.componentStack);
    this.props.onError?.(error);
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.reset();
  }

  reset = () => {
    this.props.onReset?.();
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.quiet) return null;
    const chunk = isChunkError(error);
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const Icon = chunk ? CloudOff : AlertTriangle;
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-6 py-24 text-center" role="alert" data-testid="page-error" data-kind={chunk ? "chunk" : "crash"}>
        <div className={`mb-4 flex h-12 w-12 items-center justify-center rounded-full ${chunk ? "bg-warn-tint" : "bg-danger-tint"}`}>
          <Icon className={`h-6 w-6 ${chunk ? "text-warn" : "text-danger"}`} strokeWidth={2} />
        </div>
        <h2 className="text-title-2 font-semibold text-ink">
          {chunk ? (offline ? "You're offline" : "Studio was updated or the connection dropped") : "Something went wrong on this screen"}
        </h2>
        <p className="mt-2 text-body text-ink-mute">
          {chunk ? (offline ? "Connect to the internet, then reload. Your work is safe." : "Reload to continue. Your work is safe.") : "Your work is safe. Try again, or reload if it keeps happening."}
        </p>
        {!chunk && <p className="mt-2 max-w-full truncate text-caption text-ink-mute">{String(error?.message || error)}</p>}
        <div className="mt-6 flex gap-2">
          <button type="button" onClick={this.reset} className="h-11 rounded-control bg-fill px-4 text-callout font-semibold text-ink hover:bg-fill-strong">
            Try again
          </button>
          <button type="button" onClick={() => window.location.reload()} className="btn-primary relative inline-flex h-11 items-center gap-2 rounded-control px-4 text-callout font-semibold">
            <RotateCw className="h-4 w-4" /> Reload
          </button>
        </div>
      </div>
    );
  }
}
