interface Props {
  points: { t: number; v: number | null }[];
  from: number;
  to: number;
  color: string;
  height?: number;
  /** Optional dashed reference line (e.g. a threshold) */
  refLine?: number;
  gapMs?: number;
}

/** Tiny trend line for the reading cards. Breaks the line across offline gaps. */
export function Sparkline({ points, from, to, color, height = 36, refLine: refValue, gapMs = 3 * 60_000 }: Props) {
  const W = 200;
  const vals = points.map((p) => p.v).filter((v): v is number => v !== null);
  if (vals.length < 2) return <div className="spark spark-empty" style={{ height }} />;
  if (refValue !== undefined) vals.push(refValue);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  const x = (t: number) => ((t - from) / (to - from)) * W;
  const y = (v: number) => 3 + (1 - (v - lo) / span) * (height - 6);

  let d = '';
  let prev: number | null = null;
  for (const p of points) {
    if (p.v === null) {
      prev = null;
      continue;
    }
    d += `${prev === null || p.t - prev > gapMs ? 'M' : 'L'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
    prev = p.t;
  }

  return (
    <svg className="spark" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" height={height} aria-hidden="true">
      {refValue !== undefined && (
        <line x1={0} x2={W} y1={y(refValue)} y2={y(refValue)} stroke={color} strokeOpacity={0.45} strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke" />
      )}
      <path d={d} fill="none" stroke={color} strokeWidth={1.8} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
