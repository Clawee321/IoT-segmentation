// Interfejs frameworku segmentacji sieci smart home. NIE liczy modelu: edytuje konfigurację domu (scenariusz),
// wysyła ją do API (silnik `engine`) i wyświetla wynik. Opis: docs/frontend.md.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight, Cpu, Download, LayoutDashboard, Network, SlidersHorizontal, type LucideIcon,
} from "lucide-react";
import { api, ApiError } from "./api";
import { AppContext, TABS, useRoute, type AppState, type TabId } from "./state";
import type { Archetype, Rubric, ScenarioInfo, ScenarioRaw, View } from "./types";
import { sameRaw } from "./lib/config";
import { count } from "./lib/format";
import { DeviceDrawer } from "./components/DeviceDrawer";
import { ErrorList, Segmented } from "./components/ui";
import { Overview } from "./views/Overview";
import { DiagramView } from "./views/DiagramView";
import { Devices } from "./views/Devices";
import { Flows } from "./views/Flows";
import { Config } from "./views/Config";
import { Export } from "./views/Export";

const DEFAULT_SCENARIO = "dom_rodzinny";
const TAB_ICONS: Record<TabId, LucideIcon> = {
  przeglad: LayoutDashboard,
  schemat: Network,
  urzadzenia: Cpu,
  przeplywy: ArrowLeftRight,
  konfiguracja: SlidersHorizontal,
  eksport: Download,
};
const NETWORKS = [1, 2, 3].map((n) => ({
  value: n, label: String(n),
  title: { 1: "Strefy IoT: S3 (reguła R7)", 2: "Strefy IoT: S1, S3 (reguła R7)", 3: "Strefy IoT: S1, S2, S3" }[n],
}));

export function App() {
  const [route, go] = useRoute();
  const [scenarios, setScenarios] = useState<ScenarioInfo[]>([]);
  const [archetypes, setArchetypes] = useState<Record<string, Archetype>>({});
  const [rubric, setRubric] = useState<Rubric | null>(null);
  const [scenarioId, setScenarioId] = useState(DEFAULT_SCENARIO);
  const [builtin, setBuiltin] = useState<ScenarioRaw | null>(null);
  const [raw, setRaw] = useState<ScenarioRaw | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [fatal, setFatal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback(async (next: ScenarioRaw): Promise<boolean> => {
    setBusy(true);
    try {
      const v = await api.view(next);
      setView(v);
      setRaw(v.scenario_raw);
      setErrors([]);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.errors.length) setErrors(e.errors);
      else setErrors([e instanceof Error ? e.message : String(e)]);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const loadScenario = useCallback(async (id: string) => {
    try {
      const r = await api.scenario(id);
      setScenarioId(id);
      setBuiltin(r);
      await apply(r);
    } catch (e) {
      setFatal(e instanceof Error ? e.message : String(e));
    }
  }, [apply]);

  useEffect(() => {
    Promise.all([api.scenarios(), api.archetypes(), api.rubric()])
      .then(([s, a, r]) => {
        setScenarios(s);
        setArchetypes(a);
        setRubric(r);
        const first = s.some((x) => x.id === DEFAULT_SCENARIO) ? DEFAULT_SCENARIO : s[0]?.id;
        if (first) return loadScenario(first);
      })
      .catch((e: unknown) => setFatal(e instanceof Error ? e.message : String(e)));
  }, [loadScenario]);

  const openDevice = useCallback((id: string | null) => go({ device: id }), [go]);
  const ctx: AppState | null = useMemo(() => view && raw ? {
    view, raw, scenarioId, archetypes, rubric, busy, openDevice, go, apply,
  } : null, [view, raw, scenarioId, archetypes, rubric, busy, openDevice, go, apply]);

  if (fatal && !view) {
    return <div className="boot"><ErrorList title="Nie udało się uruchomić interfejsu" errors={[fatal, "Uruchom serwer: .venv\\Scripts\\python.exe -m app"]} /></div>;
  }
  if (!ctx || !view || !raw) return <div className="boot"><div className="spinner" /> Ładowanie analizy…</div>;

  const modified = builtin !== null && !sameRaw(raw, builtin);
  const s = view.summary;

  return (
    <AppContext.Provider value={ctx}>
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden><path d="M16 2 4 7v8c0 7.5 5.1 13.4 12 15 6.9-1.6 12-7.5 12-15V7z" fill="currentColor" /></svg>
          <span>Segmentacja sieci IoT</span>
        </div>
        <label className="top-field">
          <span>Scenariusz</span>
          <select value={scenarioId} onChange={(e) => loadScenario(e.target.value)}>
            {scenarios.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <div className="top-field">
          <span title="Liczba sieci IoT na routerze">Sieci IoT</span>
          <Segmented label="Liczba sieci IoT na routerze" value={raw.settings.iot_networks} options={NETWORKS}
            onChange={(n) => apply({ ...raw, settings: { iot_networks: n } })} />
        </div>
        {modified && (
          <div className="modified">
            <span>✎ zmieniona konfiguracja</span>
            <button type="button" className="btn btn-small" onClick={() => builtin && apply(builtin)}>Przywróć scenariusz</button>
          </div>
        )}
        <div className="top-status" aria-live="polite">{busy ? <><span className="spinner small" /> Przeliczanie…</> : "Wynik aktualny"}</div>
      </header>

      <main className={route.device ? "with-drawer" : ""}>
        <div className="page-head">
          <h1>{view.scenario}</h1>
          <p className="muted">
            {count(Object.keys(view.rooms).length, "pomieszczenie", "pomieszczenia", "pomieszczeń")} ·{" "}
            {count(view.devices.length, "urządzenie", "urządzenia", "urządzeń")} (IoT: {s.iot_devices}) ·
            sieci IoT: {view.settings.iot_networks} ({view.zones.join(", ")})
          </p>
        </div>
        <nav className="tabs" role="tablist">
          {TABS.map((t) => {
            const Icon = TAB_ICONS[t.id];
            return (
            <a key={t.id} role="tab" aria-selected={route.tab === t.id} className={route.tab === t.id ? "on" : ""}
              href={`#/${t.id}${route.device ? `?d=${encodeURIComponent(route.device)}` : ""}`}>
              <Icon className="tab-icon" size={18} strokeWidth={2} aria-hidden />
              {t.label}
              {t.id === "przeplywy" && s.pairs + s.core_reach > 0 && <span className="tab-badge">{s.pairs + s.core_reach}</span>}
            </a>
            );
          })}
        </nav>
        {errors.length > 0 && <ErrorList title="Konfiguracja nie przeszła walidacji silnika – pokazany jest ostatni poprawny wynik:" errors={errors} />}
        <div className="tab-body">
          {route.tab === "przeglad" && <Overview />}
          {route.tab === "schemat" && <DiagramView focus={route.device} />}
          {route.tab === "urzadzenia" && <Devices />}
          {route.tab === "przeplywy" && <Flows />}
          {route.tab === "konfiguracja" && <Config />}
          {route.tab === "eksport" && <Export />}
        </div>
        <footer className="foot">Interfejs nie liczy modelu – wszystkie wyniki pochodzą z silnika <code>engine</code> (deterministycznego) przez API.</footer>
      </main>
      {route.device && <DeviceDrawer id={route.device} onClose={() => openDevice(null)} />}
    </AppContext.Provider>
  );
}
