import type { ReactNode } from "react";
import { useApp } from "../state";
import type { FlowStatus } from "../types";
import { zoneText } from "../lib/format";

/** Kod i nazwa strefy zawsze tekstem; kolor tylko jako dodatkowy znacznik. */
export function ZoneBadge({ code, short = false }: { code: string; short?: boolean }) {
  const { view } = useApp();
  const pal = view.palette.zones[code] ?? view.palette.fallback;
  const label = view.zone_info[code]?.label ?? code;
  return (
    <span className="zone-badge" style={{ borderColor: pal.color, background: pal.tint }}>
      <span className="zone-dot" style={{ background: pal.color }} aria-hidden />
      {short ? code : zoneText(code, label)}
    </span>
  );
}

export function StatusChip({ status, rule }: { status: FlowStatus; rule?: string }) {
  const { view } = useApp();
  const st = view.palette.flows[status];
  return (
    <span className={`status-chip status-${st?.style ?? "solid"}`} style={{ color: st?.color, borderColor: st?.color }}>
      {rule ? `${rule} · ` : ""}{status}
    </span>
  );
}

export function DeviceLink({ id }: { id: string }) {
  const { view, openDevice } = useApp();
  const d = view.devices.find((x) => x.id === id);
  return (
    <button type="button" className="link" onClick={() => openDevice(id)} title="Pokaż uzasadnienie">
      {d?.label ?? id}
    </button>
  );
}

export function Marks({ weak, blocked, valuable, core }: { weak: boolean; blocked: boolean; valuable: boolean; core?: boolean }) {
  if (core) return null;
  return (
    <span className="marks">
      {blocked ? <span className="mark mark-blocked" title="blokada – niespełnione wymaganie obowiązkowe EN 303 645">⛔ blokada</span>
        : weak ? <span className="mark mark-weak" title="słabe urządzenie – Z poniżej progu">⚠ słabe</span> : null}
      {valuable && <span className="mark mark-valuable" title="cenny cel – K ≥ próg">★ cenny cel</span>}
    </span>
  );
}

export function Metric({ label, value, flat, hint, good = "down" }: {
  label: string; value: number | string; flat?: number; hint?: string; good?: "down" | "none";
}) {
  const delta = typeof value === "number" && flat !== undefined ? value - flat : null;
  return (
    <div className="metric" title={hint}>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {delta !== null && (
        <div className={`metric-delta ${good === "down" && delta < 0 ? "good" : delta > 0 ? "bad" : ""}`}>
          {delta === 0 ? "bez zmian" : `${delta > 0 ? "+" : "−"}${Math.abs(delta)}`} względem płaskiej sieci ({flat})
        </div>
      )}
      {hint && delta === null && <div className="metric-hint">{hint}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = "" }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  align?: "left" | "right" | "center";
  width?: string;
  title?: string;
}

export function Table<T>({ rows, columns, rowKey, empty = "Brak pozycji.", onRowClick, maxHeight }: {
  rows: T[]; columns: Column<T>[]; rowKey: (row: T, i: number) => string; empty?: string;
  onRowClick?: (row: T) => void; maxHeight?: number;
}) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  return (
    <div className="table-wrap" style={maxHeight ? { maxHeight } : undefined}>
      <table className={onRowClick ? "clickable" : ""}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} style={{ textAlign: c.align, width: c.width }} title={c.title}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {columns.map((c) => <td key={c.header} style={{ textAlign: c.align }}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string; title?: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value}
          className={o.value === value ? "on" : ""} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, title }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; title?: string;
}) {
  return (
    <label className="toggle" title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden />
      {label}
    </label>
  );
}

export function Callout({ kind, children }: { kind: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  return <div className={`callout callout-${kind}`}>{children}</div>;
}

export function ErrorList({ title, errors }: { title: string; errors: string[] }) {
  return (
    <Callout kind="error">
      <strong>{title}</strong>
      <ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
    </Callout>
  );
}
