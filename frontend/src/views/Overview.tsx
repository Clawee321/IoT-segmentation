import { useApp } from "../state";
import { Callout, Card, Marks, Metric, ZoneBadge } from "../components/ui";
import { count, f2 } from "../lib/format";

const POLICY: [key: "cloud" | "upd" | "cli", label: string][] = [
  ["cloud", "chmura producenta"], ["upd", "aktualizacje"], ["cli", "ruch z Rdzenia"],
];

export function Overview() {
  const { view, openDevice } = useApp();
  const s = view.summary;
  const byId = Object.fromEntries(view.devices.map((d) => [d.id, d]));
  return (
    <div className="stack">
      <Callout kind="ok"><strong>Wniosek: </strong>{view.headline}</Callout>

      <div className="metrics">
        <Metric label="Ścieżki ataku → cenne cele" value={s.pairs} flat={s.pairs_flat}
          hint="Słabe urządzenie → cenny cel w tej samej strefie." />
        <Metric label="Słabe urządzenia z drogą do Rdzenia" value={s.core_reach} flat={s.core_reach_flat}
          hint="Przez wyjątek do NAS w strefie." />
        <Metric label="Wyjątki przepływów" value={s.exceptions}
          hint="Poza polityką strefy, tylko dla jednego urządzenia (F4, F7)" />
        <Metric label="Odrzucone przepływy" value={s.rejected} hint="Utrata funkcji zamiast drogi do Rdzenia (F2, F3)" />
        <Metric label="Urządzenia IoT" value={s.iot_devices} hint={`${count(view.devices.length, "urządzenie", "urządzenia", "urządzeń")} razem z Rdzeniem`} />
        <Metric label="Słabe urządzenia" value={s.weak_devices} hint={`Z < ${view.thresholds.s1_gate} albo blokada (z blokadą: ${s.blocked_devices})`} />
        <Metric label="Cenne cele" value={s.valuable_targets} hint={`K ≥ ${view.thresholds.target_threshold}`} />
        <Metric label="Dane wrażliwe do chmury" value={s.sensitive_out} hint={`przy słabym szyfrowaniu (F5): ${s.sensitive_weak_channel}`} />
      </div>
      <p className="caption">{view.thresholds.text}</p>

      <Card title="Strefy">
        <div className="zones">
          {view.zone_order.map((z) => {
            const info = view.zone_info[z];
            const pal = view.palette.zones[z] ?? view.palette.fallback;
            return (
              <div key={z} className="zone-card" style={{ borderTopColor: pal.color }}>
                <div className="zone-card-head">
                  <ZoneBadge code={z} />
                  <span className="muted">{count(info.members.length, "urządzenie", "urządzenia", "urządzeń")}</span>
                </div>
                <div className="zone-policy" title={info.description ?? undefined}>
                  {info.iot ? POLICY.map(([k, label]) => (
                    <span key={k} className={info.allows[k] ? "allow" : "deny"}>{info.allows[k] ? "✓" : "✕"} {label}</span>
                  )) : <span className="muted">{z === "C" ? "Zasoby domowników – cel ochrony." : "Bez adresu IP – nie łączy się z niczym."}</span>}
                </div>
                <ul className="zone-members">
                  {info.members.length === 0 && <li className="muted">pusta</li>}
                  {info.members.map((id) => {
                    const d = byId[id];
                    return (
                      <li key={id}>
                        <button type="button" className={`member ${d.weak ? "weak" : ""}`} onClick={() => openDevice(id)}>
                          <span className="member-name">{d.label}</span>
                          <span className="member-meta">
                            {d.rule}{d.Z !== null && ` · Z ${f2(d.Z)}`}{d.weakest !== null && d.Z_used !== null && ` → ${f2(d.Z_used)}`}{d.zigbee && " · Zigbee"}
                          </span>
                          <Marks weak={d.weak} blocked={d.blocked.length > 0} valuable={d.valuable} core={d.core} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </Card>

      {view.recommendations.length > 0 && (
        <Card title={`Rekomendacje (${view.recommendations.length})`}>
          <ol className="recs">{view.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ol>
        </Card>
      )}
      {view.warnings.length > 0 && (
        <details className="card details">
          <summary>Ostrzeżenia silnika ({view.warnings.length})</summary>
          <ul>{view.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
