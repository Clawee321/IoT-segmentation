import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight, BookOpen, Cpu, ExternalLink, House, LayoutDashboard, Menu, Pin, PinOff, SlidersHorizontal, Undo2, X,
} from 'lucide-react';
import {
  boot, clearSnapshot, dismissToast, ensureParams, setCompat, setSetting, takeSnapshot, undo, useStore,
} from './state/store';
import { href, useRoute, type Page } from './state/route';
import { Alert, Button, Checkbox, ErrorList, Select, Spinner, cx } from './components/ui';
import { DevicePanel } from './views/DevicePanel';
import { Overview } from './views/Overview';
import { Devices } from './views/Devices';
import { Flows } from './views/Flows';
import { Sensitivity } from './views/Sensitivity';
import { ModelView } from './views/Model';
import { ScenarioView } from './views/Scenario';
import { num } from './lib/format';

const NAV: { page: Page; label: string; icon: ReactNode; hint: string }[] = [
  { page: 'przeglad', label: 'Przegląd', icon: <LayoutDashboard size={18} />, hint: 'wynik segmentacji' },
  { page: 'urzadzenia', label: 'Urządzenia', icon: <Cpu size={18} />, hint: 'ocena, strefy, edycja' },
  { page: 'przeplywy', label: 'Przepływy i reguły', icon: <ArrowLeftRight size={18} />, hint: 'wyjątki, eksport' },
  { page: 'wrazliwosc', label: 'Wrażliwość', icon: <SlidersHorizontal size={18} />, hint: 'parametry modelu' },
  { page: 'model', label: 'Model oceny', icon: <BookOpen size={18} />, hint: 'rubryka, archetypy' },
  { page: 'scenariusz', label: 'Scenariusz', icon: <House size={18} />, hint: 'dom, pomieszczenia, pliki' },
];

export function App() {
  const bootState = useStore(s => s.boot);
  const bootError = useStore(s => s.bootError);
  const route = useRoute();
  const [menu, setMenu] = useState(false);

  useEffect(() => { void boot(); }, []);
  useEffect(() => { setMenu(false); }, [route.page]);
  useEffect(() => { if (bootState === 'ready' && route.page === 'wrazliwosc') void ensureParams(); }, [bootState, route.page]);

  if (bootState === 'loading') {
    return <div className="grid h-screen place-items-center text-muted"><span className="flex items-center gap-2"><Spinner />Wczytywanie danych frameworku…</span></div>;
  }
  if (bootState === 'error') {
    return (
      <div className="mx-auto mt-20 max-w-xl px-4">
        <Alert title="Nie udało się wczytać danych z API">
          <ErrorList errors={bootError} />
          <p className="mt-2 text-muted">Uruchom serwer: <code>.venv\Scripts\python.exe -m app</code> i otwórz http://127.0.0.1:8000/</p>
        </Alert>
      </div>
    );
  }

  const page = {
    przeglad: <Overview />, urzadzenia: <Devices />, przeplywy: <Flows />, wrazliwosc: <Sensitivity />,
    model: <ModelView />, scenariusz: <ScenarioView />,
  }[route.page];

  return (
    <div className="min-h-screen lg:pl-72">
      <aside className={cx(
        'fixed inset-y-0 left-0 z-30 flex w-72 flex-col overflow-y-auto border-r border-line bg-surface transition-transform',
        menu ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0',
      )}>
        <Sidebar current={route.page} onClose={() => setMenu(false)} />
      </aside>
      {menu && <div className="fixed inset-0 z-20 bg-black/25 lg:hidden" onClick={() => setMenu(false)} aria-hidden />}

      <TopBar onMenu={() => setMenu(true)} />
      <main className="mx-auto max-w-[1280px] px-4 pt-6 pb-16 sm:px-8">
        <AnalysisErrors />
        {page}
      </main>
      <DevicePanel />
      <Toasts />
    </div>
  );
}

// ---------------------------------------------------------------------------

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="grid size-8 grid-cols-2 gap-0.5 rounded-lg">
        <i className="zone-C rounded-[3px] bg-(--z)" /><i className="zone-S1 rounded-[3px] bg-(--z)" />
        <i className="zone-S2 rounded-[3px] bg-(--z)" /><i className="zone-S3 rounded-[3px] bg-(--z)" />
      </span>
      <div className="leading-tight">
        <p className="text-[15px] font-semibold">Segmentacja IoT</p>
        <p className="text-[12px] text-muted">sieć domowa smart home</p>
      </div>
    </div>
  );
}

function Sidebar({ current, onClose }: { current: Page; onClose: () => void }) {
  const scn = useStore(s => s.scn);
  const dirty = useStore(s => s.dirty);
  return (
    <>
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <Brand />
        <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-surface-2 lg:hidden" onClick={onClose} aria-label="Zamknij menu">
          <X size={18} />
        </button>
      </div>
      <a href={href('scenariusz')} className="mx-3 mb-3 block rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 hover:border-muted/40">
        <p className="text-[12px] text-muted">Analizowany dom</p>
        <p className="truncate text-sm font-medium" title={scn.name}>{scn.name || 'Scenariusz bez nazwy'}</p>
        <p className="text-[12px] text-muted">
          {Object.keys(scn.rooms).length} pomieszczeń · {scn.devices.length} urządzeń{dirty && <span className="text-accent"> · zmieniony</span>}
        </p>
      </a>
      <nav aria-label="Widoki" className="flex flex-col gap-0.5 px-3">
        {NAV.map(n => (
          <a key={n.page} href={href(n.page)} aria-current={n.page === current ? 'page' : undefined}
            className={cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
              n.page === current ? 'bg-accent-soft font-medium text-accent' : 'text-ink hover:bg-surface-2')}>
            <span className={n.page === current ? 'text-accent' : 'text-muted'}>{n.icon}</span>
            <span className="flex-1">{n.label}</span>
          </a>
        ))}
      </nav>
      <div className="mt-auto border-t border-line px-5 py-4">
        <AnalysisSettings />
        <a href="/docs" target="_blank" rel="noopener" className="mt-4 inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink">
          Dokumentacja API <ExternalLink size={12} />
        </a>
      </div>
    </>
  );
}

