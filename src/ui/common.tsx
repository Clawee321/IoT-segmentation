import { HOUSEHOLD, INTERNET, KINDS, REQUIREMENTS, ZONES, statusLabel } from "../engine/index.ts";
import type { DeviceResult, Flow, KindId, Plan, ZoneId } from "../engine/index.ts";
import { IconArrowRight, IconBan, IconCheck, KindIcon } from "./icons.tsx";

/** Strefa: kolor i nazwa tekstem. */
export function Zone({ id }: { id: ZoneId }) {
  return <span className={`zone-badge zone-${id}`}>{ZONES[id].label}</span>;
}

/** Ikona typu urządzenia na tle w kolorze strefy. */
export function DeviceTile({ kind, zone, size = "md" }: { kind: KindId; zone: ZoneId; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`tile tile-${size} zone-${zone}`} aria-hidden="true">
      <KindIcon kind={kind} size={size === "lg" ? 20 : size === "sm" ? 13 : 16} />
    </span>
  );
}

const STATUS_ICON = { allowed: IconCheck, exception: IconArrowRight, blocked: IconBan };

/** Wynik połączenia: ikona, kolor i nazwa tekstem. */
export function Status({ flow }: { flow: Flow }) {
  const Icon = STATUS_ICON[flow.status];
  return (
    <span className={`pill status-${flow.status}`}>
      <Icon size={12} />
      {statusLabel(flow)}
    </span>
  );
}

type Option<T> = readonly [T, string];

/** Grupa przycisków z jednym wybranym (radio). */
export function Choice<T>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <span className="choice" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={text} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </span>
  );
}

export const endpointName = (p: Plan, id: string) =>
  id === HOUSEHOLD ? "domownicy" : id === INTERNET ? "internet" : (p.byId.get(id)?.name ?? id);

/** Krótko, dlaczego urządzenie jest w swojej strefie – druga linijka wiersza w planie. */
export function shortWhy(p: Plan, d: DeviceResult): { text: string; warn: boolean } {
  const names = (ids: string[]) => ids.map((id) => p.byId.get(id)!.name).join(", ");
  const missing = () =>
    REQUIREMENTS.filter((r) => d.assessment.failed.includes(r.id))
      .map((r) => (d.baseline[r.id] === null ? `${r.short} (?)` : r.short))
      .join(", ");
  if (d.rule === 3)
    return d.assessment.failed.length
      ? { text: `${d.ownCritical ? "krytyczne · " : ""}brak: ${missing()}`, warn: true }
      : { text: `przez: ${names(d.assessment.untrustedVia)}`, warn: true };
  if (d.rule === 4) return { text: d.ownCritical ? d.assessment.impact! : `steruje: ${names(d.assessment.criticalVia)}`, warn: false };
  if (d.role === "radio" && d.assessment.failed.length) return { text: `brak: ${missing()}`, warn: true };
  return { text: KINDS[d.kind].label, warn: false };
}
