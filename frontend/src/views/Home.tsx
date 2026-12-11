/* Widok „Dom”: konfiguracja domu – scenariusz wbudowany, urządzenia (z szybką edycją), pomieszczenia i pliki.
 * Kolumna „Strefa” pokazuje wynik z API dla bieżącej konfiguracji. */
import { useRef, useState } from 'react';
import { Check, Download, Plus, Trash2, Upload } from 'lucide-react';
import type { DeviceConfig, Remote } from '../api/types';
import { Badge, Button, Card, Field, PageHeader, SectionTitle, Select } from '../components/ui';
import { ZoneBadge } from '../components/domain';
import { ID_RE, label, plural } from '../lib/format';
import { useStaleClass } from '../state/hooks';
import { openDevice, useRoute } from '../state/route';
import { editScenario, exportScenario, importScenarioFile, loadBuiltin, toast, useStore } from '../state/store';

export const REMOTE: { value: Remote; label: string }[] = [
  { value: 'relay', label: 'przez chmurę' },
  { value: 'vpn', label: 'przez VPN' },
  { value: 'none', label: 'brak' },
];

export function Home() {
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <PageHeader title="Dom"
        lead="Konfiguracja analizowanego domu. Każda zmiana od razu przelicza wynik. Najważniejsze dla przydziału są dostęp zdalny (czy urządzenie potrzebuje chmury) i zapis na NAS."
        actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(a => !a)}>Dodaj urządzenie</Button>} />
      {adding && <AddDevice onDone={() => setAdding(false)} />}
      <DeviceTable />
      <Builtins />
      <div className="mt-8 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Rooms />
        <Files />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Urządzenia
// ---------------------------------------------------------------------------

