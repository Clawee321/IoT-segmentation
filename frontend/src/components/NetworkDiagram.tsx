// Schemat sieci: tekst DOT z silnika (app/diagram.py, POST /api/diagram) rysowany w przeglądarce przez Graphviz
// (WebAssembly, @viz-js/viz). Węzły urządzeń mają id „dev-<id>” – kliknięcie otwiera uzasadnienie urządzenia.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Viz } from "@viz-js/viz";

// Graphviz (WebAssembly, ~1,8 MB) ładowany dopiero przy pierwszym rysowaniu schematu.
let vizPromise: Promise<Viz> | null = null;
const getViz = () => (vizPromise ??= import("@viz-js/viz").then((m) => m.instance()));

interface Props {
  dot: string;
  selected: string | null;
  onSelect: (deviceId: string) => void;
  /** Wywoływana z gotowym SVG (do pobrania rysunku). */
  onRendered?: (svg: string) => void;
}

interface Transform { x: number; y: number; k: number }

/** Najmniejsza skala przy dopasowaniu – poniżej niej etykiety urządzeń są nieczytelne. */
const MIN_FIT = 0.75;

export function NetworkDiagram({ dot, selected, onSelect, onRendered }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const size = useRef({ w: 0, h: 0 });
  const [t, setT] = useState<Transform>({ x: 0, y: 0, k: 1 });
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const firstRender = useRef(true);
  const rendered = useRef(onRendered);
  rendered.current = onRendered;

  const [height, setHeight] = useState(560);

  // Dopasowanie: najpierw do szerokości (czytelne etykiety), wysokość obszaru rośnie razem z rysunkiem
  // (do 85% wysokości okna – wtedy dopasowanie do wysokości).
  const fit = useCallback(() => {
    const el = box.current;
    const { w, h } = size.current;
    if (!el || !w || !h) return;
    const pad = 24;
    const maxH = Math.max(480, window.innerHeight * 0.85);
    let k = Math.min((el.clientWidth - pad) / w, 1.3);
    if (h * k + pad > maxH) k = (maxH - pad) / h;
    k = Math.max(k, MIN_FIT);     // czytelne etykiety ważniejsze niż cały rysunek w oknie (przesuwanie myszą)
    const boxH = Math.min(maxH, Math.max(420, h * k + pad));
    setHeight(boxH);
    setT({ k, x: Math.max(pad / 2, (el.clientWidth - w * k) / 2), y: Math.max(pad / 2, (boxH - h * k) / 2) });
  }, []);

  // Rysowanie DOT → SVG
  useEffect(() => {
    let cancelled = false;
    getViz()
      .then((viz) => {
        if (cancelled || !stage.current) return;
        const svg = viz.renderSVGElement(dot);
        const w = svg.width.baseVal.value;
        const h = svg.height.baseVal.value;
        svg.setAttribute("width", String(w));
        svg.setAttribute("height", String(h));
        stage.current.replaceChildren(svg);
        const prev = size.current;
        size.current = { w, h };
        // Nowe dopasowanie, gdy rysunek wyraźnie zmienił rozmiar (np. płaska sieć, etykiety bez szczegółów).
        if (Math.abs(w - prev.w) > prev.w * 0.1 || Math.abs(h - prev.h) > prev.h * 0.1) firstRender.current = true;
        setError(null);
        setReady(true);
        rendered.current?.(svg.outerHTML);
        if (firstRender.current) {
          firstRender.current = false;
          fit();
        }
      })
      .catch((e: unknown) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [dot, fit]);

  // Wyróżnienie wybranego urządzenia
  useLayoutEffect(() => {
    const root = stage.current;
    if (!root) return;
    root.querySelectorAll("g.node.selected").forEach((n) => n.classList.remove("selected"));
    if (selected) root.querySelector(`g.node[id="dev-${CSS.escape(selected)}"]`)?.classList.add("selected");
  }, [selected, dot, ready]);

  // Wybrane urządzenie poza widocznym obszarem (np. po otwarciu panelu uzasadnienia) → przesunięcie do środka.
  useEffect(() => {
    if (!selected || !ready) return;
    const id = window.setTimeout(() => {
      const el = box.current;
      const node = stage.current?.querySelector(`g.node[id="dev-${CSS.escape(selected)}"]`);
      if (!el || !node) return;
      const b = el.getBoundingClientRect();
      const n = node.getBoundingClientRect();
      const margin = 40;
      if (n.left >= b.left + margin && n.right <= b.right - margin && n.top >= b.top && n.bottom <= b.bottom) return;
      const dx = b.left + b.width / 2 - (n.left + n.width / 2);
      const dy = b.top + b.height / 2 - (n.top + n.height / 2);
      setT((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
    }, 200);   // po zmianie szerokości strony (panel boczny)
    return () => window.clearTimeout(id);
  }, [selected, ready, dot]);

  // Przybliżanie kółkiem myszy (wokół kursora)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      setT((p) => {
        const k = Math.min(4, Math.max(0.15, p.k * Math.exp(-e.deltaY * 0.0015)));
        return { k, x: px - ((px - p.x) * k) / p.k, y: py - ((py - p.y) * k) / p.k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoom = (f: number) => {
    const el = box.current;
    if (!el) return;
    const cx = el.clientWidth / 2;
    const cy = el.clientHeight / 2;
    setT((p) => {
      const k = Math.min(4, Math.max(0.15, p.k * f));
      return { k, x: cx - ((cx - p.x) * k) / p.k, y: cy - ((cy - p.y) * k) / p.k };
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) box.current?.setPointerCapture(e.pointerId);
    d.moved = true;
    d.x = e.clientX;
    d.y = e.clientY;
    setT((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) return;
    const node = (e.target as Element).closest?.("g.node");
    if (node?.id.startsWith("dev-")) onSelect(node.id.slice(4));
  };

  return (
    <div className="diagram">
      <div
        ref={box}
        className="diagram-canvas"
        style={{ height }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        role="img"
        aria-label="Schemat sieci domu: strefy, urządzenia, przepływy i ścieżki ataku"
      >
        <div ref={stage} className="diagram-stage"
          style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.k})` }} />
        {!ready && !error && <div className="diagram-msg">Rysowanie schematu…</div>}
        {error && <div className="diagram-msg error">Nie udało się narysować schematu: {error}</div>}
      </div>
      <div className="diagram-zoom" aria-label="Powiększenie">
        <button type="button" onClick={() => zoom(1.25)} title="Przybliż">+</button>
        <button type="button" onClick={() => zoom(0.8)} title="Oddal">−</button>
        <button type="button" onClick={fit} title="Dopasuj do okna">⤢</button>
        <span className="diagram-zoom-level">{Math.round(t.k * 100)}%</span>
      </div>
    </div>
  );
}
