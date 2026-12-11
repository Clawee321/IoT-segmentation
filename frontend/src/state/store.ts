/* Stan interfejsu: konfiguracja domu (scenariusz) i ostatni wynik z API.
 *
 * Frontend przechowuje i edytuje tylko konfigurację – scenariusz w formacie pliku YAML. Po każdej zmianie
 * wysyła go w całości do POST /api/analyze; wyniki (liczby, strefy, uzasadnienia) pochodzą wyłącznie z API.
 */
import { useSyncExternalStore } from 'react';
import { api, errorMessages, type ExportFormat, type RunOptions } from '../api/client';
import type {
  AnalysisResult, Archetype, Kpis, Parameter, Rubric, ScenarioConfig, ScenarioInfo, SummaryResult, SweepResult,
} from '../api/types';
import { num, slug } from '../lib/format';
import { parseValues } from '../lib/values';

export interface Snapshot {
  label: string;
  kpis: Kpis;
  per: Record<string, { zone: string; r: number }>;
}

interface HistoryEntry {
  baseId: string;
  scn: ScenarioConfig;
  dirty: boolean;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

export interface State {
  boot: 'loading' | 'ready' | 'error';
  bootError: string[];
  rubric: Rubric | null;
  archetypes: Record<string, Archetype>;
  scenarios: ScenarioInfo[];

  baseId: string;
  scn: ScenarioConfig;
  dirty: boolean;
  compat: boolean;
  /** Numer wersji konfiguracji – rośnie przy każdej zmianie (unieważnia wyniki eksperymentów). */
  rev: number;
  history: HistoryEntry[];
  snap: Snapshot | null;

  res: AnalysisResult | null;
  resRev: number;
  deep: boolean;
  busy: null | 'calc' | 'deep';
  errors: string[] | null;

  params: Parameter[] | null;
  paramsFor: string | null;
  sweepParam: string;
  sweepValues: string;
  sweepRefine: boolean;
  sweep: { res: SweepResult | null; rev: number; busy: boolean; err: string[] | null };
  summary: { res: SummaryResult | null; rev: number; busy: boolean; err: string[] | null };

  toasts: Toast[];
}

const STORAGE_KEY = 'iot-seg-ui-v2';
const HISTORY_LIMIT = 50;

const initial: State = {
  boot: 'loading', bootError: [], rubric: null, archetypes: {}, scenarios: [],
  baseId: 'dom_rodzinny', scn: { rooms: {}, devices: [] }, dirty: false, compat: false, rev: 0, history: [], snap: null,
  res: null, resRev: -1, deep: false, busy: null, errors: null,
  params: null, paramsFor: null, sweepParam: '', sweepValues: '', sweepRefine: true,
  sweep: { res: null, rev: -1, busy: false, err: null },
  summary: { res: null, rev: -1, busy: false, err: null },
  toasts: [],
};

// ---------------------------------------------------------------------------
// Magazyn stanu
// ---------------------------------------------------------------------------

let state: State = initial;
const listeners = new Set<() => void>();

export const getState = (): State => state;

function set(patch: Partial<State> | ((s: State) => Partial<State>)): void {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach(l => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Odczyt fragmentu stanu w komponencie. Selektor musi zwracać istniejący obiekt albo wartość prostą. */
export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

// ---------------------------------------------------------------------------
// Trwałość (localStorage)
// ---------------------------------------------------------------------------

function persist(): void {
  try {
    const { baseId, scn, compat, dirty, snap, sweepParam } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ baseId, scn, compat, dirty, snap, sweepParam }));
  } catch {
    /* brak localStorage – stan tylko w pamięci */
  }
}

function restore(): Partial<State> | null {
  try {
    const o = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (o && o.scn && typeof o.scn.rooms === 'object' && Array.isArray(o.scn.devices)) return o;
  } catch {
    /* uszkodzony zapis – start od scenariusza wbudowanego */
  }
  return null;
}

// ---------------------------------------------------------------------------
// Powiadomienia
// ---------------------------------------------------------------------------

let toastSeq = 0;
export function toast(text: string, tone: Toast['tone'] = 'info'): void {
  const id = ++toastSeq;
  set(s => ({ toasts: [...s.toasts, { id, text, tone }] }));
  setTimeout(() => dismissToast(id), tone === 'error' ? 7000 : 4500);
}
export const dismissToast = (id: number): void => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }));

// ---------------------------------------------------------------------------
// Analiza (zawsze przez API)
// ---------------------------------------------------------------------------

const runOptions = (): RunOptions => ({ scenario: state.scn, prototype_compat: state.compat });

let timer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController | null = null;

