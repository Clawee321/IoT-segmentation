import { useMemo, useState } from "react";
import { KINDS, KIND_IDS, markdown, nftables } from "../engine/index.ts";
import type { Device, Internet, KindId, Plan } from "../engine/index.ts";
import { Status, endpointName } from "./common.tsx";
import { download, newDevice } from "./edit.ts";
import { IconArrowRight, IconChevron, IconCode, IconDownload, IconInfo, IconPlus } from "./icons.tsx";

export function AdviceList({ plan, onSelect }: { plan: Plan; onSelect: (id: string) => void }) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>Zalecenia</h2>
      </header>
      {plan.advice.length ? (
        <ol className="advice">
          {plan.advice.map((a) => (
            <li key={a.text}>
              <p>{a.text}</p>
              {a.devices.length > 0 && (
                <button type="button" className="btn btn-sm" onClick={() => onSelect(a.devices[0])}>
                  Pokaż
                  <IconArrowRight size={14} />
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="card-empty">Brak – każde urządzenie spełnia minimum, a wszystkie połączenia działają.</p>
      )}
    </section>
  );
}

export function Connections({ plan }: { plan: Plan }) {
  const local = plan.flows.filter((f) => f.type === "local");
  return (
    <section className="card">
      <header className="card-head">
        <h2>Połączenia między urządzeniami</h2>
      </header>
      {local.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Połączenie</th>
                <th>Po co</th>
                <th>Wynik</th>
                <th>Dlaczego</th>
              </tr>
            </thead>
            <tbody>
              {local.map((f) => (
                <tr key={`${f.from}-${f.to}-${f.what}`}>
                  <td className="strong">
                    {endpointName(plan, f.from)} <span className="arrow">→</span> {endpointName(plan, f.to)}
                  </td>
                  <td>
                    <span className="what">
                      {f.what}
                      {f.port && <span className="port">{f.port}</span>}
                    </span>
                  </td>
                  <td>
                    <Status flow={f} />
                  </td>
                  <td className="secondary">{f.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="card-empty">Żadne urządzenie nie łączy się samo z innym urządzeniem w domu.</p>
      )}
    </section>
  );
}

export function RouterConfig({ plan }: { plan: Plan }) {
  const nft = useMemo(() => nftables(plan), [plan]);
  const internet = (ids: string[]) => {
    const devices = ids.map((id) => plan.byId.get(id)!).filter((d) => d.role === "iot" || d.role === "hub");
    if (!devices.length) return "bez ograniczeń";
    const n = (i: Internet) => devices.filter((d) => d.internet === i).length;
    return [`producent: ${n("vendor")}`, `dowolny: ${n("open")}`, `brak: ${n("none")}`].filter((s) => !s.endsWith(" 0")).join(", ");
  };
  const control = (ids: string[]) => plan.flows.filter((f) => f.type === "control" && ids.includes(f.to)).length;

  return (
    <section className="card">
      <header className="card-head">
        <h2>Konfiguracja routera</h2>
        <div className="card-actions">
          <button type="button" className="btn btn-sm" onClick={() => download(`${plan.home.id}.nft`, nft)}>
            <IconDownload size={14} />
            Pobierz reguły nftables
          </button>
          <button type="button" className="btn btn-sm" onClick={() => download(`${plan.home.id}.md`, markdown(plan), "text/markdown")}>
            <IconDownload size={14} />
            Pobierz raport (Markdown)
          </button>
        </div>
      </header>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Sieć</th>
              <th>VLAN</th>
              <th>Urządzenia</th>
              <th>Izolacja klientów</th>
              <th>Internet</th>
              <th>Połączenia od domowników</th>
            </tr>
          </thead>
          <tbody>
            {plan.segments.map((s) => (
              <tr key={s.index}>
                <td className="strong">
                  <span className="swatches" aria-hidden="true">
                    {s.zones.map((z) => (
                      <span key={z} className={`bg-${z}`} />
                    ))}
                  </span>
                  {s.name}
                </td>
                <td className="mono">{plan.router.networks ? s.vlan : "–"}</td>
                <td className="num">{s.devices.length}</td>
                <td>{s.isolation ? "tak" : "nie"}</td>
                <td>{s.index === 0 && plan.router.networks ? "bez ograniczeń" : internet(s.devices)}</td>
                <td>{s.index === 0 ? "–" : `do ${control(s.devices)} urządzeń`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="code">
        <summary>
          <IconChevron size={14} />
          <IconCode size={15} />
          Podgląd reguł nftables
        </summary>
        <pre>{nft}</pre>
      </details>
    </section>
  );
}

export function AddDevice({ devices, onAdd }: { devices: Device[]; onAdd: (d: Device) => void }) {
  const [kind, setKind] = useState<KindId>("plug");
  const [name, setName] = useState("");
  const hubs = devices.filter((d) => KINDS[d.kind].role === "hub");
  const [hub, setHub] = useState("");
  const radio = KINDS[kind].role === "radio";
  const kinds = KIND_IDS.filter((k) => KINDS[k].role !== "radio" || hubs.length > 0);

  return (
    <form
      className="add card"
      onSubmit={(e) => {
        e.preventDefault();
        const label = name.trim() || KINDS[kind].label;
        onAdd(newDevice(devices, label, kind, radio ? hub || hubs[0]?.id : undefined));
        setName("");
      }}
    >
      <label htmlFor="add-kind">Dodaj urządzenie</label>
      <select id="add-kind" value={kind} onChange={(e) => setKind(e.target.value as KindId)}>
        {kinds.map((k) => (
          <option key={k} value={k}>
            {KINDS[k].label}
          </option>
        ))}
      </select>
      <input aria-label="Nazwa" placeholder="nazwa, np. Gniazdko w kuchni" value={name} onChange={(e) => setName(e.target.value)} />
      {radio && (
        <select aria-label="Hub" value={hub || hubs[0]?.id} onChange={(e) => setHub(e.target.value)}>
          {hubs.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
      )}
      <button type="submit" className="btn btn-primary">
        <IconPlus size={15} />
        Dodaj
      </button>
      <p className="hint">
        <IconInfo size={14} />
        <span>Nowe urządzenie nie ma potwierdzonych wymagań, więc trafia do strefy Niezaufane.</span>
      </p>
    </form>
  );
}
