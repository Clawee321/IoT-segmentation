/* Panel urządzenia (otwierany z dowolnej strony): uzasadnienie oceny i strefy oraz edycja konfiguracji. */
import { useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import type { DeviceExplanation, Remote } from '../api/types';
import { Alert, Badge, Button, Checkbox, Drawer, Field, Segmented, Select, cx } from '../components/ui';
import { DataTags, FlowStatusBadge, ProvenanceBadge, RuleBadge, ZoneBadge } from '../components/domain';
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
    const n = x.weak_with_core_reach.length;
    return (
      <div className={cx('p-5 text-sm', stale)}>
        <p>To zasób Rdzenia ({x.archetype}) – cel, który segmentacja chroni. Nie jest oceniany ani przenoszony między strefami.</p>
        {n > 0 && (
          <p className="mt-3">
            Przez wyjątki do NAS dociera tu {n} {plural(n, 'słabe urządzenie', 'słabe urządzenia', 'słabych urządzeń')}: {x.weak_with_core_reach.map(label).join(', ')}.
          </p>
        )}
        {x.rejected_to_core.length > 0 && (
          <p className="mt-3">
            Odrzucone przepływy do NAS (reguła F4): {x.rejected_to_core.map(label).join(', ')} – te urządzenia tracą funkcję,
            żeby słabe urządzenia z ich stref nie miały drogi do Rdzenia.
          </p>
        )}
      </div>
    );
  }
  return <div className={stale}><RuleStep x={x} /><TrustStep x={x} /><PathsStep x={x} /><FlowsStep x={x} /></div>;
}

function RuleStep({ x }: { x: DeviceExplanation }) {
  return (
    <Step n={1} title="Reguła przydziału" value={<RuleBadge rule={x.rule} />}>
      <p className="font-medium">{x.rule_label}</p>
      <p className="mt-1">{x.reason}.</p>
      {x.blocked_rule.length > 0 && (
        <ul className="mt-3 list-disc space-y-0.5 pl-5 text-[13px]">
          {x.blocked_rule.map(b => <li key={b}>{b}</li>)}
        </ul>
      )}
      {x.weakest && x.rule === 'R3' && (
        <p className="mt-3 text-[13px] text-muted">
          Hub sam spełnia wymagania obowiązkowe, ale nie spełnia ich urządzenie {label(x.weakest)} z jego sieci Zigbee – hub
          dziedziczy blokadę najsłabszego ogniwa. Wymiana tego urządzenia zmieni strefę całej sieci Zigbee.
        </p>
      )}
      {x.weakest && x.rule !== 'R3' && (
        <p className="mt-3 text-[13px] text-muted">
          Hub jest oceniany jak najsłabsze ogniwo swojej sieci Zigbee: własne Z = {num(x.Z, 2)}, ale decyduje Z = {num(x.Z_used, 2)}
          urządzenia {label(x.weakest)}. Wymiana albo aktualizacja tego urządzenia zmieni strefę całej sieci Zigbee.
        </p>
      )}
      {x.intended && (
        <p className="mt-3 text-[13px] text-muted">
          Reguły wskazały strefę {x.intended}, ale router nie ma dla niej sieci IoT – R7 wybrała najbliższą dostępną ({x.zone}).
        </p>
      )}
      {x.near_gate && (
        <p className="mt-3"><Badge tone="warn">blisko progu</Badge> <span className="text-[13px] text-muted">Z różni się od progu {val(x.s1_gate)} o mniej niż margines – pomiar egzemplarza może zmienić strefę.</span></p>
      )}
    </Step>
  );
}

