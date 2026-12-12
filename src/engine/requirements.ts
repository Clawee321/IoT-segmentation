import type { Baseline, RequirementId } from "./types.ts";

export interface Requirement {
  id: RequirementId;
  label: string;
  short: string;
  /** Opis braku, gdy odpowiedź brzmi „nie”. */
  no: string;
  /** Opis braku, gdy odpowiedź brzmi „nie wiadomo”. */
  unknown: string;
  source: string;
}

// Minimum bezpieczeństwa: obowiązkowe (M) provisions ETSI EN 303 645 V3.1.3, tab. B.1.
// Hasła, zgłaszanie podatności i publikacja okresu wsparcia (5.3-13) to też wymogi prawne w Wielkiej
// Brytanii (PSTI, od 29.04.2024); wszystkie cztery mają odpowiedniki w wymaganiach zasadniczych CRA
// (zał. I), stosowanych od 11.12.2027. Szczegóły i stan weryfikacji: docs/sources.md.
export const REQUIREMENTS: Requirement[] = [
  {
    id: "passwords",
    label: "Brak uniwersalnego hasła domyślnego (hasła unikalne albo brak haseł)",
    short: "hasła",
    no: "uniwersalne hasło domyślne",
    unknown: "nie wiadomo, czy hasło jest unikalne",
    source: "EN 303 645, 5.1-1",
  },
  {
    id: "reports",
    label: "Opublikowana polityka zgłaszania podatności",
    short: "zgłaszanie podatności",
    no: "brak polityki zgłaszania podatności",
    unknown: "nie wiadomo, czy producent przyjmuje zgłoszenia podatności",
    source: "EN 303 645, 5.2-1",
  },
  {
    id: "updates",
    label: "Aktualizacje bezpieczeństwa w trwającym okresie wsparcia",
    short: "aktualizacje",
    no: "brak aktualizacji bezpieczeństwa",
    unknown: "nie wiadomo, czy są aktualizacje",
    source: "EN 303 645, 5.3-2 i 5.3-13",
  },
  {
    id: "encryption",
    label: "Szyfrowana komunikacja",
    short: "szyfrowanie",
    no: "komunikacja bez szyfrowania",
    unknown: "nie wiadomo, czy komunikacja jest szyfrowana",
    source: "EN 303 645, 5.5-1",
  },
];

export const ALL_MET: Baseline = { passwords: true, reports: true, updates: true, encryption: true };
export const NOTHING_KNOWN: Baseline = { passwords: null, reports: null, updates: null, encryption: null };

/** Niespełnione wymagania. „Nie wiadomo” liczy się jak „nie”: zaufanie trzeba potwierdzić. */
export function unmet(b: Baseline): { failed: RequirementId[]; unknown: RequirementId[] } {
  const failed = REQUIREMENTS.filter((r) => b[r.id] !== true).map((r) => r.id);
  return { failed, unknown: failed.filter((id) => b[id] === null) };
}

export function describeUnmet(b: Baseline): string {
  return REQUIREMENTS.filter((r) => b[r.id] !== true)
    .map((r) => (b[r.id] === null ? r.unknown : r.no))
    .join(", ");
}