/** Przeliczenie wyniku po zmianie konfiguracji (z opóźnieniem, żeby nie wysyłać żądania przy każdym kliknięciu). */
export function scheduleAnalysis(deep = false): void {
  clearTimeout(timer);
  set({ busy: deep ? 'deep' : 'calc' });
  timer = setTimeout(() => void runAnalysis(deep), deep ? 0 : 200);
}

async function runAnalysis(deep: boolean): Promise<void> {
  controller?.abort();
  const ctl = new AbortController();
  controller = ctl;
  const rev = state.rev;
  try {
    const res = await api.analyze(runOptions(), deep, ctl.signal);
    if (ctl.signal.aborted) return;
    set({ res, resRev: rev, deep, errors: null, busy: null });
  } catch (e) {
    if (ctl.signal.aborted) return;
    set({ errors: errorMessages(e), busy: null });
  }
}

// ---------------------------------------------------------------------------
// Zmiany konfiguracji
// ---------------------------------------------------------------------------

const snapshotOfConfig = (): HistoryEntry => ({ baseId: state.baseId, scn: state.scn, dirty: state.dirty });

function commit(patch: Partial<State>, pushHistory = true): void {
  set(s => ({
    ...patch,
    history: pushHistory ? [...s.history, snapshotOfConfig()].slice(-HISTORY_LIMIT) : s.history,
    rev: s.rev + 1,
  }));
  persist();
  scheduleAnalysis();
}

/** Zmiana scenariusza: `fn` dostaje kopię roboczą, którą może dowolnie modyfikować. */
export function editScenario(fn: (draft: ScenarioConfig) => void): void {
  const draft = structuredClone(state.scn);
  fn(draft);
  commit({ scn: draft, dirty: true });
}

export function setSetting(key: 'lambda' | 'iot_networks', value: number): void {
  editScenario(s => {
    s.settings = { ...(s.settings || {}), [key]: value };
  });
}

export function setCompat(compat: boolean): void {
  commit({ compat }, false);
}

export function undo(): void {
  const h = state.history.at(-1);
  if (!h) return;
  set(s => ({ history: s.history.slice(0, -1) }));
  commit({ baseId: h.baseId, scn: h.scn, dirty: h.dirty }, false);
}

export async function loadBuiltin(id: string): Promise<void> {
  try {
    const { warnings: _w, ...scn } = await api.scenario(id);
    commit({ baseId: id, scn, dirty: false });
    void ensureParams();
  } catch (e) {
    toast(errorMessages(e).join(' · '), 'error');
  }
}

export async function importScenarioFile(file: File): Promise<void> {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(await file.text());
  } catch {
    return toast('Plik nie jest poprawnym JSON-em. Wczytaj plik zapisany przyciskiem „Eksportuj scenariusz”.', 'error');
  }
  if (!obj || typeof obj !== 'object') return toast('Oczekiwano obiektu scenariusza.', 'error');
  if ('extends' in obj) {
    return toast('Plik jest wariantem („extends”). Wczytaj pełny scenariusz (rooms + devices) albo użyj CLI.', 'error');
  }
  if (!obj.rooms || typeof obj.rooms !== 'object' || !Array.isArray(obj.devices)) {
    return toast('Scenariusz musi mieć pola rooms i devices.', 'error');
  }
  const scn: ScenarioConfig = {
    name: typeof obj.name === 'string' ? obj.name : file.name.replace(/\.json$/i, ''),
    settings: (obj.settings as ScenarioConfig['settings']) || {},
    rooms: obj.rooms as Record<string, string>,
    devices: obj.devices as ScenarioConfig['devices'],
  };
  try {
    await api.validate({ scenario: scn, prototype_compat: state.compat });
  } catch (e) {
    return toast('Silnik odrzucił scenariusz: ' + errorMessages(e).join(' · '), 'error');
  }
  commit({ scn, dirty: true });
  toast(`Wczytano scenariusz „${scn.name}”.`);
}

// ---------------------------------------------------------------------------
// Wariant A (porównanie)
// ---------------------------------------------------------------------------

export function variantLabel(): string {
  const st = state.scn.settings || {};
  return [
    `${state.scn.name || 'scenariusz'}${state.dirty ? ' (zmieniony)' : ''}`,
    `λ ${num(st.lambda ?? 1)}`,
    `sieci IoT: ${st.iot_networks ?? 3}`,
    ...(state.compat ? ['zgodność z prototypem'] : []),
  ].join(' · ');
}

