/* Stan interfejsu: konfiguracja domu (scenariusz) i ostatni wynik z API.
 *
 * Frontend przechowuje i edytuje tylko konfigurację – scenariusz w formacie pliku YAML. Po każdej zmianie
 * wysyła go w całości do POST /api/analyze; wyniki (strefy, uzasadnienia, ścieżki ataku) pochodzą wyłącznie z API.
 */
import { useSyncExternalStore } from 'react';
import { api, errorMessages, type ExportFormat } from '../api/client';
import type { AnalysisResult, Archetype, Rubric, ScenarioConfig, ScenarioInfo } from '../api/types';
import { slug } from '../lib/format';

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
  /** Numer wersji konfiguracji – rośnie przy każdej zmianie. */
  rev: number;
  history: HistoryEntry[];

  res: AnalysisResult | null;
  resRev: number;
  busy: boolean;
  errors: string[] | null;

  toasts: Toast[];
}

const STORAGE_KEY = 'iot-seg-ui-v3';
const HISTORY_LIMIT = 50;

const initial: State = {
  boot: 'loading', bootError: [], rubric: null, archetypes: {}, scenarios: [],
  baseId: 'dom_rodzinny', scn: { rooms: {}, devices: [] }, dirty: false, rev: 0, history: [],
  res: null, resRev: -1, busy: false, errors: null,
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
    const { baseId, scn, dirty } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ baseId, scn, dirty }));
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

let timer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController | null = null;

/** Przeliczenie wyniku po zmianie konfiguracji (z opóźnieniem, żeby nie wysyłać żądania przy każdym kliknięciu). */
export function scheduleAnalysis(): void {
  clearTimeout(timer);
  set({ busy: true });
  timer = setTimeout(() => void runAnalysis(), 150);
}

async function runAnalysis(): Promise<void> {
  controller?.abort();
  const ctl = new AbortController();
  controller = ctl;
  const rev = state.rev;
  try {
    const res = await api.analyze(state.scn, ctl.signal);
    if (ctl.signal.aborted) return;
    set({ res, resRev: rev, errors: null, busy: false });
  } catch (e) {
    if (ctl.signal.aborted) return;
    set({ errors: errorMessages(e), busy: false });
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

export function setNetworks(value: number): void {
  editScenario(s => {
    s.settings = { ...(s.settings || {}), iot_networks: value };
  });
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
    await api.validate(scn);
  } catch (e) {
    return toast('Silnik odrzucił scenariusz: ' + errorMessages(e).join(' · '), 'error');
  }
  commit({ scn, dirty: true });
  toast(`Wczytano scenariusz „${scn.name}”.`);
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

const MIME: Record<ExportFormat, string> = { md: 'text/markdown', nft: 'text/plain', json: 'application/json' };

export async function exportAnalysis(format: ExportFormat): Promise<void> {
  try {
    const out = await api.exportAnalysis(state.scn, format);
    const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
    saveFile(`${slug(state.scn.name)}.${format}`, text, `${MIME[format]};charset=utf-8`);
  } catch (e) {
    toast(errorMessages(e).join(' · '), 'error');
  }
}

export async function fetchNftables(): Promise<string | null> {
  try {
    return (await api.exportAnalysis(state.scn, 'nft')) as string;
  } catch (e) {
    toast(errorMessages(e).join(' · '), 'error');
    return null;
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
      set({ baseId: saved.baseId!, scn: saved.scn!, dirty: !!saved.dirty });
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