function AnalysisSettings() {
  const settings = useStore(s => s.scn.settings);
  const networks = useStore(s => s.rubric!.networks);
  const compat = useStore(s => s.compat);
  const lambda = settings?.lambda ?? 1;
  const nets = String(settings?.iot_networks ?? 3);
  const [lam, setLam] = useState(lambda);
  useEffect(() => setLam(lambda), [lambda]);
  const commitLam = () => { if (lam !== lambda) setSetting('lambda', lam); };

  return (
    <div className="space-y-4">
      <p className="text-[12px] font-semibold tracking-wide text-muted uppercase">Ustawienia analizy</p>
      <div>
        <label htmlFor="lam" className="flex items-baseline justify-between text-[13px] font-medium">
          <span>Waga wyjątków λ</span><span className="num">{num(lam)}</span>
        </label>
        <input id="lam" type="range" min={0} max={3} step={0.1} value={lam} className="mt-1 w-full"
          onChange={e => setLam(+e.target.value)} onPointerUp={commitLam} onKeyUp={commitLam} onBlur={commitLam} />
        <div className="flex justify-between text-[11.5px] text-muted"><span>więcej izolacji</span><span>mniej wyjątków</span></div>
      </div>
      <div>
        <label htmlFor="nets" className="mb-1 block text-[13px] font-medium">Sieci IoT na routerze</label>
        <Select id="nets" value={nets} onChange={v => setSetting('iot_networks', +v)}
          options={Object.entries(networks).sort((a, b) => +b[0] - +a[0]).map(([n, zs]) => ({ value: n, label: `${n} (${zs.join(', ')})` }))} />
      </div>
      <Checkbox checked={compat} onChange={setCompat} hint="wyłącza poprawki P1–P5 silnika">Zgodność z prototypem</Checkbox>
    </div>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const busy = useStore(s => s.busy);
  const errors = useStore(s => s.errors);
  const res = useStore(s => s.res);
  const canUndo = useStore(s => s.history.length > 0);
  const snap = useStore(s => s.snap);

  let status: ReactNode;
  if (busy) status = <><Spinner />{busy === 'deep' ? 'Weryfikacja i wrażliwość ±1…' : 'Przeliczanie…'}</>;
  else if (errors) status = <span className="font-medium text-bad">Konfiguracja odrzucona – wynik nieaktualny</span>;
  else if (res) status = <span className="truncate">Wynik aktualny · {res.method}</span>;

  return (
    <header className="sticky top-0 z-10 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-3 px-4 sm:px-8">
        <button type="button" className="-ml-1 rounded-lg p-1.5 hover:bg-surface-2 lg:hidden" onClick={onMenu} aria-label="Otwórz menu">
          <Menu size={20} />
        </button>
        <p role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-muted">{status}</p>
        {snap ? (
          <span className="hidden items-center gap-1 rounded-lg border border-line bg-surface py-1 pr-1 pl-2.5 text-[13px] sm:inline-flex" title={snap.label}>
            <Pin size={14} className="text-accent" />Porównanie z wariantem A
            <button type="button" onClick={clearSnapshot} className="rounded p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Zakończ porównanie z wariantem A">
              <PinOff size={14} />
            </button>
          </span>
        ) : (
          <Button size="sm" icon={<Pin size={14} />} onClick={takeSnapshot} disabled={!res || !!busy || !!errors}
            title="Zapamiętaj bieżący wynik, żeby porównać z nim kolejne zmiany">
            <span className="hidden sm:inline">Zapamiętaj jako wariant A</span><span className="sm:hidden">Wariant A</span>
          </Button>
        )}
        <Button size="sm" icon={<Undo2 size={14} />} onClick={undo} disabled={!canUndo} title="Cofnij ostatnią zmianę konfiguracji">Cofnij</Button>
      </div>
    </header>
  );
}

function AnalysisErrors() {
  const errors = useStore(s => s.errors);
  const canUndo = useStore(s => s.history.length > 0);
  if (!errors) return null;
  return (
    <div className="mb-6">
      <Alert title="Silnik odrzucił konfigurację">
        <ErrorList errors={errors} />
        <p className="mt-2 text-muted">Wyświetlany wynik dotyczy ostatniej poprawnej konfiguracji (jest wyszarzony).</p>
        {canUndo && <Button size="sm" className="mt-3" icon={<Undo2 size={14} />} onClick={undo}>Cofnij ostatnią zmianę</Button>}
      </Alert>
    </div>
  );
}

function Toasts() {
  const toasts = useStore(s => s.toasts);
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={cx('pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg',
          t.tone === 'error' ? 'border-bad/30 bg-bad-soft' : 'border-line bg-surface')}>
          <span className="flex-1">{t.text}</span>
          <button type="button" onClick={() => dismissToast(t.id)} className="text-muted hover:text-ink" aria-label="Zamknij powiadomienie"><X size={16} /></button>
        </div>
      ))}
    </div>
  );
}
