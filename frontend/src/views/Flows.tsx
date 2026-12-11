import { useState } from 'react';
import { Check, Download, FileCode2, X } from 'lucide-react';
import { Button, Card, Empty, PageHeader, SectionTitle } from '../components/ui';
import { FlowStatusBadge, POLICY_ITEMS, ZoneBadge } from '../components/domain';
import { label, plural } from '../lib/format';
import { useStaleClass, useZonesShown } from '../state/hooks';
import { openDevice } from '../state/route';
import { exportAnalysis, fetchNftables, useStore } from '../state/store';

export function Flows() {
  const res = useStore(s => s.res);
  const errors = useStore(s => s.errors);
  const rubric = useStore(s => s.rubric)!;
  const rev = useStore(s => s.rev);
  const stale = useStaleClass();
  const shown = useZonesShown();
  const [nft, setNft] = useState<{ text: string; rev: number } | null>(null);

  if (!res) return <Empty>{errors ? 'Brak wyniku – popraw konfigurację.' : 'Liczenie wyniku…'}</Empty>;
  const ex = res.exceptions;

  return (
    <div className={stale}>
      <PageHeader title="Przepływy i reguły"
        lead="Polityka ruchu każdej strefy, przepływy potrzebne urządzeniom i wyjątki, które trzeba dopisać do zapory. Na końcu – eksport raportu i szkicu reguł." />

      <SectionTitle hint={ex.length ? 'Kliknij wiersz, aby otworzyć urządzenie.' : undefined}>
        {ex.length} {plural(ex.length, 'wyjątek', 'wyjątki', 'wyjątków')} od polityk stref
      </SectionTitle>
      {ex.length ? (
        <Card pad={false}>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Urządzenie</th><th>Strefa</th><th>Przepływ</th><th>Kierunek</th><th>Port</th></tr></thead>
              <tbody>
                {ex.map((e, i) => (
                  <tr key={i} className="clickable" onClick={() => openDevice(e.device)}>
                    <td className="font-medium">{label(e.device)}</td><td><ZoneBadge zone={e.zone} size="sm" /></td>
                    <td>{e.flow}</td><td className="text-muted">{e.direction}</td><td className="font-mono text-[13px]">{e.port}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : <Empty>Brak wyjątków – wszystkie przepływy mieszczą się w politykach stref.</Empty>}

      <SectionTitle hint="Co przepuszcza zapora dla urządzeń w danej strefie.">Polityka stref</SectionTitle>
      <Card pad={false}>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Strefa</th><th className="n">VLAN</th>{POLICY_ITEMS.map(([k, t]) => <th key={k}>{t}</th>)}<th>Opis</th></tr>
            </thead>
            <tbody>
              {Object.entries(rubric.zones).map(([z, zd]) => (
                <tr key={z}>
                  <td><ZoneBadge zone={z} size="sm" /></td><td className="n">{zd.vlan}</td>
                  {POLICY_ITEMS.map(([k]) => (
                    <td key={k}>
                      {!zd.iot ? <span className="text-muted">–</span> : zd.allows[k]
                        ? <span className="inline-flex items-center gap-1 text-good"><Check size={15} />tak</span>
                        : <span className="inline-flex items-center gap-1 text-muted"><X size={15} />nie</span>}
                    </td>
                  ))}
                  <td className="text-[13px] text-muted">{zd.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="border-t border-line px-5 py-3 text-[12.5px] text-muted">
          <summary className="cursor-pointer font-medium text-ink">Źródło polityki stref</summary>
          <p className="mt-2">{rubric.zone_policy_source}</p>
          {rubric.zone_policy_refs.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{rubric.zone_policy_refs.map(r => <li key={r}>{r}</li>)}</ul>}
        </details>
      </Card>

      <SectionTitle hint="dozwolony – mieści się w polityce strefy · wyjątek – wymaga reguły w zaporze · radio – Zigbee, poza siecią IP">Przepływy według stref</SectionTitle>
      <div className="grid gap-3 md:grid-cols-2">
        {shown.map(z => {
          const ds = res.devices.filter(d => d.zone === z);
          return (
            <Card key={z} title={<ZoneBadge zone={z} />} subtitle={`${ds.length} ${plural(ds.length, 'urządzenie', 'urządzenia', 'urządzeń')}`}>
              {ds.length === 0 ? <p className="text-[13px] text-muted">pusta</p> : (
                <ul className="space-y-3">
                  {ds.map(d => {
                    const x = res.explanations[d.id];
                    const flows = x && !x.core ? x.flows : null;
                    return (
                      <li key={d.id}>
                        <button type="button" className="font-medium hover:underline" onClick={() => openDevice(d.id)}>{label(d.id)}</button>
                        {d.core && <span className="ml-1.5 text-[12.5px] text-muted">zasób Rdzenia</span>}
                        {flows && flows.length > 0 && (
                          <ul className="mt-1 space-y-1 border-l border-line pl-3">
                            {flows.map((f, i) => (
                              <li key={i} className="flex items-start justify-between gap-3 text-[13px]">
                                <span className="min-w-0">{f.label} <span className="text-muted">({f.port})</span></span>
                                <FlowStatusBadge status={f.status} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          );
        })}
      </div>

      <SectionTitle>Eksport</SectionTitle>
      <Card subtitle="Pliki są identyczne z wynikiem CLI (python -m engine … --format md|csv|nft|json) dla bieżącej konfiguracji.">
        <div className="flex flex-wrap gap-2">
          <Button icon={<Download size={15} />} onClick={() => exportAnalysis('md')}>Raport (Markdown)</Button>
          <Button icon={<Download size={15} />} onClick={() => exportAnalysis('csv')}>Tabela urządzeń (CSV)</Button>
          <Button icon={<Download size={15} />} onClick={() => exportAnalysis('json')}>Wynik (JSON)</Button>
          <Button icon={<Download size={15} />} onClick={() => exportAnalysis('nft')}>Reguły nftables</Button>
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
    </div>
  );
}
