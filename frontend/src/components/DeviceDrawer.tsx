// Uzasadnienie urządzenia (Analysis.explain): strefa i reguła, ocena Z, przepływy F1–F7, ścieżki ataku.
import { useEffect } from "react";
import { useApp } from "../state";
import type { IotExplanation } from "../types";
import { f2, num } from "../lib/format";
import { Callout, DeviceLink, Marks, StatusChip, Table, ZoneBadge } from "./ui";

const PROVENANCE_HINT: Record<string, string> = {
  declared: "deklaracja producenta – niesprawdzona pomiarem",
  tested: "sprawdzone pomiarem egzemplarza (ETSI TS 103 701)",
  assumed: "hipoteza o klasie urządzeń – do sprawdzenia",
  unknown: "brak danych – silnik przyjmuje najgorszą wartość skali",
};

function Links({ ids }: { ids: string[] }) {
  return <>{ids.map((id, i) => <span key={id}>{i > 0 && ", "}<DeviceLink id={id} /></span>)}</>;
}

export function DeviceDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { view, go } = useApp();
  const ex = view.explanations[id];
  const row = view.devices.find((d) => d.id === id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside className="drawer" aria-label="Uzasadnienie urządzenia">
      <header className="drawer-head">
        <div>
          <div className="drawer-kicker">{ex ? `${ex.archetype} · ${ex.room}` : "Urządzenie"}</div>
          <h2>{ex?.label ?? id}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} title="Zamknij (Esc)" aria-label="Zamknij">✕</button>
      </header>
      {!ex || !row ? (
        <div className="drawer-body"><p className="empty">Tego urządzenia nie ma w bieżącej konfiguracji.</p></div>
      ) : (
        <div className="drawer-body">
          <div className="drawer-zone">
            <ZoneBadge code={ex.zone} />
            <span className="rule-tag" title={ex.rule_label}>{ex.rule}</span>
            <span className="muted">{ex.rule_label}</span>
          </div>
          <Callout kind="info"><strong>Dlaczego ta strefa: </strong>{ex.reason}</Callout>
          {ex.core ? (
            <>
              {ex.weak_with_core_reach.length > 0 && (
                <Callout kind="error">Słabe urządzenia z drogą do Rdzenia: <Links ids={ex.weak_with_core_reach} /></Callout>
              )}
              {ex.rejected_to_core.length > 0 && (
                <Callout kind="warn">Odrzucone przepływy do NAS: <Links ids={ex.rejected_to_core} /></Callout>
              )}
            </>
          ) : (
            <IotDetail ex={ex} />
          )}
          <button type="button" className="btn btn-ghost" onClick={() => go({ tab: "schemat", device: id })}>
            Pokaż na schemacie sieci →
          </button>
        </div>
      )}
    </aside>
  );
}

