// Klient API (app/api.py). Frontend nie liczy modelu – każdy wynik pochodzi z silnika przez API.
import type {
  Archetype, DiagramOptions, DiagramResult, Rubric, ScenarioInfo, ScenarioRaw, View,
} from "./types";

/** Błąd API: komunikat i lista błędów walidacji silnika (po polsku). */
export class ApiError extends Error {
  constructor(message: string, readonly errors: string[] = [], readonly status = 0) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit, as: "json" | "text" = "json"): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`api/${path}`, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new ApiError("Brak połączenia z serwerem API (python -m app).");
  }
  if (!res.ok) {
    let detail = `Błąd ${res.status}`;
    let errors: string[] = [];
    try {
      const body = await res.json();
      detail = body.detail ?? detail;
      errors = body.errors ?? [];
    } catch {
      /* odpowiedź bez JSON */
    }
    throw new ApiError(detail, errors, res.status);
  }
  return (as === "json" ? res.json() : res.text()) as Promise<T>;
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  scenarios: () => request<ScenarioInfo[]>("scenarios"),
  scenario: async (id: string): Promise<ScenarioRaw> => {
    const { warnings: _w, ...raw } = await request<ScenarioRaw & { warnings: string[] }>(`scenarios/${encodeURIComponent(id)}`);
    return raw;
  },
  archetypes: () => request<Record<string, Archetype>>("archetypes"),
  rubric: () => request<Rubric>("rubric"),
  view: (scenario: ScenarioRaw) => request<View>("view", post({ scenario })),
  diagram: (scenario: ScenarioRaw, diagram: DiagramOptions) =>
    request<DiagramResult>("diagram", post({ scenario, diagram })),
  normalize: async (scenario: unknown): Promise<ScenarioRaw> => {
    const { warnings: _w, ...raw } = await request<ScenarioRaw & { warnings: string[] }>("normalize", post({ scenario }));
    return raw;
  },
  exportText: (scenario: ScenarioRaw, format: "md" | "nft" | "json") =>
    request<string>(`analyze?format=${format}`, post({ scenario }), "text"),
};
