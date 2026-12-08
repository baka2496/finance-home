import { Component, type ReactNode } from "react";
import { LiquidGlass } from "simple-liquid-glass";

/** The library throws when a 2D canvas is unavailable (seen in tests; also possible in locked-down browsers). */
const canvasAvailable = () => {
  try {
    return Boolean(document.createElement("canvas").getContext("2d"));
  } catch {
    return false;
  }
};

/** Any error inside the glass falls back to the frosted button instead of taking the whole app down. */
class GlassBoundary extends Component<{ fallback: ReactNode; onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * Liquid-glass shell for the phone "+" button (trial). Loaded lazily so the ~56 KB library
 * does not slow the first screen. Refracts the page content in #app-main; on iPhone the
 * library uses WebGL, and falls back to a frosted blur when it cannot.
 */
export default function GlassQuickAction({ children, fallback, onRenderer }: { children: ReactNode; fallback: ReactNode; onRenderer: (value: string) => void }) {
  if (!canvasAvailable()) {
    return fallback;
  }
  return (
    <GlassBoundary fallback={fallback} onFail={() => onRenderer("error:fallback")}>
      <LiquidGlass
        backdropSelector="#app-main"
        material="clear"
        radius={28}
        onDiagnosticsChange={(diagnostics) => onRenderer(`${diagnostics.strategy}:${diagnostics.reason}`)}
        className="size-14 rounded-full shadow-lift"
      >
        {children}
      </LiquidGlass>
    </GlassBoundary>
  );
}