function IotDetail({ ex }: { ex: IotExplanation }) {
  const { view } = useApp();
  const lab = (i: string) => view.devices.find((d) => d.id === i)?.label ?? i;
  const provs = [...new Set(ex.criteria.map((c) => c.provenance))].sort();
  return (
    <>
      <div className="stats">
        <div className="stat" title={`Próg słabego urządzenia: Z < ${num(ex.s1_gate)}`}>
          <span className="stat-label">Ocena Z</span>
          <span className={`stat-value ${ex.Z < ex.s1_gate ? "bad" : ""}`}>{f2(ex.Z)}</span>
          <ZBar z={ex.Z} gate={ex.s1_gate} />
        </div>
        {ex.Z_used !== null && ex.weakest ? (
          <div className="stat" title={`Najsłabsze ogniwo huba: ${lab(ex.weakest)}`}>
            <span className="stat-label">Z do przydziału</span>
            <span className="stat-value">{f2(ex.Z_used)}</span>
            <span className="stat-note">najsłabsze ogniwo: {lab(ex.weakest)}</span>
          </div>
        ) : (
          <div className="stat" title="I – chmura producenta, L – ruch z Rdzenia, N – do NAS">
            <span className="stat-label">Przepływy</span>
            <span className="stat-value">{ex.profile.code || "—"}</span>
            <span className="stat-note">I chmura · L z Rdzenia · N do NAS</span>
          </div>
        )}
        <div className="stat">
          <span className="stat-label">Waga funkcji K</span>
          <span className="stat-value">{num(ex.K)}</span>
          <span className="stat-note">{ex.capabilities.join(", ") || "—"}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Stan</span>
          <span className="stat-value small">
            <Marks weak={ex.weak} blocked={ex.blocked.length > 0} valuable={ex.valuable} />
            {!ex.weak && !ex.valuable && ex.blocked.length === 0 && "w porządku"}
          </span>
        </div>
      </div>

      {ex.blocked.length > 0 && (
        <Callout kind="error"><strong>Niespełnione wymagania obowiązkowe EN 303 645: </strong>{ex.blocked.join("; ")}</Callout>
      )}
      {ex.near_gate && <Callout kind="warn">Z jest blisko progu – niewielka zmiana oceny zmieni strefę.</Callout>}
      {ex.fallback && (
        <Callout kind="warn">Reguła R7: wskazana strefa {ex.intended} jest niedostępna przy tej liczbie sieci IoT.</Callout>
      )}

      <h3>Ocena Z – kryteria ETSI EN 303 645</h3>
      <Table
        rows={ex.criteria}
        rowKey={(c) => c.criterion}
        columns={[
          { header: "Kryterium", cell: (c) => <span title={c.source}>{c.criterion}</span> },
          {
            header: "Wartość", cell: (c) => (
              <span title={c.attribute_note ?? c.level_note ?? undefined}>
                {c.value}{c.effective !== c.value && <span className="muted"> → {c.effective}</span>}
              </span>
            ),
          },
          { header: "Proweniencja", cell: (c) => <span className={`prov prov-${c.provenance}`} title={PROVENANCE_HINT[c.provenance]}>{c.provenance_label}</span> },
          { header: "Punkty", align: "right", cell: (c) => num(c.points) },
          { header: "Waga", align: "right", cell: (c) => num(c.weight) },
          { header: "Blokada", cell: (c) => c.violates ? <span className="mark mark-blocked">⛔ {c.violates}</span> : "" },
        ]}
      />
      <p className="caption">
        {provs.map((p) => `${p} – ${PROVENANCE_HINT[p]}`).join("; ")}. Wartość „→” – przyjęta do oceny. Źródło kryterium w podpowiedzi.
      </p>

      <h3>Przepływy danych (reguły F1–F7)</h3>
      <Table
        rows={ex.flows}
        rowKey={(f, i) => `${f.label}-${i}`}
        columns={[
          { header: "Przepływ", cell: (f) => <>{f.label}<div className="muted small">{f.port}</div></> },
          { header: "Decyzja", cell: (f) => <span title={f.rule_label}><StatusChip status={f.status} rule={f.rule} /></span> },
          {
            header: "Dane", cell: (f) => f.data.length
              ? f.data.map((d) => <span key={d.key} className={`data-tag ${d.sensitive ? "sensitive" : ""}`}>{d.label}</span>)
              : "—",
          },
          { header: "Powód", cell: (f) => <span className="small">{f.reason}</span> },
        ]}
      />
      {ex.sensitive_out?.weak_channel && (
        <Callout kind="warn">
          Dane wrażliwe ({ex.sensitive_out.data.map((d) => d.label).join(", ")}) opuszczają dom przy szyfrowaniu:{" "}
          <strong>{ex.sensitive_out.enc}</strong> (F5).
        </Callout>
      )}

      <h3>Ścieżki ataku po segmentacji</h3>
      <ul className="facts">
        {ex.attackers.length > 0 && (
          <li>Cenny cel osiągany przez: <Links ids={ex.attackers} /> (w płaskiej sieci: {ex.attackers_flat}).</li>
        )}
        {ex.attackers.length === 0 && ex.valuable && (
          <li className="ok">Cenny cel – po segmentacji nie osiąga go żadne słabe urządzenie (w płaskiej sieci: {ex.attackers_flat}).</li>
        )}
        {ex.targets.length > 0 && <li>Jako słabe urządzenie osiąga cenne cele: <Links ids={ex.targets} />.</li>}
        {ex.core_reach && <li className="bad">Ma drogę do Rdzenia.</li>}
        {!ex.core_reach && ex.core_reach_flat && <li className="ok">W płaskiej sieci miałoby drogę do Rdzenia – segmentacja ją odcina.</li>}
        {!ex.attackers.length && !ex.valuable && !ex.targets.length && !ex.core_reach && !ex.core_reach_flat && (
          <li>Brak ścieżek ataku z udziałem tego urządzenia.</li>
        )}
      </ul>
    </>
  );
}

export function ZBar({ z, gate }: { z: number | null; gate: number }) {
  if (z === null) return null;
  return (
    <span className="zbar" title={`Z ${f2(z)} / 10; próg ${num(gate)}`}>
      <span className={`zbar-fill ${z < gate ? "bad" : ""}`} style={{ width: `${(z / 10) * 100}%` }} />
      <span className="zbar-gate" style={{ left: `${(gate / 10) * 100}%` }} />
    </span>
  );
}
