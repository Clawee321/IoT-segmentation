import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Archetype, Rubric, ScenarioRaw, View } from "./types";

export const TABS = [
  { id: "przeglad", label: "Przegląd" },
  { id: "schemat", label: "Schemat sieci" },
  { id: "urzadzenia", label: "Urządzenia" },
  { id: "przeplywy", label: "Przepływy i ataki" },
  { id: "konfiguracja", label: "Konfiguracja" },
  { id: "eksport", label: "Eksport" },
] as const;
export type TabId = (typeof TABS)[number]["id"];

export interface Route { tab: TabId; device: string | null }

function parseHash(): Route {
  const [path, query = ""] = window.location.hash.replace(/^#\/?/, "").split("?");
  const tab = (TABS.find((t) => t.id === path)?.id ?? "przeglad") as TabId;
  return { tab, device: new URLSearchParams(query).get("d") };
}

function toHash(r: Route): string {
  return `#/${r.tab}${r.device ? `?d=${encodeURIComponent(r.device)}` : ""}`;
}

/** Trasa w adresie (#/zakladka?d=urzadzenie) – działa przycisk „wstecz” i odnośniki. */
export function useRoute(): [Route, (r: Partial<Route>) => void] {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = useCallback((r: Partial<Route>) => {
    const next = { ...parseHash(), ...r };
    if (r.tab && !("device" in r)) next.device = parseHash().device;
    window.location.hash = toHash(next);
  }, []);
  return [route, go];
}

export interface AppState {
  view: View;
  raw: ScenarioRaw;
  scenarioId: string;
  archetypes: Record<string, Archetype>;
  rubric: Rubric | null;
  busy: boolean;
  openDevice: (id: string | null) => void;
  go: (r: Partial<Route>) => void;
  /** Przelicza konfigurację silnikiem; przy błędzie zostaje ostatni poprawny wynik. */
  apply: (raw: ScenarioRaw) => Promise<boolean>;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("AppContext");
  return ctx;
}
