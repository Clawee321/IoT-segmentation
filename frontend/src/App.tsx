import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, House, LayoutDashboard, Menu, Undo2, X } from 'lucide-react';
import { boot, dismissToast, setNetworks, undo, useStore } from './state/store';
import { href, useRoute, type Page } from './state/route';
import { Alert, Button, ErrorList, Select, Spinner, cx } from './components/ui';
import { DevicePanel } from './views/DevicePanel';
import { Result } from './views/Result';
import { Home } from './views/Home';

const NAV: { page: Page; label: string; icon: ReactNode; hint: string }[] = [
  { page: 'wynik', label: 'Wynik', icon: <LayoutDashboard size={18} />, hint: 'strefy i ścieżki ataku' },
  { page: 'dom', label: 'Dom', icon: <House size={18} />, hint: 'urządzenia i scenariusze' },
];

export function App() {
  const bootState = useStore(s => s.boot);
  const bootError = useStore(s => s.bootError);
  const route = useRoute();
  const [menu, setMenu] = useState(false);

  useEffect(() => { void boot(); }, []);
  useEffect(() => { setMenu(false); }, [route.page]);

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

  const page = { wynik: <Result />, dom: <Home /> }[route.page];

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
      <a href={href('dom')} className="mx-3 mb-3 block rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 hover:border-muted/40">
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
  const networks = useStore(s => s.rubric!.networks);
  const nets = useStore(s => String(s.scn.settings?.iot_networks ?? 3));
  return (
    <div>
      <label htmlFor="nets" className="mb-1 block text-[13px] font-medium">Sieci IoT na routerze</label>
      <Select id="nets" value={nets} onChange={v => setNetworks(+v)}
        options={Object.entries(networks).sort((a, b) => +b[0] - +a[0]).map(([n, zs]) => ({ value: n, label: `${n} (${zs.join(', ')})` }))} />
      <p className="mt-1.5 text-[12px] text-muted">Ile osobnych sieci (VLAN) dla IoT obsługuje router – poza siecią domowników.</p>
    </div>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const busy = useStore(s => s.busy);
  const errors = useStore(s => s.errors);
  const res = useStore(s => s.res);
  const canUndo = useStore(s => s.history.length > 0);

  let status: ReactNode;
  if (busy) status = <><Spinner />Przeliczanie…</>;
  else if (errors) status = <span className="font-medium text-bad">Konfiguracja odrzucona – wynik nieaktualny</span>;
  else if (res) status = <span className="truncate">Wynik aktualny · przydział regułami R0–R7, przepływy F1–F7</span>;

  return (
    <header className="sticky top-0 z-10 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-3 px-4 sm:px-8">
        <button type="button" className="-ml-1 rounded-lg p-1.5 hover:bg-surface-2 lg:hidden" onClick={onMenu} aria-label="Otwórz menu">
          <Menu size={20} />
        </button>
        <p role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-muted">{status}</p>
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
