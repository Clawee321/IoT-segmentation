import type { SweepResult } from '../api/types';
import { Alert, Button, Card, Checkbox, ErrorList, Field, PageHeader, Select, SectionTitle, Spinner } from '../components/ui';
import { SweepChart } from '../components/charts';
import { label, num, signed, val } from '../lib/format';
import { runSummary, runSweep, setSweepForm, useStore } from '../state/store';

export function Sensitivity() {
  const params = useStore(s => s.params);
  const paramsFor = useStore(s => s.paramsFor);
  const param = useStore(s => s.sweepParam);
  const values = useStore(s => s.sweepValues);
  const refine = useStore(s => s.sweepRefine);
  const sweep = useStore(s => s.sweep);
  const rev = useStore(s => s.rev);

  if (!params) return <p className="flex items-center gap-2 text-muted"><Spinner />Wczytywanie listy parametrów…</p>;
  const cur = params.find(p => p.name === param) ?? params[0];
  const fresh = sweep.res && sweep.rev === rev ? sweep.res : null;

  return (
    <div>
      <PageHeader title="Wrażliwość na parametry modelu"
        lead="Współczynniki oznaczone jako ZAŁOŻENIE nie są skalibrowane (docs/model.md §9). Przemiatanie zmienia jeden parametr i pokazuje, w jakim przedziale przydział stref się nie zmienia, a przy jakich wartościach urządzenia zmieniają strefę." />
      <Card>
        <form className="grid gap-4 md:grid-cols-[1.3fr_1.3fr_auto] md:items-end" onSubmit={e => { e.preventDefault(); void runSweep(); }}>
          <Field label="Parametr">
            <Select value={cur?.name ?? ''} onChange={v => setSweepForm({ sweepParam: v, sweepValues: '' })}
              options={params.map(p => ({ value: p.name, label: p.label, group: p.group }))} />
          </Field>
          <Field label="Wartości" hint="Puste = domyślna siatka. Zakres od:do:krok (np. 0,02:0,12:0,01) albo lista (np. 0,5 1 2).">
            <input className="field-input" value={values} onChange={e => setSweepForm({ sweepValues: e.target.value })} placeholder="domyślna siatka" />
          </Field>
          <Button type="submit" variant="primary" disabled={sweep.busy || !cur}>{sweep.busy ? 'Liczenie…' : 'Przemiataj'}</Button>
        </form>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <Checkbox checked={refine} onChange={v => setSweepForm({ sweepRefine: v })} hint="dokładniejsze położenie progów zmiany przydziału (bisekcja)">
            Zawężaj progi
          </Checkbox>
          {cur && (
            <p className="text-[12.5px] text-muted">
              Wartość w scenariuszu „{paramsFor}”: <b className="text-ink">{val(cur.value)}</b>
              {cur.mode === 'rel' ? ' · zaburzenia względne' : ''}
              {cur.lo != null || cur.hi != null ? ` · zakres ${val(cur.lo)} … ${cur.hi == null ? '∞' : val(cur.hi)}` : ''}
            </p>
          )}
        </div>
        <p className="mt-3 text-[12.5px] text-muted">Liczone na bieżącej konfiguracji (z Twoimi zmianami); pozostałe parametry bez zmian.</p>
        {sweep.err && <div className="mt-4"><Alert><ErrorList errors={sweep.err} /></Alert></div>}
      </Card>

      {fresh && <SweepResultView r={fresh} />}
      {sweep.res && !fresh && !sweep.busy && (
        <div className="mt-4"><Alert tone="info">Konfiguracja zmieniła się od ostatniego przemiatania – uruchom je ponownie.</Alert></div>
      )}
      <Summary />
    </div>
  );
}