function TrustStep({ x }: { x: DeviceExplanation }) {
  return (
    <Step n={2} title="Ocena bezpieczeństwa Z" value={<>{num(x.Z, 2)} <span className="text-[12.5px] font-normal text-muted">/ 10</span></>}>
      <p className="mb-3 text-muted">
        Średnia ważona punktów 6 kryteriów (ETSI EN 303 645). Wartość „nieznane” liczy się jako najgorszy poziom skali.
        {x.weak && x.Z < x.s1_gate ? <> Z jest poniżej progu {val(x.s1_gate)} – urządzenie uznajemy za <b className="text-bad">słabe</b> (prawdopodobny punkt wejścia).</> : null}
        {x.blocked.length > 0 ? <> Poziomy oznaczone „blokada” nie spełniają wymagania obowiązkowego normy – urządzenie jest <b className="text-bad">słabe</b> niezależnie od Z (reguła R3).</> : null}
      </p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {x.criteria.map(c => (
          <li key={c.criterion}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start gap-3 px-3 py-2.5 hover:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-muted">{c.criterion}</span>
                  <span className="block font-medium">
                    {c.effective}
                    {c.violates && <> <Badge tone="bad" title={`Wymaganie obowiązkowe EN 303 645 ${c.violates} niespełnione`}>blokada {c.violates}</Badge></>}
                  </span>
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

function PathsStep({ x }: { x: DeviceExplanation }) {
  return (
    <Step n={3} title="Ścieżki ataku">
      <p className="mb-2">
        K = {x.K} ({x.capabilities.join(', ')}){x.valuable ? <> – <b>cenny cel</b>.</> : ' – nie jest cennym celem.'}
      </p>
      {x.valuable && (
        <p className="mb-2">
          Słabe urządzenia, które go osiągają: <b>{x.attackers.length}</b> (w płaskiej sieci: {x.attackers_flat})
          {x.attackers.length > 0 && <span className="text-muted"> – {x.attackers.map(label).join(', ')}</span>}.
        </p>
      )}
      {x.weak && (
        <p className="mb-2">
          Jako słabe urządzenie osiąga cenne cele: {x.targets.length ? x.targets.map(label).join(', ') : 'żadnego'}
          {x.core_reach && <>, a także <b className="text-bad">Rdzeń</b> (przez wyjątek do NAS w swojej strefie)</>}.
          {!x.core_reach && x.core_reach_flat && <span className="text-muted"> W płaskiej sieci osiągałoby też Rdzeń.</span>}
        </p>
      )}
      {!x.valuable && !x.weak && <p className="text-muted">Urządzenie nie jest ani słabe, ani cennym celem – nie tworzy ścieżek ataku.</p>}
    </Step>
  );
}

const PROFILE_TEXT: [keyof DeviceExplanation['profile'], string][] = [
  ['internet', 'do chmury producenta'],
  ['from_core', 'z Rdzenia (sterowanie, casting, VPN)'],
  ['to_core', 'do NAS w Rdzeniu'],
];

function FlowsStep({ x }: { x: DeviceExplanation }) {
  const kinds = PROFILE_TEXT.filter(([k]) => x.profile[k]).map(([, t]) => t);
  return (
    <Step n={4} title="Przepływy danych" value={<span className="font-mono text-[13px]">{x.profile.code}</span>}>
      {!x.zigbee && (
        <p className="mb-3 text-muted">
          Profil przepływów: {kinds.length ? kinds.join(', ') : 'brak przepływów poza aktualizacjami'}.
          Od przepływu do chmury zależy reguła przydziału; każdy przepływ dostaje potem status w strefie urządzenia (F1–F7).
        </p>
      )}
      {x.flows.length === 0 ? <p className="text-muted">brak</p> : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {x.flows.map((f, i) => (
            <li key={i} className="px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{f.label} <span className="text-[12px] text-muted">({f.port})</span></span>
                <span className="inline-flex items-center gap-1.5"><RuleBadge rule={f.rule} /><FlowStatusBadge status={f.status} /></span>
              </div>
              <p className="mt-1 text-[12.5px] text-muted">{f.reason}</p>
              {f.data.length > 0 && <div className="mt-1.5"><DataTags keys={f.data.map(d => d.key)} /></div>}
            </li>
          ))}
        </ul>
      )}
      {x.sensitive_out && (
        <div className="mt-3">
          <Alert tone={x.sensitive_out.weak_channel ? 'warn' : 'info'} title="Dane wrażliwe opuszczają dom">
            Do chmury producenta trafiają: {x.sensitive_out.data.map(d => d.label).join(', ')}. Szyfrowanie: {x.sensitive_out.enc ?? '–'}.
            {x.sensitive_out.weak_channel
              ? ' Kanał jest słabiej chroniony niż najlepszy poziom skali – segmentacja tych danych nie chroni.'
              : ' Segmentacja nie blokuje tego przepływu – chroni go szyfrowanie.'}
          </Alert>
        </div>
      )}
    </Step>
  );
}

// ---------------------------------------------------------------------------
// Konfiguracja
// ---------------------------------------------------------------------------

const REMOTE: { value: Remote; label: string }[] = [
  { value: 'relay', label: 'przez chmurę producenta (potrzebuje internetu)' },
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
