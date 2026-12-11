/* Klient API. Wszystkie ścieżki /api/... używane przez frontend są w tym pliku
 * (`tests/test_frontend.py` sprawdza, że każda istnieje w API). Frontend nie liczy modelu –
 * każda liczba, strefa i uzasadnienie pochodzi z odpowiedzi API.
 */
import type {
  AnalysisResult, Archetype, Parameter, Rubric, ScenarioConfig, ScenarioDefinition, ScenarioInfo, SummaryResult,
  SweepResult,
} from './types';

export class ApiError extends Error {
  errors: string[];
  status: number;

  constructor(message: string, errors: string[] = [], status = 0) {
    super(message);
    this.errors = errors;
    this.status = status;
  }

  /** Lista komunikatów do pokazania użytkownikowi (komunikaty silnika albo opis błędu). */
  get messages(): string[] {
    return this.errors.length ? this.errors : [this.message];
  }
}

export const errorMessages = (e: unknown): string[] =>
  e instanceof ApiError ? e.messages : [e instanceof Error ? e.message : String(e)];

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError('Brak połączenia z serwerem. Uruchom go poleceniem: .venv\\Scripts\\python.exe -m app');
  }
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data: unknown = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const b = (isJson ? data : {}) as { detail?: unknown; errors?: unknown };
    const detail = typeof b.detail === 'string' ? b.detail : `Błąd serwera (${res.status})`;
    throw new ApiError(detail, Array.isArray(b.errors) ? b.errors.map(String) : [], res.status);
  }
  return data as T;
}

/** Opcje wspólne dla analizy i eksperymentów (jak w CLI: --prototype-compat). */
export interface RunOptions {
  scenario: ScenarioConfig;
  prototype_compat: boolean;
}

export type ExportFormat = 'md' | 'csv' | 'nft' | 'json';

export const api = {
  rubric: () => request<Rubric>('GET', '/api/rubric'),
  archetypes: () => request<Record<string, Archetype>>('GET', '/api/archetypes'),
  scenarios: () => request<ScenarioInfo[]>('GET', '/api/scenarios'),
  scenario: (id: string) => request<ScenarioDefinition>('GET', `/api/scenarios/${encodeURIComponent(id)}`),
  parameters: (baseId: string) => request<Parameter[]>('GET', `/api/parameters?scenario=${encodeURIComponent(baseId)}`),

  analyze: (o: RunOptions, deep: boolean, signal?: AbortSignal) =>
    request<AnalysisResult>('POST', '/api/analyze', { ...o, explain: true, verify: deep, sensitivity: deep }, signal),

  /** Sprawdzenie konfiguracji silnikiem (import pliku) – rzuca ApiError z komunikatami silnika. */
  validate: (o: RunOptions) => request<unknown>('POST', '/api/analyze', o),

  /** Eksport wyniku – tekst identyczny z CLI (md, csv, nft) albo JSON. */
  exportAnalysis: (o: RunOptions, format: ExportFormat) =>
    request<string | AnalysisResult>('POST', `/api/analyze?format=${format}`, { ...o, explain: format === 'json' }),

  sweep: (o: RunOptions, param: string, values: number[] | null, refine: boolean) =>
    request<SweepResult>('POST', '/api/sweep', { ...o, param, values, refine }),

  summary: (o: RunOptions) => request<SummaryResult>('POST', '/api/sweep/summary', o),
};
