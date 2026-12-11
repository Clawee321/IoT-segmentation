/* Wykresy. Dane wyłącznie z odpowiedzi API; wykres tylko je rysuje. */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DeviceResult, SweepResult } from '../api/types';
import { label, num, val } from '../lib/format';
import { useZoneLabel, zoneClass } from './domain';
import { cx } from './ui';

/** „Ładne” podziałki osi: 0, 2, 4… albo 0, 25, 50… */
export function niceTicks(lo: number, hi: number, n = 5): number[] {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), e = raw / mag;
  const step = (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}

/** Podziałki od 0 z ostatnią ≥ max (oś obejmuje wszystkie wartości). */
export function ticksCovering(max: number, n = 4): number[] {
  const t = niceTicks(0, max, n);
  const step = t.length > 1 ? t[1] - t[0] : max || 1;
  while (t.at(-1)! < max - 1e-9) t.push(+(t.at(-1)! + step).toPrecision(12));
  return t;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function Tooltip({ x, y, children, containerWidth }: { x: number; y: number; children: ReactNode; containerWidth: number }) {
  const left = Math.min(Math.max(8, x + 14), Math.max(8, containerWidth - 268));
  return (
    <div role="tooltip" style={{ left, top: y }}
      className="pointer-events-none absolute z-20 w-64 rounded-lg border border-line bg-surface px-3 py-2 text-[12.5px] leading-relaxed shadow-lg">
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ryzyko urządzeń: płaska sieć → po segmentacji
// ---------------------------------------------------------------------------

export function RiskDumbbell({ devices, selected, onSelect }: {
  devices: DeviceResult[]; selected: string | null; onSelect: (id: string) => void;
}) {
  const zl = useZoneLabel();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ id: string; y: number } | null>(null);
  const iot = devices.filter(d => !d.core && d.r != null && d.flat)
    .sort((a, b) => (b.r ?? 0) - (a.r ?? 0) || (b.flat!.r - a.flat!.r));
  const max = Math.max(1, ...iot.map(d => Math.max(d.flat!.r, d.r!)));
  const ticks = ticksCovering(max, 4);
  const top = ticks.at(-1)!;
  const pct = (v: number) => (100 * v) / top;
  const intervals = ticks.length - 1;
  const h = hover && iot.find(d => d.id === hover.id);

  return (
    <div ref={ref} className="relative">
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full border-2 border-muted bg-surface" />płaska sieć (bez segmentacji)</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-muted" />po segmentacji – kolor strefy</span>
      </div>
      <div className="grid grid-cols-[minmax(96px,150px)_1fr_76px] items-center gap-x-3 text-[13px]">
        <span />
        <div className="relative h-5 text-[11.5px] text-muted num">
          {ticks.map(t => (
            <span key={t} className="absolute -translate-x-1/2" style={{ left: `${pct(t)}%` }}>{val(t)}</span>
          ))}
        </div>
        <span className="text-right text-[11.5px] text-muted">płasko → po</span>
        {iot.map(d => {
          const f = pct(d.flat!.r), s = pct(d.r!);
          return (
            <button key={d.id} type="button" onClick={() => onSelect(d.id)}
              onMouseEnter={e => setHover({ id: d.id, y: (e.currentTarget as HTMLElement).offsetTop + 30 })}
              onMouseLeave={() => setHover(null)}
              onFocus={e => setHover({ id: d.id, y: (e.currentTarget as HTMLElement).offsetTop + 30 })}
              onBlur={() => setHover(null)}
              aria-label={`${label(d.id)}, ${zl(d.zone)}: ryzyko efektywne ${num(d.flat!.r)} w płaskiej sieci, ${num(d.r!)} po segmentacji`}
              className={cx('col-span-3 grid grid-cols-subgrid items-center rounded-md py-1 text-left hover:bg-surface-2',
                selected === d.id && 'bg-accent-soft')}>
              <span className="truncate pl-1.5">{label(d.id)}</span>
              <span className="relative h-5"
                style={{
                  backgroundImage: 'linear-gradient(to right, var(--line) 1px, transparent 1px)',
                  backgroundSize: `${100 / intervals}% 100%`,
                }}>
                <i className={cx(zoneClass(d.zone), 'absolute top-1/2 h-[2px] -translate-y-1/2 bg-(--z) opacity-50')}
                  style={{ left: `${Math.min(f, s)}%`, width: `${Math.abs(f - s)}%` }} />
                <i className="absolute top-1/2 size-[10px] -translate-1/2 rounded-full border-2 border-muted bg-surface" style={{ left: `${f}%` }} />
                <i className={cx(zoneClass(d.zone), 'absolute top-1/2 size-3 -translate-1/2 rounded-full bg-(--z) ring-2 ring-surface')} style={{ left: `${s}%` }} />
              </span>
              <span className="pr-1.5 text-right num text-muted">{num(d.flat!.r, 0)} → <b className="font-semibold text-ink">{num(d.r!, 0)}</b></span>
            </button>
          );
        })}
      </div>
      {h && hover && (
        <Tooltip x={width * 0.35} y={hover.y} containerWidth={width}>
          <p className="font-semibold">{label(h.id)}</p>
          <p className="text-muted">{zl(h.zone)}</p>
          <p className="mt-1">Płaska sieć: R efekt. <b>{num(h.flat!.r)}</b> (I {num(h.flat!.I, 2)})</p>
          <p>Po segmentacji: R efekt. <b>{num(h.r!)}</b> (I {num(h.I!, 2)})</p>
          <p className="mt-1 text-muted">Kliknij, aby zobaczyć uzasadnienie.</p>
        </Tooltip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Przemiatanie parametru: funkcja celu J
// ---------------------------------------------------------------------------

export function SweepChart({ r }: { r: SweepResult }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const pts = r.points.filter(p => Number.isFinite(p.J) && p.value != null).sort((a, b) => a.value - b.value);
  const W = Math.max(320, width), H = 300, m = { l: 52, r: 16, t: 26, b: 40 };
  if (!pts.length) return <div ref={ref} />;

  let x0 = Math.min(...pts.map(p => p.value), r.param.base), x1 = Math.max(...pts.map(p => p.value), r.param.base);
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  let y0 = Math.min(...pts.map(p => p.J)), y1 = Math.max(...pts.map(p => p.J));
  const pad = (y1 - y0) * 0.15 || Math.abs(y1) * 0.1 || 1;
  y0 = Math.max(0, y0 - pad); y1 += pad;
  const yt = niceTicks(y0, y1, 4);
  y0 = Math.min(y0, yt[0]); y1 = Math.max(y1, yt.at(-1)!);
  const xt = niceTicks(x0, x1, Math.max(3, Math.floor(W / 110)));
  const X = (v: number) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v: number) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const si = r.stable_interval;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.value).toFixed(1)},${Y(p.J).toFixed(1)}`).join('');
  const bx = X(r.param.base);
  const hp = hi != null ? pts[hi] : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(X(p.value) - x) < Math.abs(X(pts[best].value) - x)) best = i; });
    setHi(best);
  };

  return (
    <div ref={ref} className="relative">
      <div className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-accent" />przydział jak w punkcie bazowym</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full border-2 border-accent bg-surface" />inny przydział stref</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-3 w-4 rounded-sm bg-accent-soft" />przedział stabilny</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-3 w-1.5 rounded-sm bg-muted/40" />próg zmiany przydziału</span>
      </div>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block touch-none select-none" role="img"
        aria-label={`Funkcja celu J w zależności od parametru ${r.param.label}`}
        onPointerMove={onMove} onPointerLeave={() => setHi(null)}>
        {si && si[0] != null && si[1] != null && (
          <rect x={X(Math.max(si[0], x0))} y={m.t} width={Math.max(0, X(Math.min(si[1], x1)) - X(Math.max(si[0], x0)))}
            height={H - m.t - m.b} fill="var(--accent-soft)" />
        )}
        {yt.map(v => <line key={v} x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" />)}
        {r.thresholds.map((t, i) => {
          const a = X(t.lo), b = X(t.hi), w = Math.max(3, b - a);
          return <rect key={i} x={(a + b) / 2 - w / 2} y={m.t} width={w} height={H - m.t - m.b} fill="var(--muted)" opacity={0.28} />;
        })}
        <line x1={bx} x2={bx} y1={m.t} y2={H - m.b} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="6 4" />
        <text x={Math.min(bx + 6, W - m.r - 90)} y={m.t - 8} fontSize={11.5} fill="var(--muted)">bazowa {val(r.param.base)}</text>
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => (
          <circle key={i} cx={X(p.value)} cy={Y(p.J)} r={i === hi ? 6 : 4.5}
            fill={p.moved.length ? 'var(--surface)' : 'var(--accent)'} stroke={p.moved.length ? 'var(--accent)' : 'var(--surface)'}
            strokeWidth={2} />
        ))}
        {hp && <line x1={X(hp.value)} x2={X(hp.value)} y1={m.t} y2={H - m.b} stroke="var(--muted)" strokeOpacity={0.5} />}
        <g fontSize={11.5} fill="var(--muted)" className="num">
          {yt.map(v => <text key={v} x={m.l - 8} y={Y(v) + 4} textAnchor="end">{val(v)}</text>)}
          {xt.map(v => <text key={v} x={X(v)} y={H - m.b + 18} textAnchor="middle">{val(v)}</text>)}
          <text x={(W + m.l - m.r) / 2} y={H - 4} textAnchor="middle">{r.param.label}</text>
          <text x={m.l - 8} y={m.t - 8} textAnchor="end">J</text>
        </g>
      </svg>
      {hp && (
        <Tooltip x={(X(hp.value) / W) * width} y={Math.max(0, Y(hp.J) - 20)} containerWidth={width}>
          <p className="font-semibold">{r.param.label} = {val(hp.value)}</p>
          <p>J = <b>{num(hp.J, 2)}</b> · ryzyko {num(hp.risk)} · wyjątki {hp.exceptions}</p>
          <p className="mt-1 text-muted">
            {hp.moved.length
              ? <>Zmiany przydziału: {hp.moved.map(([d, a, b]) => `${label(d)} ${a}→${b}`).join(', ')}</>
              : 'Przydział stref jak w punkcie bazowym'}
          </p>
        </Tooltip>
      )}
    </div>
  );
}
