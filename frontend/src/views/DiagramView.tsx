import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { useApp } from "../state";
import type { DiagramOptions, DiagramResult } from "../types";
import { NetworkDiagram } from "../components/NetworkDiagram";
import { Legend } from "../components/Legend";
import { Callout, Segmented, Toggle } from "../components/ui";
import { download } from "../lib/download";

type FT = DiagramOptions["flow_types"][number];
const FLOW_ORDER: FT[] = ["cloud", "upd", "cli", "nas"];

export function DiagramView({ focus }: { focus: string | null }) {
  const { view, raw, go, scenarioId } = useApp();
  const [flat, setFlat] = useState(false);
  const [types, setTypes] = useState<FT[]>(["cloud", "cli", "nas"]);
  const [attacks, setAttacks] = useState(true);
  const [details, setDetails] = useState(true);
  const [result, setResult] = useState<DiagramResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDot, setShowDot] = useState(false);
  const svg = useRef("");

  const validFocus = focus && view.devices.some((d) => d.id === focus) ? focus : null;
  const opts: DiagramOptions = useMemo(
    () => ({ flow_types: types, attacks, flat, focus: validFocus, details }),
    [types, attacks, flat, validFocus, details],
  );

  useEffect(() => {
    let cancelled = false;
    api.diagram(raw, opts)
      .then((r) => { if (!cancelled) { setResult(r); setError(null); } })
      .catch((e: unknown) => !cancelled && setError(e instanceof ApiError ? e.message : String(e)));
    return () => { cancelled = true; };
  }, [raw, opts]);

  const toggleType = (t: FT) => setTypes((cur) => cur.includes(t) ? cur.filter((x) => x !== t) : FLOW_ORDER.filter((x) => x === t || cur.includes(x)));
  const drawn = result ? Object.entries(result.flows).map(([k, v]) => `${k}: ${v}`).join(", ") || "brak" : "";

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="field">
          <span className="field-label">Widok</span>
          <Segmented label="Widok" value={flat ? "flat" : "seg"} onChange={(v) => setFlat(v === "flat")}
            options={[{ value: "seg", label: "Po segmentacji" }, { value: "flat", label: "Płaska sieć", title: "Punkt odniesienia: wszystkie urządzenia w jednej sieci" }]} />
        </div>
        <div className="field">
          <span className="field-label">Przepływy</span>
          <div className="chips">
            {FLOW_ORDER.map((t) => (
              <button key={t} type="button" disabled={flat} className={`chip ${types.includes(t) ? "on" : ""}`}
                aria-pressed={types.includes(t)} onClick={() => toggleType(t)}>
                {view.palette.flow_types[t]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="field-label">Urządzenie</span>
          <select value={validFocus ?? ""} onChange={(e) => go({ device: e.target.value || null })}>
            <option value="">(wszystkie)</option>
            {view.zone_order.map((z) => (
              <optgroup key={z} label={view.zone_info[z].label}>
                {view.zone_info[z].members.map((id) => (
                  <option key={id} value={id}>{view.devices.find((d) => d.id === id)?.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field field-toggles">
          <Toggle checked={attacks} onChange={setAttacks} label="Ścieżki ataku" />
          <Toggle checked={details} onChange={setDetails} label="Szczegóły urządzeń" title="Archetyp, Z, K i reguła w etykiecie" />
        </div>
      </div>

      {error && <Callout kind="error">{error}</Callout>}
      {result && (
        <NetworkDiagram dot={result.dot} selected={validFocus}
          onSelect={(id) => go({ device: id })}
          onRendered={(s) => (svg.current = s)} />
      )}
      <p className="caption">
        {flat
          ? `Płaska sieć (punkt odniesienia): wszystkie urządzenia w jednej sieci, każdy przepływ dozwolony – schemat pokazuje tylko ścieżki ataku (${result?.attacks ?? 0}). Porównaj z widokiem „Po segmentacji”.`
          : `Narysowane przepływy – ${drawn}; ścieżki ataku: ${result?.attacks ?? 0}. Przepływy do internetu są połączone w jedną strzałkę na strefę (liczba urządzeń, najgorszy status) – wybierz urządzenie, aby zobaczyć jego przepływy osobno. Kliknij urządzenie, aby zobaczyć uzasadnienie; najedź na strzałkę lub ramkę, aby zobaczyć szczegóły. Kółko myszy – powiększenie, przeciąganie – przesuwanie.`}
      </p>
      <Legend flat={flat} />
      <div className="row-actions">
        <button type="button" className="btn" disabled={!result}
          onClick={() => download(`${scenarioId}_schemat${flat ? "_plaska" : ""}.svg`, svg.current, "image/svg+xml")}>
          Pobierz rysunek (SVG)
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setShowDot((x) => !x)}>
          {showDot ? "Ukryj" : "Pokaż"} tekst DOT
        </button>
      </div>
      {showDot && result && <pre className="code">{result.dot}</pre>}
    </div>
  );
}