function SweepResultView({ r }: { r: SweepResult }) {
  const si = r.stable_interval;
  return (
    <>
      <SectionTitle>{r.param.label}: funkcja celu J</SectionTitle>
      <Card>
        <p className="mb-4 text-sm">
          Wartość bazowa {val(r.param.base)}.
          {si && si[0] != null ? <> Przydział stref nie zmienia się w przedziale <b>{val(si[0])} … {val(si[1])}</b>.</> : null}
          {r.monotonicity_violations.length > 0 && <> <b className="text-warn">Naruszenia monotoniczności: {r.monotonicity_violations.length}.</b></>}
        </p>
        <SweepChart r={r} />
        <h4 className="mt-5 mb-2 font-semibold">Progi zmiany przydziału</h4>
        {r.thresholds.length ? (
          <ul className="space-y-1 text-sm">
            {r.thresholds.map((t, i) => (
              <li key={i}>
                między <b className="num">{val(t.lo)}</b> a <b className="num">{val(t.hi)}</b>:{' '}
                {t.moved.map(([d, a, b]) => `${label(d)} ${a} → ${b}`).join(', ')}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">Brak zmian przydziału w badanym zakresie.</p>}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium">Tabela punktów ({r.points.length})</summary>
          <div className="mt-2 overflow-x-auto rounded-lg border border-line">
            <table className="table">
              <thead><tr><th className="n">Wartość</th><th className="n">J</th><th className="n">Ryzyko</th><th className="n">Wyjątki</th>
                <th className="n">Redukcja</th><th>Metoda</th><th>Zmiany wzgl. bazowego</th></tr></thead>
              <tbody>
                {r.points.map((p, i) => (
                  <tr key={i}>
                    <td className="n">{val(p.value)}</td><td className="n">{num(p.J, 2)}</td><td className="n">{num(p.risk)}</td>
                    <td className="n">{p.exceptions}</td><td className="n">{num(p.reduction_pct, 0)}%</td>
                    <td className="text-[13px] text-muted">{p.method}</td>
                    <td className="text-[13px]">{p.moved.length ? p.moved.map(([d, a, b]) => `${label(d)} ${a}→${b}`).join(', ') : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>
    </>
  );
}

function Summary() {
  const sm = useStore(s => s.summary);
  const rev = useStore(s => s.rev);
  const fresh = sm.res && sm.rev === rev ? sm.res : null;
  const pick = (name: string) => {
    setSweepForm({ sweepParam: name, sweepValues: '' });
    void runSweep();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <>
      <SectionTitle>Podsumowanie wszystkich parametrów</SectionTitle>
      <Card subtitle="Małe zaburzenia każdego parametru po kolei (kroki 1–3; dla wag i współczynników ±10%, ±25%, ±50%). Dla domu z ok. 20 urządzeniami trwa ok. 30 s.">
        <Button onClick={() => void runSummary()} disabled={sm.busy}>
          {sm.busy ? <><Spinner />Liczenie… (to potrwa)</> : fresh ? 'Policz ponownie' : 'Policz podsumowanie'}
        </Button>
        {sm.err && <div className="mt-3"><Alert><ErrorList errors={sm.err} /></Alert></div>}
        {fresh && (
          <div className="mt-4 overflow-x-auto rounded-lg border border-line">
            <table className="table">
              <thead><tr><th>Parametr</th><th>Grupa</th><th className="n">Bazowa</th><th>Pierwsza zmiana przydziału</th>
                <th className="n">Maks. przeniesionych</th><th className="n">ΔJ</th><th className="n">Naruszenia monot.</th></tr></thead>
              <tbody>
                {fresh.rows.map(r => (
                  <tr key={r.param} className="clickable" onClick={() => pick(r.param)} title="Kliknij, aby przemieść ten parametr">
                    <td className="font-medium">{r.label}</td><td className="text-[13px] text-muted">{r.group}</td>
                    <td className="n">{val(r.base)}</td>
                    <td>{r.first_step ? `krok ${r.first_step}` : <span className="text-muted">stabilny</span>}</td>
                    <td className="n">{r.max_moved || '–'}</td>
                    <td className="n">{signed(r.dJ_pct[0])}% … {signed(r.dJ_pct[1])}%</td>
                    <td className="n">{r.violations || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
