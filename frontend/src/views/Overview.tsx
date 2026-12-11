import { ChevronRight, ShieldCheck } from 'lucide-react';
import type { Kpis } from '../api/types';
import { Alert, Button, Card, Empty, PageHeader, SectionTitle, Stat } from '../components/ui';
import { PolicyList, useZoneLabel, zoneClass } from '../components/domain';
import { RiskDumbbell } from '../components/charts';
import { int, label, num, plural, signed } from '../lib/format';
import { useStaleClass, useZonesShown } from '../state/hooks';
import { openDevice, useRoute } from '../state/route';
import { scheduleAnalysis, useStore } from '../state/store';

/** Różnica względem wariantu A (mniej = lepiej dla wszystkich wskaźników). */
function useDelta() {
  const snap = useStore(s => s.snap);
  return (k: Kpis, key: keyof Kpis, d = 1) => {
    if (!snap || snap.kpis[key] == null) return null;
    const diff = k[key] - snap.kpis[key];
    return {
      text: Math.abs(diff) < 1e-9 ? `bez zmian wzgl. A` : `${signed(diff, d)} wzgl. A (${num(snap.kpis[key], d)})`,
      better: Math.abs(diff) < 1e-9 ? null : diff < 0,
    };
  };
}

export function Overview() {
  const res = useStore(s => s.res);
  const errors = useStore(s => s.errors);
  const snap = useStore(s => s.snap);
  const lambda = useStore(s => s.scn.settings?.lambda ?? 1);
  const stale = useStaleClass();
  const delta = useDelta();
  const route = useRoute();

  if (!res) return <Empty>{errors ? 'Brak wyniku – popraw konfigurację.' : 'Liczenie wyniku…'}</Empty>;
  const k = res.kpis;

  return (
    <div className={stale}>
      <PageHeader
        title={`Segmentacja obniża ryzyko łączne o ${num(k.reduction_pct, 0)}%`}
        lead={<>
          kosztem {k.exceptions} {plural(k.exceptions, 'wyjątku', 'wyjątków', 'wyjątków')} w regułach zapory.
          Framework ocenił {k.iot_devices} {plural(k.iot_devices, 'urządzenie', 'urządzenia', 'urządzeń')} IoT i przydzielił je do stref
          sieci tak, by zminimalizować funkcję celu J = ryzyko + λ·wyjątki.
        </>}
      />

      {snap && (
        <div className="mb-5">
          <Alert tone="info" title="Porównanie z wariantem A">{snap.label}. Pod wskaźnikami widać różnice względem tego wariantu.</Alert>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Ryzyko łączne" value={num(k.risk)} detail={<>płaska sieć: {num(k.flat_risk)}</>} delta={delta(k, 'risk')}
          help="Suma ryzyka efektywnego (R efekt.) wszystkich urządzeń IoT po przydziale do stref. „Płaska sieć” – wszystkie urządzenia w jednej sieci z komputerami domowników." />
        <Stat label="Wyjątki przepływów" value={k.exceptions} detail="reguły poza polityką stref" delta={delta(k, 'exceptions', 0)}
          help="Przepływy potrzebne urządzeniom do działania, których polityka ich strefy nie przepuszcza – trzeba je dopisać do zapory jako wyjątki." />
        <Stat label="Droga do Rdzenia" value={<>{k.core_reach} <span className="text-base font-normal text-muted">z {k.iot_devices}</span></>}
          detail={<>urządzeń IoT · płasko: {k.core_reach_flat}</>} delta={delta(k, 'core_reach', 0)}
          help="Liczba urządzeń IoT, z których atakujący może dotrzeć do Rdzenia (komputery, NAS) – bezpośrednio lub przez inne urządzenia i wyjątki." />
        <Stat label="Promień rażenia" value={num(k.blast)} detail={<>śr. osiągalnych urządzeń · płasko: {num(k.blast_flat)}</>}
          delta={delta(k, 'blast')}
          help="Średnia liczba urządzeń osiągalnych z przejętego urządzenia IoT." />
        <Stat label="Funkcja celu J" value={num(k.J)} detail={<>λ = {num(lambda)}</>} delta={delta(k, 'J')}
          help="J = Σ R efekt. + λ · liczba wyjątków. Solver wybiera przydział stref z najmniejszym J. λ ustawisz w panelu po lewej." />
      </div>

      <SectionTitle hint="Kliknij urządzenie, aby zobaczyć, dlaczego trafiło do tej strefy.">Przydział do stref</SectionTitle>
      <ZoneBoard selected={route.device} />

      <SectionTitle hint="Kropka pusta – sieć płaska; pełna – po segmentacji.">Ryzyko efektywne urządzeń</SectionTitle>
      <Card>
        <RiskDumbbell devices={res.devices} selected={route.device} onSelect={openDevice} />
      </Card>

      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <MethodCard />
        <Card title="Ostrzeżenia silnika">
          {res.warnings.length
            ? <ul className="list-disc space-y-1 pl-5 text-sm">{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            : <p className="flex items-center gap-2 text-sm text-muted"><ShieldCheck size={16} className="text-good" />Brak ostrzeżeń dla tej konfiguracji.</p>}
          <p className="mt-4 text-[12.5px] text-muted">
            Współczynniki modelu oznaczone jako ZAŁOŻENIE nie są skalibrowane (docs/model.md §9) – porównuj warianty
            między sobą, a nie traktuj liczb jako bezwzględnej miary ryzyka.
          </p>
        </Card>
      </div>
    </div>
  );
}

function ZoneBoard({ selected }: { selected: string | null }) {
  const res = useStore(s => s.res)!;
  const zones = useStore(s => s.rubric!.zones);
  const rooms = useStore(s => s.scn.rooms);
  const zl = useZoneLabel();
  const shown = useZonesShown();

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {shown.map(z => {
        const zd = zones[z];
        const ds = res.devices.filter(d => d.zone === z).sort((a, b) => (b.r ?? 0) - (a.r ?? 0));
        return (
          <section key={z} className={`${zoneClass(z)} flex flex-col overflow-hidden rounded-xl border border-line bg-surface`}>
            <div className="h-1 bg-(--z)" />
            <header className="px-4 pt-3 pb-2">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-semibold">{zl(z)}</h3>
                <span className="text-[12px] text-muted">{zd ? `VLAN ${zd.vlan} · ` : ''}{ds.length} urz.</span>
              </div>
              <p className="mt-1 text-[12.5px] leading-snug text-muted">
                {zd ? zd.description : 'Urządzenia Zigbee bez huba w scenariuszu – nie mają strefy sieci.'}
              </p>
              {zd?.iot && <div className="mt-2"><PolicyList allows={zd.allows} compact /></div>}
            </header>
            <ul className="flex-1 border-t border-line px-1.5 py-1.5">
              {ds.length === 0 && <li className="px-2.5 py-2 text-[13px] text-muted">pusta</li>}
              {ds.map(d => (
                <li key={d.id}>
                  <button type="button" onClick={() => openDevice(d.id)} aria-current={selected === d.id || undefined}
                    className="group flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-2 aria-[current]:bg-accent-soft">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{label(d.id)}</span>
                      <span className="block truncate text-[12px] text-muted">
                        {rooms[d.room] ?? d.room}{d.zigbee ? ' · Zigbee (przez hub)' : ''}
                      </span>
                    </span>
                    {d.core
                      ? <span className="text-[12px] text-muted">chroniony</span>
                      : <span className="text-right text-[12px] text-muted num" title="Ryzyko efektywne po segmentacji">R {num(d.r)}</span>}
                    <ChevronRight size={14} className="text-muted opacity-0 group-hover:opacity-100" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function MethodCard() {
  const res = useStore(s => s.res)!;
  const deep = useStore(s => s.deep);
  const busy = useStore(s => s.busy);
  const errors = useStore(s => s.errors);
  const v = res.verification;
  let ver: string | null = null;
  if (v) {
    if (v.skipped) ver = `Weryfikacja pominięta: ${int(v.combinations)} kombinacji przekracza limit.`;
    else {
      const gap = (v.solution_J ?? 0) - (v.optimum_J ?? 0);
      ver = gap < 1e-6
        ? `Przydział jest optymalny – sprawdzono wszystkie ${int(v.combinations)} kombinacji.`
          + (v.differing.length ? ` Remis przy innym przydziale: ${v.differing.map(label).join(', ')}.` : '')
        : `Optimum J = ${num(v.optimum_J, 2)} (różnica ${num(gap, 2)}); inaczej przydzielone: ${v.differing.map(label).join(', ')}.`;
    }
  }
  return (
    <Card title="Metoda i weryfikacja">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">Przydział</dt><dd>{res.method}{res.combinations ? ` (${int(res.combinations)} kombinacji stref)` : ''}</dd>
        <dt className="text-muted">J</dt><dd className="num">{num(res.kpis.J, 2)}{res.heuristic_J != null ? ` · heurystyka: ${num(res.heuristic_J, 2)}` : ''}</dd>
        {ver && <><dt className="text-muted">Weryfikacja</dt><dd>{ver}</dd></>}
      </dl>
      <p className="mt-3 text-[12.5px] text-muted">
        {deep
          ? 'Weryfikacja pełnym przeszukaniem i wrażliwość ±1 policzone dla bieżącej konfiguracji (wyniki wrażliwości – w tabeli urządzeń).'
          : 'Wrażliwość ±1 sprawdza, czy strefa urządzenia zmieni się, gdy jego Z wzrośnie lub spadnie o 1. Trwa kilka sekund.'}
      </p>
      <Button className="mt-3" size="sm" onClick={() => scheduleAnalysis(true)} disabled={!!busy || !!errors}>
        {deep ? 'Policz ponownie' : 'Zweryfikuj i policz wrażliwość ±1'}
      </Button>
    </Card>
  );
}
