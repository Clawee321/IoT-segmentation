import { useMemo, useState } from "react";
import { useApp } from "../state";
import { ZBar } from "../components/DeviceDrawer";
import { Card, Marks, Table, Toggle, ZoneBadge } from "../components/ui";
import { f2, num } from "../lib/format";

export function Devices() {
  const { view, openDevice } = useApp();
  const labelOf = (id: string) => view.devices.find((x) => x.id === id)?.label ?? id;
  const [zones, setZones] = useState<string[]>([]);
  const [onlyWeak, setOnlyWeak] = useState(false);
  const [q, setQ] = useState("");
  const rows = useMemo(() => view.devices.filter((d) =>
    (!zones.length || zones.includes(d.zone))
    && (!onlyWeak || d.weak || d.blocked.length > 0)
    && (!q || `${d.label} ${d.archetype_label} ${d.room_label}`.toLowerCase().includes(q.toLowerCase())),
  ), [view, zones, onlyWeak, q]);

  return (
    <Card>
      <div className="toolbar">
        <input type="search" placeholder="Szukaj urządzenia, archetypu, pomieszczenia…" value={q}
          onChange={(e) => setQ(e.target.value)} className="search" />
        <div className="chips">
          {view.zone_order.map((z) => (
            <button key={z} type="button" className={`chip ${zones.includes(z) ? "on" : ""}`} aria-pressed={zones.includes(z)}
              onClick={() => setZones((cur) => cur.includes(z) ? cur.filter((x) => x !== z) : [...cur, z])}>
              <ZoneBadge code={z} short />
            </button>
          ))}
        </div>
        <Toggle checked={onlyWeak} onChange={setOnlyWeak} label="Tylko słabe i zablokowane" />
        <span className="muted">{rows.length} z {view.devices.length}</span>
      </div>
      <Table
        rows={rows}
        rowKey={(d) => d.id}
        onRowClick={(d) => openDevice(d.id)}
        empty="Żadne urządzenie nie spełnia filtrów."
        columns={[
          { header: "Urządzenie", cell: (d) => <><strong>{d.label}</strong><div className="muted small">{d.archetype_label}</div></> },
          { header: "Pomieszczenie", cell: (d) => d.room_label },
          { header: "Strefa", cell: (d) => <ZoneBadge code={d.zone} /> },
          { header: "Reguła", cell: (d) => <span className="rule-tag" title={view.rules[d.rule]}>{d.rule}</span> },
          {
            header: "Z", align: "right", title: `Ocena zaufania 0–10; słabe przy Z < ${num(view.thresholds.s1_gate)}`,
            cell: (d) => {
              if (d.Z === null) return "—";
              const linked = d.weakest !== null && d.Z_used !== null;
              const z = linked ? d.Z_used! : d.Z;
              return (
                <span className="zcell" title={linked ? `Własne Z huba ${f2(d.Z)}; do przydziału Z najsłabszego ogniwa: ${labelOf(d.weakest!)}` : undefined}>
                  {linked && <span className="muted">{f2(d.Z)} → </span>}{f2(z)}<ZBar z={z} gate={view.thresholds.s1_gate} />
                </span>
              );
            },
          },
          { header: "K", align: "right", title: "Waga funkcji (max punktów funkcji)", cell: (d) => d.core ? "—" : num(d.K) },
          {
            header: "Stan", cell: (d) => d.core ? <span className="muted">zasób Rdzenia</span> : <>
              <Marks weak={d.weak} blocked={d.blocked.length > 0} valuable={d.valuable} />
              {d.near_gate && <span className="mark" title="Z blisko progu">± blisko progu</span>}
            </>,
          },
          { header: "Przepływy", title: "I – chmura producenta, L – ruch z Rdzenia, N – do NAS", cell: (d) => d.core ? "—" : <code>{d.profile}</code> },
          { header: "Uzasadnienie", width: "34%", cell: (d) => <span className="small">{d.reason}</span> },
        ]}
      />
      <p className="caption">Przepływy: I – chmura producenta, L – ruch z Rdzenia, N – do NAS. Kliknij wiersz, aby zobaczyć pełne uzasadnienie.</p>
    </Card>
  );
}
