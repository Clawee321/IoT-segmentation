/* Panel urządzenia (otwierany z dowolnej strony): uzasadnienie oceny i strefy oraz edycja konfiguracji. */
import { useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import type { DeviceExplanation, Remote } from '../api/types';
import { Alert, Badge, Button, Checkbox, Drawer, Field, Segmented, Select, cx } from '../components/ui';
import { FlowStatusBadge, ProvenanceBadge, ZoneBadge, useZoneLabel } from '../components/domain';
import { label, num, plural, val } from '../lib/format';
import { useDeviceResult, useExplanation, useStaleClass } from '../state/hooks';
import { openDevice, useRoute } from '../state/route';
import { editScenario, useStore } from '../state/store';

type Tab = 'why' | 'config';

export function DevicePanel() {
  const { device } = useRoute();
  const cfg = useStore(s => (device ? s.scn.devices.find(d => d.id === device) ?? null : null));
  const archetypes = useStore(s => s.archetypes);
  const rooms = useStore(s => s.scn.rooms);
  const r = useDeviceResult(device);
  const [tab, setTab] = useState<Tab>('why');
  const close = () => openDevice(null);

  if (!device || !cfg) return null;
  const a = archetypes[cfg.archetype];
  return (
    <Drawer open onClose={close} label={`Urządzenie ${label(device)}`}
      title={
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{label(device)}</h2>
            <ZoneBadge zone={r?.zone} />
          </div>
          <p className="mt-0.5 text-[13px] text-muted">{a?.name ?? cfg.archetype} · {rooms[cfg.room] ?? cfg.room}</p>
          <div className="mt-3">
            <Segmented ariaLabel="Zawartość panelu" value={tab} onChange={setTab} options={[
              { value: 'why', label: 'Dlaczego ta strefa' }, { value: 'config', label: 'Konfiguracja' },
            ]} />
          </div>
        </div>
      }>
      {tab === 'why' ? <Why id={device} /> : <Config id={device} />}
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Uzasadnienie
// ---------------------------------------------------------------------------

function Step({ n, title, value, children }: { n: number; title: string; value?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line px-5 py-5 last:border-b-0">
      <header className="mb-3 flex items-baseline gap-3">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-3 text-[12px] font-semibold">{n}</span>
        <h3 className="flex-1 font-semibold">{title}</h3>
        {value && <span className="text-[15px] font-semibold num">{value}</span>}
      </header>
      <div className="pl-9 text-sm">{children}</div>
    </section>
  );
}

function Why({ id }: { id: string }) {
  const x = useExplanation(id);
  const stale = useStaleClass();
  const errors = useStore(s => s.errors);
  if (!x) return <p className="p-5 text-sm text-muted">{errors ? 'Brak wyniku – konfiguracja została odrzucona.' : 'Liczenie wyniku…'}</p>;
  if (x.core) {
    return (
      <div className={cx('p-5 text-sm', stale)}>
        <p>To zasób Rdzenia ({x.archetype}) – cel, który segmentacja chroni. Nie jest oceniany ani przenoszony między strefami.</p>
        <p className="mt-3">
          Drogę do Rdzenia ma teraz <b>{x.iot_with_core_reach}</b> {plural(x.iot_with_core_reach, 'urządzenie', 'urządzenia', 'urządzeń')} IoT.
        </p>
      </div>
    );
  }
  return <div className={stale}><ZoneStep x={x} /><TrustStep x={x} /><RiskStep x={x} /><FlowsStep x={x} /></div>;
}

function ZoneStep({ x }: { x: DeviceExplanation }) {
  const zl = useZoneLabel();
  const best = x.alternatives.find(a => a.chosen);
  return (
    <Step n={1} title="Wybór strefy">
      {x.zone_inherited_from_hub && (
        <p className="mb-3">Urządzenie Zigbee nie ma adresu IP – działa w strefie swojego huba. Tabela pokazuje strefy możliwe dla huba.</p>
      )}
      <p className="mb-3">
        Solver porównał strefy i wybrał <b>{zl(x.zone)}</b>{best ? <>, bo daje najmniejszą wartość funkcji celu J dla całego domu ({num(best.J, 2)})</> : null}.
        Ocena zależy od całego systemu – przeniesienie urządzenia zmienia ryzyko także innych urządzeń.
      </p>
      {x.alternatives.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="table">
            <thead><tr><th>Strefa</th><th className="n">Ryzyko łączne</th><th className="n">Wyjątki</th><th className="n">J</th></tr></thead>
            <tbody>
              {x.alternatives.map(a => (
                <tr key={a.zone} aria-selected={a.chosen}>
                  <td><ZoneBadge zone={a.zone} size="sm" />{a.chosen && <span className="ml-2 text-[12px] font-medium">wybrana</span>}</td>
                  <td className="n">{num(a.risk)}</td><td className="n">{a.exceptions}</td><td className="n"><b>{num(a.J, 2)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {x.s1_blocked_by.length > 0 && (
        <p className="mt-3 text-[13px]">
          Strefa S1 jest niedostępna: wymaga Z ≥ {val(x.s1_gate)}, a tego progu nie spełnia: {x.s1_blocked_by.map(label).join(', ')}.
        </p>
      )}
      {x.sensitivity && <p className="mt-3 text-[13px]">Wrażliwość na Z ± 1: {x.sensitivity}.</p>}
    </Step>
  );
}

function TrustStep({ x }: { x: DeviceExplanation }) {
  return (
    <Step n={2} title="Zaufanie Z" value={<>{num(x.Z, 2)} <span className="text-[12.5px] font-normal text-muted">/ 10</span></>}>
      <p className="mb-3 text-muted">
        Średnia ważona punktów kryteriów (ETSI EN 303 645). Pewność oceny: <b className="text-ink">{x.confidence_label}</b>.
        Wartość „nieznane” liczy się jako najgorszy poziom skali.
      </p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {x.criteria.map(c => (
          <li key={c.criterion}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start gap-3 px-3 py-2.5 hover:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-muted">{c.criterion}</span>
                  <span className="block font-medium">{c.effective}</span>
                  {c.effective !== c.value && <span className="block text-[12px] text-muted">archetyp: {c.value}</span>}
                </span>
                <span className="flex flex-col items-end gap-1">
                  <ProvenanceBadge p={c.provenance} />
                  <span className="text-[12px] text-muted num">{num(c.points)} pkt × {val(c.weight)}</span>
                </span>
              </summary>
              <div className="space-y-1.5 bg-surface-2 px-3 py-2.5 text-[12.5px]">
                <p><span className="text-muted">Źródło: </span>{c.source}</p>
                {c.level_note && <p><span className="text-muted">Poziom: </span>{c.level_note}</p>}
                {c.attribute_note && <p><span className="text-muted">Atrybut: </span>{c.attribute_note}</p>}
                {c.refs.length > 0 && <p><span className="text-muted">Zob. też: </span>{c.refs.join('; ')}</p>}
              </div>
            </details>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] text-muted">Rozwiń kryterium, żeby zobaczyć źródło i uzasadnienie.</p>
    </Step>
  );
}

function RiskStep({ x }: { x: DeviceExplanation }) {
  const paths = Object.entries(x.core_paths || {});
  const Row = ({ k, v, children }: { k: string; v: string; children: ReactNode }) => (
    <div className="grid grid-cols-[88px_56px_1fr] gap-3 py-1.5">
      <dt className="font-medium">{k}</dt><dd className="text-right num">{v}</dd><dd className="text-muted">{children}</dd>
    </div>
  );
  return (
    <Step n={3} title="Ryzyko efektywne" value={num(x.r, 2)}>
      <dl className="divide-y divide-line">
        <Row k="K" v={String(x.K)}>konsekwencje przejęcia: {x.capabilities.join(', ')}</Row>
        <Row k="E" v={num(x.E, 2)}>ekspozycja: {x.E_reason}</Row>
        <Row k="R" v={num(x.R, 2)}>ryzyko własne (z Z i K)</Row>
        <Row k="I" v={num(x.I, 2)}>
          wpływ na otoczenie – osiągalne w strefie: {x.reachable.length ? x.reachable.map(label).join(', ') : 'brak'}
          {paths.length > 0 && <><br /><b className="text-ink">Droga do Rdzenia:</b> {paths.map(([k, v]) => `${label(k)} (${v})`).join('; ')}</>}
        </Row>
        <Row k="R efekt." v={num(x.r, 2)}>R · E · (1 + I)</Row>
      </dl>
    </Step>
  );
}

function FlowsStep({ x }: { x: DeviceExplanation }) {
  return (
    <Step n={4} title="Przepływy urządzenia">
      {x.flows.length === 0 ? <p className="text-muted">brak</p> : (
        <ul className="space-y-2">
          {x.flows.map((f, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2">
              <span>{f.label} <span className="text-[12px] text-muted">({f.port})</span></span>
              <FlowStatusBadge status={f.status} full />
            </li>
          ))}
        </ul>
      )}
    </Step>
  );
}

// ---------------------------------------------------------------------------
// Konfiguracja
// ---------------------------------------------------------------------------

const REMOTE: { value: Remote; label: string }[] = [
  { value: 'relay', label: 'przez chmurę producenta' },
  { value: 'vpn', label: 'tylko przez VPN domowy' },
  { value: 'none', label: 'wyłączony' },
];

function Config({ id }: { id: string }) {
  const d = useStore(s => s.scn.devices.find(x => x.id === id))!;
  const archetypes = useStore(s => s.archetypes);
  const rooms = useStore(s => s.scn.rooms);
  const criteria = useStore(s => s.rubric!.criteria);
  const a = archetypes[d.archetype];
  const zigbee = a?.connectivity === 'zigbee';
  const ov = d.overrides || {};
  const nOv = Object.keys(ov).length;

  const update = (fn: (dev: typeof d) => void) => editScenario(s => {
    const dev = s.devices.find(x => x.id === id);
    if (dev) fn(dev);
  });

  const setArchetype = (key: string) => update(dev => {
    dev.archetype = key;
    delete dev.overrides;
    const na = archetypes[key];
    if (!na?.local_control) delete dev.local;
    if (!na?.nas_capable) delete dev.nas;
  });

  const setOverride = (k: string, v: string) => update(dev => {
    const o = { ...(dev.overrides || {}) };
    if (v) o[k] = v; else delete o[k];
    if (Object.keys(o).length) dev.overrides = o; else delete dev.overrides;
  });

  const remove = () => {
    openDevice(null);
    editScenario(s => { s.devices = s.devices.filter(x => x.id !== id); });
  };

  let remote: ReactNode;
  if (a?.core || zigbee) remote = <p className="text-sm text-muted">nie dotyczy{zigbee ? ' – urządzenie Zigbee łączy się tylko z hubem' : ''}</p>;
  else if (a?.cloud === 'only') remote = <p className="text-sm text-muted">zawsze przez chmurę producenta (archetyp działa tylko z chmurą)</p>;
  else remote = <Select value={d.remote ?? 'relay'} onChange={v => update(dev => { dev.remote = v; })} options={REMOTE} />;

  return (
    <div className="space-y-6 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Archetyp" hint="Zmiana archetypu kasuje nadpisania stanu egzemplarza.">
          <Select value={d.archetype} onChange={setArchetype}
            options={Object.values(archetypes).map(x => ({ value: x.key, label: x.name, group: x.core ? 'Zasoby Rdzenia' : 'Urządzenia IoT' }))} />
        </Field>
        <Field label="Pomieszczenie">
          <Select value={d.room} onChange={v => update(dev => { dev.room = v; })} options={Object.entries(rooms).map(([k, n]) => ({ value: k, label: n }))} />
        </Field>
      </div>
      <div>
        <p className="mb-1.5 text-[13px] font-medium">Dostęp zdalny</p>
        {remote}
      </div>
      {(a?.local_control || a?.nas_capable) && (
        <div className="space-y-3">
          {a.local_control && (
            <Checkbox checked={!!d.local} onChange={v => update(dev => { if (v) dev.local = true; else delete dev.local; })}
              hint="Sterowanie i podgląd z sieci domowej bez chmury">Sterowanie lokalne w LAN</Checkbox>
          )}
          {a.nas_capable && (
            <Checkbox checked={!!d.nas} onChange={v => update(dev => { if (v) dev.nas = true; else delete dev.nas; })}>
              {a.capabilities.includes('video') ? 'Zapis nagrań na NAS' : 'Odtwarzanie z NAS'}
            </Checkbox>
          )}
        </div>
      )}
      {a?.core ? (
        <Alert tone="info">Zasób Rdzenia nie jest oceniany ani przenoszony – to cel ochrony.</Alert>
      ) : (
        <section>
          <div className="mb-1 flex items-center gap-2">
            <h3 className="font-semibold">Stan tego egzemplarza</h3>
            {nOv > 0 && <Badge tone="good">{nOv} {plural(nOv, 'nadpisanie', 'nadpisania', 'nadpisań')}</Badge>}
          </div>
          <p className="mb-3 text-[13px] text-muted">
            Gdy egzemplarz został sprawdzony pomiarem (grupy testów ETSI TS 103 701), ustaw poziom kryterium – zastąpi wartość
            archetypu i dostanie proweniencję „sprawdzone”.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(criteria).map(([k, c]) => {
              const at = a?.attributes[k];
              const base = at
                ? at.provenance === 'unknown' ? `nieznane → ${c.levels[c.worst]?.label}` : c.levels[at.value]?.label ?? at.value
                : '?';
              return (
                <Field key={k} label={c.label}>
                  <Select value={ov[k] ?? ''} onChange={v => setOverride(k, v)} options={[
                    { value: '', label: `jak archetyp: ${base}` },
                    ...Object.entries(c.levels).map(([lk, lv]) => ({ value: lk, label: `${lv.label} – sprawdzone` })),
                  ]} />
                </Field>
              );
            })}
          </div>
        </section>
      )}
      <div className="border-t border-line pt-4">
        <Button variant="danger" icon={<Trash2 size={15} />} onClick={remove}>Usuń urządzenie</Button>
        <p className="mt-2 text-[12.5px] text-muted">Każdą zmianę można wycofać przyciskiem „Cofnij” u góry strony.</p>
      </div>
    </div>
  );
}