export function takeSnapshot(): void {
  const res = state.res;
  if (!res) return;
  const per: Snapshot['per'] = {};
  for (const d of res.devices) if (!d.core && d.r != null) per[d.id] = { zone: d.zone, r: d.r };
  set({ snap: { label: variantLabel(), kpis: res.kpis, per } });
  persist();
  toast('Zapamiętano bieżący wynik jako wariant A. Zmień konfigurację, aby zobaczyć różnice.');
}

export function clearSnapshot(): void {
  set({ snap: null });
  persist();
}

// ---------------------------------------------------------------------------
// Eksport
// ---------------------------------------------------------------------------

function saveFile(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportScenario(): void {
  saveFile(`${slug(state.scn.name)}.json`, JSON.stringify(state.scn, null, 2) + '\n', 'application/json;charset=utf-8');
  toast('Zapisano scenariusz (JSON jest też poprawnym YAML – plik działa w CLI: python -m engine plik.json).');
}

const MIME: Record<ExportFormat, string> = {
  md: 'text/markdown', csv: 'text/csv', nft: 'text/plain', json: 'application/json',
};

export async function exportAnalysis(format: ExportFormat): Promise<void> {
  try {
    const out = await api.exportAnalysis(runOptions(), format);
    const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
    saveFile(`${slug(state.scn.name)}.${format}`, text, `${MIME[format]};charset=utf-8`);
  } catch (e) {
    toast(errorMessages(e).join(' · '), 'error');
  }
}

export async function fetchNftables(): Promise<string | null> {
  try {
    return (await api.exportAnalysis(runOptions(), 'nft')) as string;
  } catch (e) {
    toast(errorMessages(e).join(' · '), 'error');
    return null;
  }
}

// ---------------------------------------------------------------------------
// Wrażliwość
// ---------------------------------------------------------------------------

export async function ensureParams(): Promise<void> {
  if (state.params && state.paramsFor === state.baseId) return;
  const baseId = state.baseId;
  try {
    const params = await api.parameters(baseId);
    set(s => ({
      params, paramsFor: baseId,
      sweepParam: params.some(p => p.name === s.sweepParam) ? s.sweepParam : (params[0]?.name ?? ''),
    }));
  } catch (e) {
    set(s => ({ params: [], sweep: { ...s.sweep, err: errorMessages(e) } }));
  }
}

export const setSweepForm = (p: Partial<Pick<State, 'sweepParam' | 'sweepValues' | 'sweepRefine'>>): void => {
  set(p);
  if (p.sweepParam !== undefined) persist();
};

export async function runSweep(): Promise<void> {
  let values: number[] | null;
  try {
    values = parseValues(state.sweepValues);
  } catch (e) {
    set(s => ({ sweep: { ...s.sweep, err: [(e as Error).message] } }));
    return;
  }
  const rev = state.rev;
  set(s => ({ sweep: { ...s.sweep, busy: true, err: null } }));
  try {
    const res = await api.sweep(runOptions(), state.sweepParam, values, state.sweepRefine);
    set({ sweep: { res, rev, busy: false, err: null } });
  } catch (e) {
    set({ sweep: { res: null, rev, busy: false, err: errorMessages(e) } });
  }
}

export async function runSummary(): Promise<void> {
  const rev = state.rev;
  set(s => ({ summary: { ...s.summary, busy: true, err: null } }));
  try {
    const res = await api.summary(runOptions());
    set({ summary: { res, rev, busy: false, err: null } });
  } catch (e) {
    set({ summary: { res: null, rev, busy: false, err: errorMessages(e) } });
  }
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

export async function boot(): Promise<void> {
  try {
    const [rubric, archetypes, scenarios] = await Promise.all([api.rubric(), api.archetypes(), api.scenarios()]);
    set({ rubric, archetypes, scenarios });
    const saved = restore();
    if (saved && scenarios.some(s => s.id === saved.baseId)) {
      set({
        baseId: saved.baseId!, scn: saved.scn!, compat: !!saved.compat, dirty: !!saved.dirty,
        snap: saved.snap ?? null, sweepParam: saved.sweepParam ?? '',
      });
    } else {
      const id = scenarios.some(s => s.id === 'dom_rodzinny') ? 'dom_rodzinny' : scenarios[0]?.id;
      if (!id) throw new Error('Brak scenariuszy wbudowanych w katalogu scenarios/.');
      const { warnings: _w, ...scn } = await api.scenario(id);
      set({ baseId: id, scn });
    }
    set({ boot: 'ready' });
    scheduleAnalysis();
  } catch (e) {
    set({ boot: 'error', bootError: errorMessages(e) });
  }
}

/** Wynik jest nieaktualny: trwa przeliczanie albo ostatnia konfiguracja została odrzucona. */
export const isStale = (s: State): boolean => !!s.errors || s.resRev !== s.rev;
