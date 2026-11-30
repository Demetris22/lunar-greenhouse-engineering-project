import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { fmtDateTime, fmtDay, fmtTime, localMinuteOfDay } from '../lib/time';

export interface Series {
  label: string;
  color: string;
  unit: string;
  points: { t: number; v: number | null }[];
}

interface Props {
  series: Series[];
  from: number;
  to: number;
  height?: number;
  yMin?: number;
  yMax?: number;
  /** Horizontal reference lines, e.g. thresholds */
  refLines?: { value: number; label: string; color?: string }[];
  /** Gaps longer than this break the line (offline periods). */
  gapMs?: number;
}

const PAD = { top: 12, right: 16, bottom: 26, left: 44 };

/** Small dependency-free SVG line chart with hover read-out. */
export function LineChart({ series, from, to, height = 220, yMin, yMax, refLines = [], gapMs = 3 * 60_000 }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hoverT, setHoverT] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [lo, hi] = useMemo(() => {
    const vals = series.flatMap((s) => s.points.map((p) => p.v)).filter((v): v is number => v !== null);
    vals.push(...refLines.map((r) => r.value));
    let a = yMin ?? (vals.length ? Math.min(...vals) : 0);
    let b = yMax ?? (vals.length ? Math.max(...vals) : 1);
    if (yMin === undefined) a = Math.floor(a - (b - a) * 0.1 - 0.5);
    if (yMax === undefined) b = Math.ceil(b + (b - a) * 0.1 + 0.5);
    if (a === b) b = a + 1;
    return [a, b];
  }, [series, refLines, yMin, yMax]);

  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + ((t - from) / (to - from)) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * innerH;

  const paths = series.map((s) => {
    let d = '';
    let prevT: number | null = null;
    for (const p of s.points) {
      if (p.v === null || p.t < from) {
        prevT = null;
        continue;
      }
      const cmd = prevT === null || p.t - prevT > gapMs ? 'M' : 'L';
      d += `${cmd}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
      prevT = p.t;
    }
    return d;
  });

  const yTicks = niceTicks(lo, hi, 5);
  const xTicks = timeTicks(from, to, Math.max(2, Math.floor(innerW / 110)));

  const hover = hoverT === null ? null : series.map((s) => nearest(s.points, hoverT));
  const hoverPoint = hover?.find((h) => h);

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    if (px < PAD.left || px > width - PAD.right) return setHoverT(null);
    setHoverT(from + ((px - PAD.left) / innerW) * (to - from));
  }

  return (
    <div className="chart" ref={wrapRef}>
      <div className="chart-legend">
        {series.map((s) => (
          <span key={s.label}>
            <i style={{ background: s.color }} /> {s.label}
          </span>
        ))}
        {hover && hoverPoint && (
          <span className="chart-readout">
            {fmtDateTime(hoverPoint.t)} ·{' '}
            {series.map((s, i) => (
              <b key={s.label} style={{ color: s.color }}>
                {hover[i]?.v == null ? '–' : `${hover[i]!.v}${s.unit}`}{' '}
              </b>
            ))}
          </span>
        )}
      </div>
      <svg width={width} height={height} onPointerMove={onMove} onPointerLeave={() => setHoverT(null)} role="img">
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="grid" />
            <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end" className="axis">{v}</text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={height - 8} textAnchor="middle" className={`axis ${localMinuteOfDay(t) === 0 ? 'axis-day' : ''}`}>
            {localMinuteOfDay(t) === 0 ? fmtDay(t) : fmtTime(t)}
          </text>
        ))}
        {refLines.map((r) => (
          <g key={r.label}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(r.value)} y2={y(r.value)} className="refline"
              style={{ stroke: r.color }} />
            <text x={width - PAD.right - 4} y={y(r.value) - 4} textAnchor="end" className="axis reflabel">{r.label}</text>
          </g>
        ))}
        {paths.map((d, i) => (
          <path key={series[i].label} d={d} fill="none" stroke={series[i].color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {hoverPoint && (
          <>
            <line x1={x(hoverPoint.t)} x2={x(hoverPoint.t)} y1={PAD.top} y2={PAD.top + innerH} className="hoverline" />
            {hover!.map((h, i) =>
              h && h.v !== null ? <circle key={i} cx={x(h.t)} cy={y(h.v)} r={3.5} fill={series[i].color} /> : null,
            )}
          </>
        )}
      </svg>
    </div>
  );
}

function nearest(points: { t: number; v: number | null }[], t: number) {
  if (!points.length) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t < t) lo = mid;
    else hi = mid;
  }
  const best = Math.abs(points[lo].t - t) < Math.abs(points[hi].t - t) ? points[lo] : points[hi];
  return Math.abs(best.t - t) < 5 * 60_000 ? best : null;
}

function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

/** Tick marks on round *local* (Cyprus) times – e.g. 00:00, 03:00, 06:00. */
export function timeTicks(from: number, to: number, count: number): number[] {
  const steps = [15, 30, 60, 120, 180, 360, 720, 1440].map((m) => m * 60_000);
  const step = steps.find((s) => (to - from) / s <= count) ?? steps[steps.length - 1];
  const localMs = localMinuteOfDay(from) * 60_000 + (from % 60_000);
  const first = from - (localMs % step) + step;
  const out: number[] = [];
  for (let t = first; t <= to; t += step) out.push(t);
  return out;
}

export const CHART_PAD = PAD;
