import { HOUSEHOLD, INTERNET, KINDS, REQUIREMENTS, ZONES } from "../engine/index.ts";
import type { DeviceResult, Plan, ZoneId } from "../engine/index.ts";

export function Zone({ id }: { id: ZoneId }) {
  return <span className={`zone-${id}`}>{ZONES[id].label}</span>;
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