function DeviceTable() {
  const devices = useStore(s => s.scn.devices);
  const rooms = useStore(s => s.scn.rooms);
  const archetypes = useStore(s => s.archetypes);
  const res = useStore(s => s.res);
  const route = useRoute();
  const stale = useStaleClass();

  const update = (id: string, fn: (d: DeviceConfig) => void) => editScenario(s => {
    const d = s.devices.find(x => x.id === id);
    if (d) fn(d);
  });

  return (
    <Card pad={false}>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Urządzenie</th><th>Pomieszczenie</th>
              <th title="Dostęp zdalny przez chmurę producenta oznacza, że urządzenie potrzebuje internetu">Dostęp zdalny</th>
              <th title="Zapis nagrań lub odtwarzanie z NAS w Rdzeniu – wymaga wyjątku do Rdzenia">NAS</th>
              <th>Strefa</th>
            </tr>
          </thead>
          <tbody>
            {devices.map(d => {
              const a = archetypes[d.archetype];
              const r = res?.devices.find(x => x.id === d.id);
              const zigbee = a?.connectivity === 'zigbee';
              return (
                <tr key={d.id} aria-selected={route.device === d.id}>
                  <td>
                    <button type="button" className="text-left font-medium hover:underline" onClick={() => openDevice(d.id)}>{label(d.id)}</button>
                    <span className="block text-[12px] text-muted">{a?.name ?? d.archetype}</span>
                  </td>
                  <td className="min-w-36">
                    <Select ariaLabel={`Pomieszczenie: ${label(d.id)}`} value={d.room} onChange={v => update(d.id, x => { x.room = v; })}
                      options={Object.entries(rooms).map(([k, n]) => ({ value: k, label: n }))} />
                  </td>
                  <td className="min-w-36">
                    {a?.core ? <span className="text-[13px] text-muted">zasób Rdzenia</span>
                      : zigbee ? <span className="text-[13px] text-muted">przez hub (Zigbee)</span>
                        : a?.cloud === 'only' ? <span className="text-[13px] text-muted">zawsze chmura</span>
                          : <Select ariaLabel={`Dostęp zdalny: ${label(d.id)}`} value={d.remote ?? 'relay'} options={REMOTE}
                            onChange={v => update(d.id, x => { x.remote = v; })} />}
                  </td>
                  <td>
                    {a?.nas_capable
                      ? <input type="checkbox" aria-label={`NAS: ${label(d.id)}`} checked={!!d.nas}
                        onChange={e => update(d.id, x => { if (e.target.checked) x.nas = true; else delete x.nas; })} />
                      : <span className="text-muted">–</span>}
                  </td>
                  <td className={stale}>{r ? <ZoneBadge zone={r.zone} size="sm" /> : <span className="text-muted">…</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-5 py-3 text-[12.5px] text-muted">
        Archetyp, sterowanie lokalne i stan egzemplarza (pomiary) zmienisz w panelu urządzenia – kliknij nazwę.
      </p>
    </Card>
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
    if (!rooms[room]) return toast('Najpierw dodaj pomieszczenie.', 'error');
    editScenario(s => { s.devices.push({ id: newId, archetype: arch, room, remote: 'relay' }); });
    onDone();
    openDevice(newId);
  };

  return (
    <Card className="mb-5" title="Nowe urządzenie" subtitle="Urządzenie to archetyp (klasa urządzeń), nie konkretny produkt.">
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

// ---------------------------------------------------------------------------
// Scenariusze, pomieszczenia, pliki
// ---------------------------------------------------------------------------

function Builtins() {
  const scenarios = useStore(s => s.scenarios);
  const baseId = useStore(s => s.baseId);
  const dirty = useStore(s => s.dirty);
  return (
    <>
      <SectionTitle hint="Wczytanie zastępuje bieżącą konfigurację – można to cofnąć.">Scenariusze wbudowane</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {scenarios.map(s => {
          const current = s.id === baseId;
          return (
            <div key={s.id} className="flex flex-col rounded-xl border border-line bg-surface px-4 py-3.5 aria-[current]:border-accent"
              aria-current={current || undefined}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium leading-snug">{s.name}</p>
                {current && <Badge tone="accent">{dirty ? 'bazowy, zmieniony' : 'wczytany'}</Badge>}
              </div>
              <p className="mt-1 text-[12.5px] text-muted">
                {s.rooms} {plural(s.rooms, 'pomieszczenie', 'pomieszczenia', 'pomieszczeń')} · {s.devices} urządzeń
                ({s.iot_devices} IoT) · sieci IoT: {s.settings.iot_networks ?? 3}
              </p>
              <div className="mt-3">
                <Button size="sm" variant={current && !dirty ? 'ghost' : 'secondary'} disabled={current && !dirty}
                  icon={current && !dirty ? <Check size={14} /> : undefined} onClick={() => void loadBuiltin(s.id)}>
                  {current && !dirty ? 'Wczytany' : current ? 'Przywróć oryginał' : 'Wczytaj'}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Rooms() {
  const scn = useStore(s => s.scn);
  const [key, setKey] = useState('');
  const [name, setName] = useState('');

  const add = () => {
    const k = key.trim();
    if (!ID_RE.test(k)) return toast('Klucz pomieszczenia: litery, cyfry, „_” lub „-” (do 40 znaków).', 'error');
    if (scn.rooms[k]) return toast(`Pomieszczenie „${k}” już istnieje.`, 'error');
    editScenario(s => { s.rooms[k] = name.trim() || k; });
    setKey(''); setName('');
  };

  return (
    <Card title="Nazwa i pomieszczenia">
      <Field label="Nazwa scenariusza">
        <NameInput />
      </Field>
      <h4 className="mt-5 mb-2 text-[13px] font-medium">Pomieszczenia ({Object.keys(scn.rooms).length})</h4>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {Object.entries(scn.rooms).map(([k, n]) => {
          const count = scn.devices.filter(d => d.room === k).length;
          return (
            <li key={k} className="flex items-center gap-3 px-3 py-2">
              <RoomName roomKey={k} name={n} />
              <span className="w-24 text-right text-[12.5px] text-muted">{count} {plural(count, 'urządzenie', 'urządzenia', 'urządzeń')}</span>
              <Button size="sm" variant="ghost" aria-label={`Usuń pomieszczenie ${n}`} disabled={count > 0}
                title={count ? 'Najpierw przenieś lub usuń urządzenia z tego pomieszczenia' : 'Usuń pomieszczenie'}
                onClick={() => editScenario(s => { delete s.rooms[k]; })}>
                <Trash2 size={15} />
              </Button>
            </li>
          );
        })}
      </ul>
      <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={e => { e.preventDefault(); add(); }}>
        <Field label="Klucz"><input className="field-input" value={key} maxLength={40} placeholder="np. balkon" onChange={e => setKey(e.target.value)} /></Field>
        <Field label="Nazwa"><input className="field-input" value={name} maxLength={60} placeholder="np. Balkon" onChange={e => setName(e.target.value)} /></Field>
        <Button type="submit" icon={<Plus size={15} />}>Dodaj</Button>
      </form>
    </Card>
  );
}

/** Pole tekstowe zapisujące zmianę dopiero po opuszczeniu pola lub Enter (jeden krok „Cofnij”).
 * Rodzic podaje `key={value}`, żeby pole przyjęło nową wartość po zmianie z zewnątrz (np. „Cofnij”). */
function CommitInput({ value, onCommit, ariaLabel }: { value: string; onCommit: (v: string) => void; ariaLabel?: string }) {
  const [v, setV] = useState(value);
  const commit = () => { if (v.trim() !== value) onCommit(v.trim()); };
  return (
    <input className="field-input" value={v} aria-label={ariaLabel} onChange={e => setV(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

function NameInput() {
  const name = useStore(s => s.scn.name ?? '');
  return <CommitInput key={name} value={name} onCommit={v => editScenario(s => { s.name = v || 'Scenariusz'; })} />;
}

function RoomName({ roomKey, name }: { roomKey: string; name: string }) {
  return (
    <div className="flex-1">
      <CommitInput key={name} value={name} ariaLabel={`Nazwa pomieszczenia ${roomKey}`} onCommit={v => editScenario(s => { s.rooms[roomKey] = v || roomKey; })} />
    </div>
  );
}

function Files() {
  const file = useRef<HTMLInputElement>(null);
  return (
    <Card title="Pliki scenariusza">
      <p className="text-sm text-muted">
        Eksport zapisuje konfigurację jako JSON – to także poprawny YAML, więc plik działa w CLI: <code>python -m engine plik.json</code>.
        Import przyjmuje pełny scenariusz (<code>rooms</code> + <code>devices</code>) i sprawdza go silnikiem przed wczytaniem.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button icon={<Download size={15} />} onClick={exportScenario}>Eksportuj scenariusz</Button>
        <Button icon={<Upload size={15} />} onClick={() => file.current?.click()}>Importuj z pliku</Button>
        <input ref={file} type="file" accept=".json,application/json" hidden
          onChange={e => { const f = e.target.files?.[0]; if (f) void importScenarioFile(f); e.target.value = ''; }} />
      </div>
      <p className="mt-4 text-[12.5px] text-muted">Bieżąca konfiguracja zapisuje się też automatycznie w przeglądarce.</p>
    </Card>
  );
}
