/* Komponenty pojęć frameworku: strefa, proweniencja, polityka ruchu strefy, status przepływu, kategorie danych.
 * Etykiety stref pochodzą z rubryki (GET /api/rubric). */
import { Ban, Check, CircleAlert, Minus, X } from 'lucide-react';
import type { FlowStatus, Provenance, ZonePolicy } from '../api/types';
import { useStore } from '../state/store';
import { Badge, cx } from './ui';

export const KNOWN_ZONES = ['C', 'S1', 'S2', 'S3', 'X'];
export const zoneClass = (z: string | null | undefined): string => `zone-${z && KNOWN_ZONES.includes(z) ? z : 'N'}`;

export function useZoneLabel(): (z: string | null | undefined) => string {
  const zones = useStore(s => s.rubric?.zones);
  return z => (z == null ? 'liczenie…' : zones?.[z]?.label ?? (z === 'X' ? 'brak huba' : z));
}

/** Kolorowy znacznik strefy; kolor = tożsamość strefy, kod zawsze podany tekstem. */
export function ZoneBadge({ zone, size = 'md' }: { zone: string | null | undefined; size?: 'sm' | 'md' }) {
  const zl = useZoneLabel();
  return (
    <span className={cx(zoneClass(zone),
      'inline-flex items-center gap-1.5 rounded-md border border-line bg-surface font-medium whitespace-nowrap',
      size === 'sm' ? 'px-1.5 py-px text-[12px]' : 'px-2 py-0.5 text-[13px]')}>
      <span aria-hidden className="size-2.5 rounded-[3px] bg-(--z)" />
      {zl(zone)}
    </span>
  );
}

export const PROVENANCE: Record<Provenance, { label: string; hint: string }> = {
  declared: { label: 'deklarowane', hint: 'Deklaracja producenta (dokumentacja, polityka) – niesprawdzona pomiarem.' },
  tested: { label: 'sprawdzone', hint: 'Sprawdzone pomiarem egzemplarza (grupy testów ETSI TS 103 701).' },
  assumed: { label: 'założone', hint: 'Hipoteza o klasie urządzeń – do sprawdzenia.' },
  unknown: { label: 'nieznane', hint: 'Brak danych – silnik przyjmuje najgorszą wartość skali.' },
};

export function ProvenanceBadge({ p }: { p: Provenance }) {
  const tone = p === 'tested' ? 'good' : p === 'unknown' ? 'bad' : p === 'assumed' ? 'warn' : 'neutral';
  return <Badge tone={tone} title={PROVENANCE[p]?.hint}>{PROVENANCE[p]?.label ?? p}</Badge>;
}

export const POLICY_ITEMS: [keyof ZonePolicy, string][] = [
  ['cloud', 'chmura producenta'],
  ['upd', 'serwery aktualizacji'],
  ['cli', 'ruch z Rdzenia (sterowanie)'],
];

/** Co strefa przepuszcza: chmura, aktualizacje, ruch z Rdzenia. */
export function PolicyList({ allows, compact }: { allows: ZonePolicy; compact?: boolean }) {
  return (
    <ul className={cx('flex flex-wrap gap-x-3 gap-y-1', compact ? 'text-[12px]' : 'text-[13px]')}>
      {POLICY_ITEMS.map(([k, t]) => (
        <li key={k} className={cx('inline-flex items-center gap-1', allows[k] ? 'text-ink' : 'text-muted line-through decoration-muted/50')}>
          {allows[k] ? <Check size={14} className="text-good" aria-label="dozwolone" /> : <X size={14} aria-label="zablokowane" />}
          {t}
        </li>
      ))}
    </ul>
  );
}

export const FLOW_STATUS: Record<FlowStatus, { short: string; label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }> = {
  'dozwolony': { short: 'dozwolony', label: 'dozwolony przez politykę strefy', tone: 'good' },
  'warunkowy': { short: 'warunkowy', label: 'dozwolony z ostrzeżeniem – dane wrażliwe opuszczają dom słabo szyfrowanym kanałem', tone: 'warn' },
  'wyjątek': { short: 'wyjątek', label: 'wymaga wyjątku w zaporze', tone: 'warn' },
  'odrzucony': { short: 'odrzucony', label: 'odrzucony – otworzyłby słabym urządzeniom drogę do Rdzenia (utrata funkcji)', tone: 'bad' },
  'radio': { short: 'radio', label: 'radio – poza siecią IP (łączy się tylko z hubem)', tone: 'neutral' },
};

/** Status przepływu; domyślnie krótka etykieta (pełny opis w podpowiedzi), `full` – pełny opis. */
export function FlowStatusBadge({ status, full }: { status: FlowStatus; full?: boolean }) {
  const s = FLOW_STATUS[status];
  if (!s) return <Badge>{status}</Badge>;
  const Icon = status === 'dozwolony' ? Check : status === 'wyjątek' || status === 'warunkowy' ? CircleAlert
    : status === 'odrzucony' ? Ban : Minus;
  return <Badge tone={s.tone} title={s.label}><Icon size={12} />{full ? s.label : s.short}</Badge>;
}

/** Kod reguły przydziału (R0–R7) albo przepływu (F1–F7); opis reguły z rubryki w podpowiedzi. */
export function RuleBadge({ rule }: { rule: string }) {
  const rubric = useStore(s => s.rubric);
  return (
    <span title={rubric?.rules[rule] ?? rubric?.flow_rules[rule] ?? rule}
      className="inline-flex shrink-0 items-center rounded border border-line bg-surface-2 px-1 font-mono text-[11.5px] text-muted">
      {rule}
    </span>
  );
}

/** Kategorie danych niesione przez przepływ; dane wrażliwe wyróżnione. Etykiety z rubryki. */
export function DataTags({ keys }: { keys: string[] }) {
  const cats = useStore(s => s.rubric?.data_categories);
  if (!keys.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {keys.map(k => {
        const c = cats?.[k];
        return (
          <Badge key={k} tone={c?.sensitive ? 'accent' : 'neutral'} title={c?.sensitive ? 'dane wrażliwe' : undefined}>
            {c?.label ?? k}
          </Badge>
        );
      })}
    </span>
  );
}
