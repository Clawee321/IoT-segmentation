import { useEffect, useMemo, useState } from "react";
import { HOMES } from "../data/homes.ts";
import { plan } from "../engine/index.ts";
import type { Device, Home, Networks, Router } from "../engine/index.ts";
import { Choice } from "./common.tsx";
import { DevicePanel } from "./DevicePanel.tsx";
import { AddDevice, AdviceList, Connections, RouterConfig } from "./Details.tsx";
import { removeDevice } from "./edit.ts";
import { PlanView } from "./PlanView.tsx";
import { Effect, Rules } from "./Summary.tsx";

const NETWORKS = [[0, "0"], [1, "1"], [2, "2"], [3, "3"]] as const satisfies readonly (readonly [Networks, string])[];

/** Stan z adresu, np. #dom=kawalerka&sieci=1&izolacja=0&u=tv – do odnośników i zrzutów ekranu. */
function fromHash(): { home: Home; router: Router; selected: string | null } {
  const p = new URLSearchParams(location.hash.slice(1));
  const home = HOMES.find((h) => h.id === p.get("dom")) ?? HOMES[0];
  const n = Number(p.get("sieci"));
  const router = p.has("sieci") && [0, 1, 2, 3].includes(n) ? { networks: n as Networks, isolation: p.get("izolacja") !== "0" } : home.router;
  return { home, router, selected: p.get("u") };
}

export function App() {
  const [start] = useState(fromHash);
  const [homeId, setHomeId] = useState(start.home.id);
  const base = HOMES.find((h) => h.id === homeId)!;
  const [devices, setDevices] = useState<Device[]>(base.devices);
  const [router, setRouter] = useState<Router>(start.router);
  const [selected, setSelected] = useState<string | null>(start.selected);

  const result = useMemo(() => plan({ ...base, devices }, router), [base, devices, router]);
  const modified = devices !== base.devices || router.networks !== base.router.networks || router.isolation !== base.router.isolation;

  useEffect(() => {
    const p = new URLSearchParams({ dom: homeId, sieci: String(router.networks), izolacja: router.isolation ? "1" : "0" });
    if (selected) p.set("u", selected);
    history.replaceState(null, "", `#${p}`);
  }, [homeId, router, selected]);

  const load = (id: string) => {
    const home = HOMES.find((h) => h.id === id)!;
    setHomeId(id);
    setDevices(home.devices);
    setRouter(home.router);
    setSelected(null);
  };
  const update = (id: string, patch: Partial<Device>) =>
    setDevices((ds) => ds.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  return (
    <>
      <header className="top">
        <div>
          <h1>Segmentacja sieci domowej</h1>
          <p className="lead">{base.summary}</p>
        </div>
        <div className="controls">
          <label>
            Dom{" "}
            <select value={homeId} onChange={(e) => load(e.target.value)}>
              {HOMES.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
          <span className="control">
            Sieci IoT na routerze{" "}
            <Choice label="Sieci IoT na routerze" value={router.networks} options={NETWORKS} onChange={(networks) => setRouter({ ...router, networks })} />
          </span>
          <label className={router.networks ? "" : "disabled"}>
            <input
              type="checkbox"
              checked={router.isolation}
              disabled={!router.networks}
              onChange={(e) => setRouter({ ...router, isolation: e.target.checked })}
            />{" "}
            izolacja klientów
          </label>
          {modified && (
            <button type="button" className="link" onClick={() => load(homeId)}>
              przywróć dane domu
            </button>
          )}
        </div>
      </header>

      <Effect plan={result} />

      <main className="layout">
        <div>
          <PlanView plan={result} selected={selected} onSelect={setSelected} />
          <AddDevice
            devices={devices}
            onAdd={(d) => {
              setDevices((ds) => [...ds, d]);
              setSelected(d.id);
            }}
          />
        </div>
        <aside>
          {selected && result.byId.has(selected) ? (
            <DevicePanel
              plan={result}
              id={selected}
              onChange={(patch) => update(selected, patch)}
              onRemove={() => {
                setDevices((ds) => removeDevice(ds, selected));
                setSelected(null);
              }}
              onSelect={setSelected}
            />
          ) : (
            <Rules plan={result} />
          )}
        </aside>
      </main>

      <div className="below">
        <AdviceList plan={result} onSelect={setSelected} />
        <Connections plan={result} />
        <RouterConfig plan={result} />
      </div>

      <footer>
        Kryteria: ETSI EN 303 645 V3.1.3 (minimum bezpieczeństwa), CRA zał. III (urządzenia krytyczne). Polityka
        połączeń według wzorca RFC 8520 (MUD) i NIST SP 1800-15. Opis modelu: docs/model.md.
      </footer>
    </>
  );
}
