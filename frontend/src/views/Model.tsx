import { useState, type ReactNode } from 'react';
import type { Sourced } from '../api/types';
import { Assumption, Card, PageHeader, Segmented, cx } from '../components/ui';
import { PROVENANCE, ProvenanceBadge, ZoneBadge } from '../components/domain';
import { isAssumption, val } from '../lib/format';
import { useStore } from '../state/store';

type Tab = 'kryteria' | 'wspolczynniki' | 'archetypy';

export function ModelView() {
  const [tab, setTab] = useState<Tab>('kryteria');
  return (
    <div>
      <PageHeader title="Model oceny"
        lead={<>Wiedza frameworku z <code>data/rubric.yaml</code> i <code>data/archetypes.yaml</code>. Każda waga i wartość punktowa ma
          źródło; wartości bez źródła są oznaczone jako <Assumption />. Zestawienie źródeł: <code>docs/sources.md</code>.</>} />
      <div className="mb-5">
        <Segmented ariaLabel="Część modelu" value={tab} onChange={setTab} options={[
          { value: 'kryteria', label: 'Kryteria zaufania (Z)' },
          { value: 'wspolczynniki', label: 'Wzory i współczynniki' },
          { value: 'archetypy', label: 'Archetypy urządzeń' },
        ]} />
      </div>
      {tab === 'kryteria' && <Criteria />}
      {tab === 'wspolczynniki' && <Coefficients />}
      {tab === 'archetypy' && <Archetypes />}
    </div>
  );
}

function SourceText({ source }: { source: string }) {
  return isAssumption(source) ? <Assumption source={source} /> : <span className="text-[12.5px] text-muted">{source}</span>;
}

