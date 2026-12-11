import { useApp } from "../state";
import type { FlowEntry, Paths } from "../types";
import { Card, DeviceLink, Table, ZoneBadge } from "../components/ui";

function FlowTable({ rows, empty }: { rows: FlowEntry[]; empty: string }) {
  const { view } = useApp();
  return (
    <Table rows={rows} rowKey={(x, i) => `${x.device}-${x.flow}-${i}`} empty={empty} columns={[
      { header: "Urządzenie", cell: (x) => <DeviceLink id={x.device} /> },
      { header: "Przepływ", cell: (x) => <>{x.flow}<div className="muted small">{x.direction} · {x.port}</div></> },
      { header: "Reguła", cell: (x) => <span className="rule-tag" title={view.flow_rules[x.rule]}>{x.rule}</span> },
      { header: "Powód", cell: (x) => <span className="small">{x.reason}</span> },
    ]} />
  );
}

function PathsTable({ paths, flat }: { paths: Paths; flat?: boolean }) {
  const { view } = useApp();
  const zone = (id: string) => view.devices.find((d) => d.id === id)?.zone ?? "";
  const nas = view.nas !== null;
  const rows = [
    ...paths.pairs.map(([a, t]) => ({ a, t: t as string | null })),
    ...paths.core_reach.map((a) => ({ a, t: null })),
  ];
  return (
    <Table rows={rows} rowKey={(r, i) => `${r.a}-${r.t}-${i}`} maxHeight={flat ? 420 : undefined}
      empty={flat ? "Brak ścieżek ataku." : "Po segmentacji nie ma ścieżek ataku."} columns={[
        { header: "Słabe urządzenie (wejście)", cell: (r) => <DeviceLink id={r.a} /> },
        ...(flat ? [] : [{ header: "Strefa", cell: (r: { a: string }) => <ZoneBadge code={zone(r.a)} short /> }]),
        { header: "Cel", cell: (r) => r.t ? <DeviceLink id={r.t} /> : <strong>{nas ? "Rdzeń (NAS)" : "Rdzeń"}</strong> },
      ]} />
  );
}

export function Flows() {
  const { view } = useApp();
  const s = view.summary;
  const label = (id: string) => view.devices.find((d) => d.id === id)?.label ?? id;
  return (
    <div className="stack">
      <div className="grid-2">
        <Card title={`Wyjątki (${s.exceptions})`}>
          <p className="caption">Przepływy poza polityką strefy dopuszczone tylko dla jednego urządzenia.</p>
          <FlowTable rows={view.exceptions} empty="Brak wyjątków." />
        </Card>
        <Card title={`Odrzucone (${s.rejected})`}>
          <p className="caption">Utrata funkcji zamiast drogi do Rdzenia.</p>
          <FlowTable rows={view.rejected} empty="Brak odrzuconych przepływów." />
        </Card>
      </div>

      <Card title={`Dane wrażliwe wychodzące z domu (${s.sensitive_out})`}>
        <p className="caption">Przepływy do chmury producenta z danymi wrażliwymi – segmentacja ich nie blokuje, chroni je tylko szyfrowanie (kryterium „enc”).</p>
        <Table rows={view.data_out} rowKey={(x, i) => `${x.device}-${i}`} empty="Brak danych wrażliwych wysyłanych do chmury."
          columns={[
            { header: "Urządzenie", cell: (x) => <DeviceLink id={x.device} /> },
            { header: "Strefa", cell: (x) => <ZoneBadge code={x.zone} short /> },
            { header: "Przepływ", cell: (x) => x.flow },
            { header: "Dane wrażliwe", cell: (x) => x.data.map((k) => <span key={k} className="data-tag sensitive">{view.data_categories[k]?.label ?? k}</span>) },
            { header: "Szyfrowanie", cell: (x) => x.enc ?? "—" },
            { header: "Ocena", cell: (x) => x.weak_channel ? <span className="mark mark-weak">słaby kanał (F5)</span> : <span className="muted">w porządku</span> },
          ]} />
      </Card>

      <div className="grid-2">
        <Card title={`Ścieżki ataku po segmentacji (${s.pairs} + ${s.core_reach} do Rdzenia)`}>
          <PathsTable paths={view.paths.segmented} />
        </Card>
        <Card title={`Płaska sieć (${s.pairs_flat} + ${s.core_reach_flat} do Rdzenia)`}>
          <PathsTable paths={view.paths.flat} flat />
        </Card>
      </div>
      <p className="caption">Ścieżka ataku: słabe urządzenie → cenny cel w tej samej strefie, albo słabe urządzenie → Rdzeń przez wyjątek do NAS. {view.paths.segmented.core_reach.length > 0 && `Droga do Rdzenia: ${view.paths.segmented.core_reach.map(label).join(", ")}.`}</p>

      <details className="card details">
        <summary>Reguły przydziału R0–R7 i przepływów F1–F7</summary>
        <div className="grid-2">
          <dl className="rules">{Object.entries(view.rules).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <dl className="rules">{Object.entries(view.flow_rules).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
      </details>
    </div>
  );
}
