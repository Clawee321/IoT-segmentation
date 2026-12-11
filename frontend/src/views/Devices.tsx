import { useMemo, useState } from 'react';
import { LayoutGrid, Plus, Search, Table2 } from 'lucide-react';
import { Button, Card, Field, PageHeader, Segmented, Select, cx } from '../components/ui';
import { ZoneBadge, useZoneLabel, zoneClass } from '../components/domain';
import { ID_RE, label, num, plural, signed, val } from '../lib/format';
import { useStaleClass, useZonesShown } from '../state/hooks';
import { openDevice, useRoute } from '../state/route';
import { editScenario, toast, useStore } from '../state/store';

type Mode = 'tabela' | 'plan';

export function Devices() {
  const [mode, setMode] = useState<Mode>('tabela');
  const [q, setQ] = useState('');
  const [zone, setZone] = useState('');
  const [adding, setAdding] = useState(false);
  const zl = useZoneLabel();
  const zones = useZonesShown();

  return (
    <div>
      <PageHeader title="Urządzenia"
        lead="Ocena każdego urządzenia i jego strefa. Kliknij urządzenie, żeby zobaczyć uzasadnienie albo zmienić konfigurację (archetyp, pomieszczenie, dostęp zdalny, stan egzemplarza)."
        actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(a => !a)}>Dodaj urządzenie</Button>} />
      {adding && <AddDevice onDone={() => setAdding(false)} />}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented ariaLabel="Widok urządzeń" value={mode} onChange={setMode} options={[
          { value: 'tabela', label: <><Table2 size={15} />Tabela</> },
          { value: 'plan', label: <><LayoutGrid size={15} />Plan domu</> },
        ]} />
        <div className="relative min-w-48 flex-1 sm:max-w-72">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj urządzenia lub pomieszczenia"
            aria-label="Szukaj urządzenia" className="field-input pl-8" />
        </div>
        <div className="w-48">
          <Select ariaLabel="Filtr strefy" value={zone} onChange={setZone}
            options={[{ value: '', label: 'Wszystkie strefy' }, ...zones.map(z => ({ value: z, label: zl(z) }))]} />
        </div>
      </div>
      {mode === 'tabela' ? <DeviceTable q={q} zone={zone} /> : <HousePlan q={q} zone={zone} />}
    </div>
  );
}

function useFilter(q: string, zone: string) {
  const scn = useStore(s => s.scn);
  const res = useStore(s => s.res);
  const archetypes = useStore(s => s.archetypes);
  return useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (id: string) => {
      const d = scn.devices.find(x => x.id === id);
      if (!d) return false;
      const z = res?.devices.find(x => x.id === id)?.zone;
      if (zone && z !== zone) return false;
      if (!needle) return true;
      return [label(d.id), scn.rooms[d.room] ?? '', archetypes[d.archetype]?.name ?? ''].some(t => t.toLowerCase().includes(needle));
    };
  }, [q, zone, scn, res, archetypes]);
}

