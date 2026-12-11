/* Widok „Wynik”: efekt segmentacji (ścieżki ataku przed i po), strefy z uzasadnieniem przydziału,
 * rekomendacje, wyjątki przepływów i eksport. Wszystkie wartości pochodzą z odpowiedzi API. */
import { useState } from 'react';
import { ChevronRight, Download, FileCode2, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Alert, Badge, Button, Card, Empty, PageHeader, SectionTitle, Stat } from '../components/ui';
import { PolicyList, RuleBadge, ZoneBadge, useZoneLabel, zoneClass } from '../components/domain';
import { label, num, plural } from '../lib/format';
import { useStaleClass, useZonesShown } from '../state/hooks';
import { openDevice, useRoute } from '../state/route';
import { exportAnalysis, fetchNftables, useStore } from '../state/store';

const pct = (before: number, after: number): string =>
  before > 0 && after < before ? `−${Math.round(100 * (1 - after / before))}%` : 'bez zmian';

export function Result() {
  const res = useStore(s => s.res);
  const errors = useStore(s => s.errors);
  const stale = useStaleClass();
  if (!res) return <Empty>{errors ? 'Brak wyniku – popraw konfigurację.' : 'Liczenie wyniku…'}</Empty>;
  const S = res.summary;

  return (
    <div className={stale}>
      <PageHeader
        title={S.pairs < S.pairs_flat
          ? `Segmentacja usuwa ${S.pairs_flat - S.pairs} z ${S.pairs_flat} ścieżek ataku`
          : 'Segmentacja nie skraca ścieżek ataku między urządzeniami IoT'}
        lead={<>
          Każde z {S.iot_devices} urządzeń IoT dostało strefę według prostych reguł: najpierw liczy się to, czy urządzenie
          potrzebuje chmury, potem ocena bezpieczeństwa Z. Ścieżka ataku prowadzi od słabego urządzenia (Z poniżej progu)
          do cennego celu w tej samej strefie albo do Rdzenia.
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ścieżki do cennych celów" value={<>{S.pairs} <span className="text-base font-normal text-muted">z {S.pairs_flat}</span></>}
          detail={<>w płaskiej sieci: {S.pairs_flat} · {pct(S.pairs_flat, S.pairs)}</>}
          help="Pary „słabe urządzenie → cenne urządzenie IoT (kamera, mikrofon, zamek, hub)” w tej samej strefie. W płaskiej sieci każde słabe urządzenie osiąga każdy cel." />
        <Stat label="Droga do Rdzenia" value={<>{S.core_reach} <span className="text-base font-normal text-muted">z {S.core_reach_flat}</span></>}
          detail={<>słabych urządzeń · płasko: {S.core_reach_flat}</>}
          help="Słabe urządzenia, z których atakujący dotrze do komputerów i NAS domowników. Po segmentacji drogę otwiera tylko wyjątek do NAS w tej samej strefie." />
        <Stat label="Wyjątki w zaporze" value={S.exceptions} detail="przepływy poza polityką strefy"
          help="Przepływy potrzebne urządzeniom do działania, których polityka ich strefy nie przepuszcza – trzeba je dopisać do zapory jako wyjątki." />
        <Stat label="Urządzenia IoT" value={S.iot_devices}
          detail={<>{S.weak_devices} {plural(S.weak_devices, 'słabe', 'słabe', 'słabych')} · {S.valuable_targets} {plural(S.valuable_targets, 'cenny cel', 'cenne cele', 'cennych celów')}</>}
          help="Słabe: ocena Z poniżej progu S1 (prawdopodobny punkt wejścia). Cenny cel: K (konsekwencje przejęcia) co najmniej próg celu." />
      </div>

      {res.recommendations.length > 0 && (
        <div className="mt-5 space-y-2">
          {res.recommendations.map((r, i) => <Alert key={i} tone="warn" title="Rekomendacja">{r}</Alert>)}
        </div>
      )}

      <SectionTitle hint="Kliknij urządzenie, aby zobaczyć ocenę i ścieżki ataku.">Strefy</SectionTitle>
      <ZoneBoard />
      <Rules />

      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <Paths />
        <Exceptions />
      </div>

      <Export />

      {res.warnings.length > 0 && (
        <div className="mt-6">
          <Alert tone="warn" title="Ostrzeżenia silnika">
            <ul className="list-disc space-y-1 pl-5">{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </Alert>
        </div>
      )}
    </div>
  );
}

function ZoneBoard() {
  const res = useStore(s => s.res)!;
  const zones = useStore(s => s.rubric!.zones);
  const rooms = useStore(s => s.scn.rooms);
  const { device: selected } = useRoute();
  const zl = useZoneLabel();
  const shown = useZonesShown();

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {shown.map(z => {
        const zd = zones[z];
        const ds = res.devices.filter(d => d.zone === z);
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
                    title={d.reason}
                    className="group flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-2 aria-[current]:bg-accent-soft">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium">{label(d.id)}</span>
                        {d.weak && <Badge tone="bad" title="Z poniżej progu S1 – prawdopodobny punkt wejścia">słabe</Badge>}
                        {d.near_gate && <Badge tone="warn" title="Z blisko progu – strefa zależy od dokładności oceny">blisko progu</Badge>}
                      </span>
                      <span className="block truncate text-[12px] text-muted">
                        {rooms[d.room] ?? d.room}{d.zigbee ? ' · Zigbee (przez hub)' : ''}{d.Z != null ? ` · Z ${num(d.Z, 2)}` : ''}
                      </span>
                    </span>
                    <RuleBadge rule={d.rule} />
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

function Rules() {
  const rub = useStore(s => s.rubric)!;
  return (
    <details className="mt-4 rounded-xl border border-line bg-surface px-5 py-3 text-[13.5px]">
      <summary className="cursor-pointer font-medium">Reguły przydziału (pierwsza pasująca wygrywa)</summary>
      <ul className="mt-3 space-y-1.5">
        {Object.entries(rub.rules).map(([k, v]) => (
          <li key={k} className="flex items-start gap-2"><RuleBadge rule={k} /><span>{v}</span></li>
        ))}
      </ul>
      <p className="mt-3 text-muted">
        Próg S1: Z ≥ {num(rub.s1_gate.value, 0)}. Hub Zigbee jest oceniany jak najsłabsze ogniwo: min(Z huba, Z jego urządzeń).
        Gdy routera nie stać na daną strefę, urządzenie z Z ≥ progu trafia do S1, a pozostałe do S3.
        Progi są oznaczone jako ZAŁOŻENIE (docs/model.md).
      </p>
    </details>
  );
}

function Paths() {
  const res = useStore(s => s.res)!;
  const seg = res.paths.segmented;
  const byTarget = new Map<string, string[]>();
  for (const [a, t] of seg.pairs) byTarget.set(t, [...(byTarget.get(t) ?? []), a]);
  return (
    <Card title="Ścieżki ataku po segmentacji" subtitle="Cel ← słabe urządzenia w tej samej strefie">
      {byTarget.size === 0 && seg.core_reach.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted"><ShieldCheck size={16} className="text-good" />Brak ścieżek – żadne słabe urządzenie nie dzieli strefy z cennym celem.</p>
      ) : (
        <ul className="space-y-2.5 text-sm">
          {[...byTarget].map(([t, src]) => (
            <li key={t}>
              <button type="button" className="font-medium hover:underline" onClick={() => openDevice(t)}>{label(t)}</button>
              <span className="ml-1.5 align-middle"><ZoneBadge zone={res.devices.find(d => d.id === t)?.zone} size="sm" /></span>
              <span className="block text-muted">← {src.map(label).join(', ')}</span>
            </li>
          ))}
          {seg.core_reach.length > 0 && (
            <li>
              <span className="inline-flex items-center gap-1.5 font-medium text-bad"><TriangleAlert size={15} />Rdzeń (komputery, NAS)</span>
              <span className="block text-muted">← {seg.core_reach.map(label).join(', ')}</span>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

function Exceptions() {
  const ex = useStore(s => s.res!.exceptions);
  return (
    <Card title={`${ex.length} ${plural(ex.length, 'wyjątek', 'wyjątki', 'wyjątków')} w zaporze`}
      subtitle="Przepływy, których polityka strefy nie przepuszcza" pad={ex.length === 0}>
      {ex.length === 0 ? <p className="text-sm text-muted">Brak – wszystkie przepływy mieszczą się w politykach stref.</p> : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Urządzenie</th><th>Przepływ</th><th>Kierunek</th></tr></thead>
            <tbody>
              {ex.map((e, i) => (
                <tr key={i} className="clickable" onClick={() => openDevice(e.device)}>
                  <td className="font-medium">{label(e.device)}</td>
                  <td>{e.flow} <span className="text-[12px] text-muted">({e.port})</span></td>
                  <td className="text-muted whitespace-nowrap">{e.direction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Export() {
  const rev = useStore(s => s.rev);
  const [nft, setNft] = useState<{ text: string; rev: number } | null>(null);
  return (
    <>
      <SectionTitle>Eksport</SectionTitle>
      <Card subtitle="Pliki są identyczne z wynikiem CLI (python -m engine … --format md|nft|json) dla bieżącej konfiguracji.">
        <div className="flex flex-wrap gap-2">
          <Button icon={<Download size={15} />} onClick={() => exportAnalysis('md')}>Raport (Markdown)</Button>
          <Button icon={<Download size={15} />} onClick={() => exportAnalysis('nft')}>Reguły nftables</Button>
          <Button icon={<Download size={15} />} onClick={() => exportAnalysis('json')}>Wynik (JSON)</Button>
          <Button variant="ghost" icon={<FileCode2 size={15} />}
            onClick={async () => { const t = await fetchNftables(); if (t != null) setNft({ text: t, rev }); }}>
            {nft && nft.rev === rev ? 'Odśwież podgląd' : 'Podgląd nftables'}
          </Button>
        </div>
        <p className="mt-3 text-[12.5px] text-muted">Reguły nftables to szkic do przeglądu – nie były testowane na routerze.</p>
        {nft && nft.rev === rev && (
          <pre className="mt-3 max-h-[480px] overflow-auto rounded-lg border border-line bg-surface-2 p-4 font-mono text-[12.5px] leading-relaxed">{nft.text}</pre>
        )}
      </Card>
    </>
  );
}