function Criteria() {
  const criteria = useStore(s => s.rubric!.criteria);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {Object.entries(criteria).map(([k, c]) => (
        <Card key={k} title={c.label}
          subtitle={<>waga {val(c.weight.value)} {c.weight.assumption && <Assumption source={c.weight.source} />} · <code>{k}</code></>}>
          <p className="text-[12.5px] text-muted">{c.source}</p>
          {c.refs.length > 0 && (
            <details className="mt-1 text-[12.5px] text-muted">
              <summary className="cursor-pointer">Powiązane dokumenty ({c.refs.length})</summary>
              <ul className="mt-1 list-disc pl-5">{c.refs.map(r => <li key={r}>{r}</li>)}</ul>
            </details>
          )}
          <div className="mt-3 overflow-hidden rounded-lg border border-line">
            <table className="table">
              <thead><tr><th>Poziom</th><th className="n">Pkt</th><th>Znaczenie</th></tr></thead>
              <tbody>
                {Object.entries(c.levels).map(([lk, lv]) => (
                  <tr key={lk}>
                    <td className="font-medium">
                      {lv.label}
                      {lk === c.worst && <span className="block text-[11.5px] font-normal text-muted">najgorszy – też dla „nieznane”</span>}
                    </td>
                    <td className="n">{val(lv.points)} {isAssumption(lv.source) && <Assumption source={lv.source} short />}</td>
                    <td className="text-[12.5px] text-muted">{lv.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}

function Coef({ name, s, children }: { name: ReactNode; s: Sourced; children?: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 border-b border-line py-2.5 last:border-b-0">
      <div>
        <p className="text-sm">{name}</p>
        {children && <p className="text-[12.5px] text-muted">{children}</p>}
        {!s.assumption && <p className="text-[12.5px] text-muted">{s.source}</p>}
      </div>
      <div className="flex items-center gap-2">
        <span className="font-semibold num">{val(s.value)}</span>
        {s.assumption && <Assumption source={s.source} />}
      </div>
    </div>
  );
}

function Coefficients() {
  const r = useStore(s => s.rubric!);
  const m = r.model;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Wzory" subtitle="Silnik liczy według tych wzorów; współczynniki – obok.">
        <ol className="space-y-2.5 text-sm">
          <li><b>Z</b> = Σ wᵢ·pᵢ / Σ wᵢ – zaufanie z rubryki (0–10)</li>
          <li><b>K</b> = max punktów funkcji urządzenia</li>
          <li><b>R</b> = (10 − Z)·(a + b·K)</li>
          <li><b>E</b> – ekspozycja wynikająca z dostępu zdalnego</li>
          <li><b>I</b> = min(cap; ΣK osiągalnych / d + bonus, jeśli osiągalny Rdzeń)</li>
          <li><b>R efekt.</b> = R·E·(1 + I)</li>
          <li><b>J</b> = Σ R efekt. + λ·liczba wyjątków przepływów – solver wybiera przydział z najmniejszym J</li>
        </ol>
        <p className="mt-4 text-[12.5px] text-muted">
          Opcje silnika (poprawki P1–P5 i przeszukiwanie). Przełącznik „Zgodność z prototypem” wyłącza P1–P5 (docs/model.md, „Różnice względem prototypu”).
        </p>
        <ul className="mt-2 grid gap-x-4 text-[12.5px] sm:grid-cols-2">
          {Object.entries(m.options).map(([k, v]) => <li key={k}><code>{k}</code> = {String(v)}</li>)}
        </ul>
      </Card>
      <Card title="Współczynniki">
        <Coef name="a – ryzyko bazowe" s={m.risk_base} />
        <Coef name="b – nachylenie względem K" s={m.risk_k_slope} />
        <Coef name="E – dostęp przez chmurę" s={m.exposure.cloud} />
        <Coef name="E – tylko VPN" s={m.exposure.vpn} />
        <Coef name="E – brak dostępu zdalnego" s={m.exposure.none} />
        <Coef name="E – Zigbee" s={m.exposure.zigbee} />
        <Coef name="d – dzielnik ΣK" s={m.impact_k_divisor} />
        <Coef name="cap – górna granica I" s={m.impact_cap} />
        <Coef name="bonus za osiągalny Rdzeń" s={m.impact_core_bonus} />
        <Coef name="próg strefy S1 (Z ≥)" s={r.s1_gate} />
      </Card>
      <Card title="Funkcje urządzeń – punkty K" pad={false} className="lg:col-span-2">
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Funkcja</th><th className="n">Punkty</th><th>Źródło</th></tr></thead>
            <tbody>
              {Object.entries(r.capabilities).map(([k, c]) => (
                <tr key={k}><td>{c.label} <code className="text-[12px] text-muted">{k}</code></td><td className="n">{c.points}</td><td><SourceText source={c.source} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Strefy" className="lg:col-span-2">
        <ul className="grid gap-3 md:grid-cols-2">
          {Object.entries(r.zones).map(([z, zd]) => (
            <li key={z} className="flex items-start gap-3">
              <ZoneBadge zone={z} /><span className="text-[13px] text-muted">VLAN {zd.vlan} – {zd.description}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12.5px] text-muted">
          Strefy to grupy izolacji z różną polityką ruchu, a nie stopnie zaufania urządzeń (docs/model.md §9.4) – stąd kolory bez skali „zielony–czerwony”.
        </p>
      </Card>
      {r.warnings.length > 0 && (
        <Card title="Ostrzeżenia rubryki" className="lg:col-span-2">
          <ul className="list-disc space-y-1 pl-5 text-sm">{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </Card>
      )}
    </div>
  );
}

const CONN: Record<string, string> = { wifi: 'Wi‑Fi', eth: 'Ethernet', zigbee: 'Zigbee' };
const CLOUD: Record<string, string> = { only: 'tylko chmura', hybrid: 'chmura lub lokalnie', none: 'bez chmury' };

function Archetypes() {
  const archetypes = useStore(s => s.archetypes);
  const criteria = useStore(s => s.rubric!.criteria);
  const caps = useStore(s => s.rubric!.capabilities);
  return (
    <>
      <p className="mb-4 max-w-3xl text-sm text-muted">
        Archetyp to klasa urządzeń, nie konkretny produkt. Proweniencja atrybutu:{' '}
        {(Object.keys(PROVENANCE) as (keyof typeof PROVENANCE)[]).map(p => <span key={p} className="mr-1"><ProvenanceBadge p={p} /></span>)}
        – najedź na znacznik, by zobaczyć znaczenie. Stan konkretnego egzemplarza ustawisz w panelu urządzenia.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {Object.values(archetypes).map(a => {
          const flags = [a.core && 'zasób Rdzenia', a.hub && 'hub', a.local_control && 'sterowanie lokalne', a.nas_capable && 'współpraca z NAS',
            a.core_client && `klient Rdzenia: ${a.core_client_label || 'tak'}`].filter(Boolean) as string[];
          return (
            <Card key={a.key} title={a.name}
              subtitle={[CONN[a.connectivity] ?? a.connectivity, a.cloud && (CLOUD[a.cloud] ?? a.cloud)].filter(Boolean).join(' · ')}>
              <p className="text-[13px]">
                <span className="text-muted">Funkcje: </span>
                {a.capabilities.map(c => `${caps[c]?.label ?? c} (${caps[c]?.points ?? '?'})`).join(', ')}
              </p>
              {flags.length > 0 && <p className="mt-1 text-[12.5px] text-muted">{flags.join(' · ')}</p>}
              {Object.keys(a.attributes).length > 0 && (
                <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
                  {Object.entries(a.attributes).map(([k, at]) => {
                    const c = criteria[k];
                    return (
                      <li key={k}>
                        <details>
                          <summary className={cx('flex cursor-pointer list-none items-center gap-3 px-3 py-2 text-[13px] hover:bg-surface-2', !at.note && 'cursor-default')}>
                            <span className="w-40 shrink-0 text-muted">{c?.label ?? k}</span>
                            <span className="flex-1 font-medium">{c?.levels[at.value]?.label ?? at.value}</span>
                            <ProvenanceBadge p={at.provenance} />
                          </summary>
                          {at.note && <p className="bg-surface-2 px-3 py-2 text-[12.5px]">{at.note}</p>}
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
