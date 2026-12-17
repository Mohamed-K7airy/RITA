import { Component, type ReactNode } from "react";
import { BoundaryFallback } from "@/design-system/components/BoundaryFallback";
import { trackEvent } from "@/telemetry/telemetryClient";

const CHUNK_RELOAD_GUARD_KEY = "rita.chunk_reload_at";
const RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadError(error: Error): boolean {
  const msg = error.message || "";
  return (
    error.name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg)
  );
}

function canSafelyReloadForChunk(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
    if (!raw) return true;
    const elapsed = Date.now() - Number(raw);
    return !Number.isFinite(elapsed) || elapsed > RELOAD_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function recordChunkReloadTimestamp(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
  isChunkError: boolean;
  reloadBlocked: boolean;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
    isChunkError: false,
    reloadBlocked: false,
  };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || null,
      isChunkError: isChunkLoadError(error),
      reloadBlocked: false,
    };
  }

  componentDidCatch(error: Error): void {
    trackEvent({
      name: "boundary_error",
      properties: {
        category: isChunkLoadError(error) ? "chunk_error" : "render_error",
      },
    });
  }

  handleReset = () => {
    if (this.state.isChunkError) {
      if (canSafelyReloadForChunk()) {
        recordChunkReloadTimestamp();
        window.location.reload();
        return;
      }
      this.setState({ reloadBlocked: true });
      return;
    }

    this.setState({
      hasError: false,
      errorMessage: null,
      isChunkError: false,
      reloadBlocked: false,
    });
  };

  render() {
    if (this.state.hasError) {
      return (
        <BoundaryFallback
          errorMessage={this.state.errorMessage}
          isChunkError={this.state.isChunkError}
          reloadBlocked={this.state.reloadBlocked}
          onRetry={this.handleReset}
        />
      );
    }
    return this.props.children;
  }
}
