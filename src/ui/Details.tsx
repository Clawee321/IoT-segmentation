import { useMemo, useState } from "react";
import { KINDS, KIND_IDS, markdown, nftables, statusLabel } from "../engine/index.ts";
import type { Device, Internet, KindId, Plan } from "../engine/index.ts";
import { endpointName } from "./common.tsx";
import { download, newDevice } from "./edit.ts";

export function AdviceList({ plan, onSelect }: { plan: Plan; onSelect: (id: string) => void }) {
  return (
    <section>
      <h2>Zalecenia</h2>
      {plan.advice.length ? (
        <ol className="advice">
          {plan.advice.map((a) => (
            <li key={a.text}>
              {a.text}
              {a.devices.length > 0 && (
                <button type="button" className="link" onClick={() => onSelect(a.devices[0])}>
                  pokaż
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">Brak – każde urządzenie spełnia minimum, a wszystkie połączenia działają.</p>
      )}
    </section>
  );
}

export function Connections({ plan }: { plan: Plan }) {
  const local = plan.flows.filter((f) => f.type === "local");
  return (
    <section>
      <h2>Połączenia między urządzeniami</h2>
      {local.length ? (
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
                <td>
                  {endpointName(plan, f.from)} → {endpointName(plan, f.to)}
                </td>
                <td>
                  {f.what}
                  {f.port && <span className="muted">, {f.port}</span>}
                </td>
                <td className={`status ${f.status}`}>{statusLabel(f)}</td>
                <td>{f.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">Żadne urządzenie nie łączy się samo z innym urządzeniem w domu.</p>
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
    <section>
      <h2>Konfiguracja routera</h2>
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
              <td>{s.name}</td>
              <td>{plan.router.networks ? s.vlan : "–"}</td>
              <td>{s.devices.length}</td>
              <td>{s.isolation ? "tak" : "nie"}</td>
              <td>{s.index === 0 && plan.router.networks ? "bez ograniczeń" : internet(s.devices)}</td>
              <td>{s.index === 0 ? "–" : `do ${control(s.devices)} urządzeń`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="buttons">
        <button type="button" className="btn" onClick={() => download(`${plan.home.id}.nft`, nft)}>
          Pobierz reguły nftables
        </button>
        <button type="button" className="btn" onClick={() => download(`${plan.home.id}.md`, markdown(plan), "text/markdown")}>
          Pobierz raport (Markdown)
        </button>
      </p>
      <details>
        <summary>Podgląd reguł nftables</summary>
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
      className="add"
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
      <button type="submit" className="btn">
        Dodaj
      </button>
      <span className="muted">Nowe urządzenie nie ma potwierdzonych wymagań, więc trafia do strefy Niezaufane.</span>
    </form>
  );
}