function DeviceTable({ q, zone }: { q: string; zone: string }) {
  const res = useStore(s => s.res);
  const rooms = useStore(s => s.scn.rooms);
  const archetypes = useStore(s => s.archetypes);
  const snap = useStore(s => s.snap);
  const deep = useStore(s => s.deep);
  const route = useRoute();
  const stale = useStaleClass();
  const keep = useFilter(q, zone);
  if (!res) return <Card><p className="text-muted">Liczenie wyniku…</p></Card>;

  const iot = res.devices.filter(d => !d.core && keep(d.id)).sort((a, b) => (b.r ?? 0) - (a.r ?? 0));
  const core = res.devices.filter(d => d.core && keep(d.id));
  const expl = res.explanations;

  return (
    <div className={stale}>
      <Card pad={false}>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Urządzenie</th><th>Pomieszczenie</th><th>Strefa</th>
                <th className="n" title="Zaufanie z rubryki (0–10)">Z</th>
                <th className="n" title="Konsekwencje przejęcia – punkty funkcji">K</th>
                <th className="n" title="Ekspozycja – sposób dostępu zdalnego">E</th>
                <th className="n" title="Ryzyko efektywne: sieć płaska → po segmentacji">R efekt.</th>
                <th className="n">Wyjątki</th>
                <th title="Pewność oceny: udział atrybutów sprawdzonych lub deklarowanych">Pewność</th>
                {deep && <th title="Czy strefa zmienia się przy Z ± 1">Wrażliwość ±1</th>}
                {snap && <th className="n">Wzgl. wariantu A</th>}
              </tr>
            </thead>
            <tbody>
              {iot.map(d => {
                const x = expl[d.id];
                const a = snap?.per[d.id];
                return (
                  <tr key={d.id} className="clickable" aria-selected={route.device === d.id} onClick={() => openDevice(d.id)}>
                    <td>
                      <button type="button" className="text-left font-medium hover:underline" onClick={e => { e.stopPropagation(); openDevice(d.id); }}>{label(d.id)}</button>
                      <span className="block text-[12px] text-muted">{archetypes[d.archetype]?.name ?? d.archetype}</span>
                    </td>
                    <td className="text-muted">{rooms[d.room] ?? d.room}</td>
                    <td><ZoneBadge zone={d.zone} size="sm" />{d.zigbee && <span className="ml-1.5 text-[12px] text-muted">przez hub</span>}</td>
                    <td className="n">{num(d.Z)}</td>
                    <td className="n">{d.K}</td>
                    <td className="n">{num(d.E, 2)}</td>
                    <td className="n"><span className="text-muted">{num(d.flat?.r)} → </span><b>{num(d.r)}</b></td>
                    <td className="n">{d.exceptions?.length ? <b className="text-warn">{d.exceptions.length}</b> : <span className="text-muted">0</span>}</td>
                    <td className="text-[13px]">{x && !x.core ? x.confidence_label : num(d.confidence, 2)}</td>
                    {deep && <td className="text-[12.5px] text-muted">{d.sensitivity ?? (d.zigbee ? 'jak hub' : 'stabilna')}</td>}
                    {snap && (
                      <td className="n text-[13px]">
                        {a ? <>{a.zone !== d.zone && <span className="font-medium">{a.zone} → {d.zone} · </span>}{signed((d.r ?? 0) - a.r)}</> : <span className="text-muted">nowe</span>}
                      </td>
                    )}
                  </tr>
                );
              })}
              {core.map(d => (
                <tr key={d.id} className="clickable" aria-selected={route.device === d.id} onClick={() => openDevice(d.id)}>
                  <td>
                    <span className="font-medium">{label(d.id)}</span>
                    <span className="block text-[12px] text-muted">{archetypes[d.archetype]?.name ?? d.archetype}</span>
                  </td>
                  <td className="text-muted">{rooms[d.room] ?? d.room}</td>
                  <td><ZoneBadge zone={d.zone} size="sm" /></td>
                  <td colSpan={6 + (deep ? 1 : 0) + (snap ? 1 : 0)} className="text-[13px] text-muted">
                    zasób Rdzenia – cel ochrony, nie jest oceniany ani przenoszony
                  </td>
                </tr>
              ))}
              {!iot.length && !core.length && <tr><td colSpan={11} className="py-6 text-center text-muted">Brak urządzeń spełniających filtr.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      <Legend />
    </div>
  );
}

function Legend() {
  const m = useStore(s => s.rubric!.model);
  const v = (x: { value: number }) => val(x.value);
  return (
    <details className="mt-4 rounded-xl border border-line bg-surface px-5 py-3 text-[13px]">
      <summary className="cursor-pointer font-medium">Jak czytać kolumny</summary>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-muted sm:grid-cols-[auto_1fr]">
        <dt className="font-semibold text-ink">Z</dt><dd>zaufanie z rubryki: średnia ważona punktów 6 kryteriów (0–10, więcej = lepiej)</dd>
        <dt className="font-semibold text-ink">K</dt><dd>konsekwencje przejęcia: największa liczba punktów funkcji urządzenia (np. kamera, zamek)</dd>
        <dt className="font-semibold text-ink">E</dt><dd>ekspozycja z konfiguracji: chmura {v(m.exposure.cloud)} · VPN {v(m.exposure.vpn)} · brak dostępu zdalnego {v(m.exposure.none)} · Zigbee {v(m.exposure.zigbee)}</dd>
        <dt className="font-semibold text-ink">R</dt><dd>ryzyko własne: R = (10 − Z)·({v(m.risk_base)} + {v(m.risk_k_slope)}·K)</dd>
        <dt className="font-semibold text-ink">I</dt><dd>wpływ na otoczenie: min({v(m.impact_cap)}; ΣK osiągalnych / {v(m.impact_k_divisor)} + {v(m.impact_core_bonus)}, jeśli osiągalny Rdzeń)</dd>
        <dt className="font-semibold text-ink">R efekt.</dt><dd>R·E·(1 + I) – w sieci płaskiej i po przydziale do stref</dd>
      </dl>
      <p className="mt-3 text-muted">Współczynniki są oznaczone jako ZAŁOŻENIE – do kalibracji (docs/model.md §9). Wartości liczy silnik; ten opis tylko je przedstawia.</p>
    </details>
  );
}

function HousePlan({ q, zone }: { q: string; zone: string }) {
  const scn = useStore(s => s.scn);
  const res = useStore(s => s.res);
  const archetypes = useStore(s => s.archetypes);
  const route = useRoute();
  const stale = useStaleClass();
  const keep = useFilter(q, zone);
  return (
    <div className={stale}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(scn.rooms).map(([key, name]) => {
          const ds = scn.devices.filter(d => d.room === key && keep(d.id));
          return (
            <Card key={key} title={name} subtitle={`${ds.length} ${plural(ds.length, 'urządzenie', 'urządzenia', 'urządzeń')}`}>
              {ds.length === 0 && <p className="text-[13px] text-muted">brak urządzeń</p>}
              <ul className="flex flex-wrap gap-2">
                {ds.map(d => {
                  const z = res?.devices.find(r => r.id === d.id)?.zone ?? null;
                  const zb = archetypes[d.archetype]?.connectivity === 'zigbee';
                  return (
                    <li key={d.id}>
                      <button type="button" onClick={() => openDevice(d.id)} aria-pressed={route.device === d.id}
                        title={`${archetypes[d.archetype]?.name ?? d.archetype}${zb ? ' – Zigbee, dziedziczy strefę huba' : ''}`}
                        className={cx(zoneClass(z), 'flex items-center gap-2 rounded-lg border bg-surface py-1.5 pr-2.5 pl-2 text-[13px] hover:bg-surface-2',
                          zb ? 'border-dashed border-muted/60' : 'border-line', route.device === d.id && 'ring-2 ring-accent')}>
                        <span aria-hidden className="h-6 w-1 rounded-full bg-(--z)" />
                        <span className="font-medium">{label(d.id)}</span>
                        <span className="text-[12px] text-muted">{z ?? '…'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          );
        })}
      </div>
      <p className="mt-3 text-[12.5px] text-muted">Pasek i kod przy nazwie = przydzielona strefa. Ramka przerywana: urządzenie Zigbee bez adresu IP – dziedziczy strefę huba.</p>
    </div>
  );
}

function AddDevice({ onDone }: { onDone: () => void }) {
  const archetypes = useStore(s => s.archetypes);
  const rooms = useStore(s => s.scn.rooms);
  const devices = useStore(s => s.scn.devices);
  const [arch, setArch] = useState(Object.keys(archetypes)[0] ?? '');
  const [room, setRoom] = useState(Object.keys(rooms)[0] ?? '');
  const [id, setId] = useState('');

  const add = () => {
    let newId = id.trim().replace(/\s+/g, '_');
    if (!newId) {
      let i = 1;
      while (devices.some(d => d.id === `${arch}_${i}`)) i++;
      newId = `${arch}_${i}`;
    }
    if (!ID_RE.test(newId)) return toast('Identyfikator: litery, cyfry, „_” lub „-” (do 40 znaków).', 'error');
    if (devices.some(d => d.id === newId)) return toast(`Urządzenie „${newId}” już istnieje.`, 'error');
    if (!rooms[room]) return toast('Najpierw dodaj pomieszczenie (strona „Scenariusz”).', 'error');
    editScenario(s => { s.devices.push({ id: newId, archetype: arch, room, remote: 'relay' }); });
    onDone();
    openDevice(newId);
  };

  return (
    <Card className="mb-5" title="Nowe urządzenie" subtitle="Urządzenie to archetyp (klasa urządzeń), nie konkretny produkt. Szczegóły ustawisz po dodaniu.">
      <form className="grid gap-4 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-end" onSubmit={e => { e.preventDefault(); add(); }}>
        <Field label="Archetyp">
          <Select value={arch} onChange={setArch} options={Object.values(archetypes).map(a => ({ value: a.key, label: a.name, group: a.core ? 'Zasoby Rdzenia' : 'Urządzenia IoT' }))} />
        </Field>
        <Field label="Pomieszczenie">
          <Select value={room} onChange={setRoom} options={Object.entries(rooms).map(([k, n]) => ({ value: k, label: n }))} />
        </Field>
        <Field label="Identyfikator (opcjonalnie)">
          <input className="field-input" value={id} maxLength={40} placeholder="np. zarowka_balkon" onChange={e => setId(e.target.value)} />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" variant="primary">Dodaj</Button>
          <Button variant="ghost" onClick={onDone}>Anuluj</Button>
        </div>
      </form>
    </Card>
  );
}
