import { useApp } from "../state";
import type { FlowStatus } from "../types";
import { ZoneBadge } from "./ui";

const DASH: Record<string, string> = { dashed: "6 4", dotted: "2 3" };

export function LineSample({ color, style, width }: { color: string; style: string; width: number }) {
  return (
    <svg width="36" height="10" aria-hidden className="line-sample">
      <line x1="1" y1="5" x2="35" y2="5" stroke={color} strokeWidth={width + (style === "bold" ? 1 : 0)}
        strokeDasharray={DASH[style]} />
    </svg>
  );
}

const ORDER: FlowStatus[] = ["dozwolony", "warunkowy", "wyjątek", "odrzucony", "radio"];

export function Legend({ flat = false }: { flat?: boolean }) {
  const { view } = useApp();
  const p = view.palette;
  return (
    <div className="legend">
      {!flat && (
        <div className="legend-row">
          <span className="legend-title">Strefy</span>
          {view.zone_order.map((z) => <ZoneBadge key={z} code={z} />)}
        </div>
      )}
      {!flat && (
        <div className="legend-row">
          <span className="legend-title">Przepływy</span>
          {ORDER.map((s) => (
            <span key={s} className="legend-item"><LineSample {...p.flows[s]} />{p.flows[s].label}</span>
          ))}
        </div>
      )}
      <div className="legend-row">
        <span className="legend-title">Ataki</span>
        <span className="legend-item"><LineSample color={p.attack} style="dashed" width={1.6} />ścieżka ataku (słabe → cenny cel / Rdzeń)</span>
        <span className="legend-item"><span className="swatch weak" />jasnoczerwone tło – słabe urządzenie, prawdopodobny punkt wejścia</span>
      </div>
      <div className="legend-row">
        <span className="legend-title">Oznaczenia</span>
        <span className="legend-item"><b>⚠ słabe</b> Z &lt; {view.thresholds.s1_gate}</span>
        <span className="legend-item"><b>⛔ blokada</b> niespełnione wymaganie obowiązkowe EN 303 645</span>
        <span className="legend-item"><b>★ cenny cel</b> K ≥ {view.thresholds.target_threshold}</span>
        <span className="legend-item">cylinder – NAS</span>
      </div>
    </div>
  );
}
