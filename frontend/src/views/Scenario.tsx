import { useRef, useState } from 'react';
import { Check, Download, Plus, Trash2, Upload } from 'lucide-react';
import { Badge, Button, Card, Field, PageHeader, SectionTitle } from '../components/ui';
import { ID_RE, plural } from '../lib/format';
import { editScenario, exportScenario, importScenarioFile, loadBuiltin, toast, useStore } from '../state/store';

export function ScenarioView() {
  return (
    <div>
      <PageHeader title="Scenariusz"
        lead="Konfiguracja domu: punkt wyjścia (scenariusz wbudowany), nazwa, pomieszczenia i pliki. Urządzenia edytujesz na stronie „Urządzenia”." />
      <Builtins />
      <div className="mt-8 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Rooms />
        <Files />
      </div>
    </div>
  );
}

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
                <code>{s.id}</code> · {s.rooms} {plural(s.rooms, 'pomieszczenie', 'pomieszczenia', 'pomieszczeń')} · {s.devices} urządzeń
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
              <code className="hidden text-[12px] text-muted sm:inline">{k}</code>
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
