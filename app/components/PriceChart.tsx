// Price line for the case report (3mo / 1y / 2y of history), with the investigated window
// highlighted. Pure inline SVG — no chart library. Design rules: single hue
// line, semantic green/red only for the window delta, minimal gridlines,
// tabular numerals, everything labeled in place (no external legend).

interface Bar { d: string; c: number; }

interface Props {
  bars: Bar[];
  windowStart: string | null;
  windowEnd: string | null;
  movePct: number | null;
  label?: string; // e.g. 'שנתיים' — spoken in the aria-label
}

const W = 720;
const H = 210;
const PAD = { top: 16, right: 56, bottom: 26, left: 10 };

export function PriceChart({ bars, windowStart, windowEnd, movePct, label = '3 חודשים' }: Props) {
  if (bars.length < 6) return null;

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const closes = bars.map(b => b.c);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;

  const x = (i: number) => PAD.left + (i / (bars.length - 1)) * innerW;
  const y = (c: number) => PAD.top + (1 - (c - min) / span) * innerH;

  const line = bars.map((b, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(b.c).toFixed(1)}`).join(' ');
  const area = `${line} L${x(bars.length - 1).toFixed(1)} ${PAD.top + innerH} L${x(0).toFixed(1)} ${PAD.top + innerH} Z`;

  let wStart = windowStart ? bars.findIndex(b => b.d >= windowStart) : -1;
  const wEnd = bars.length - 1; // window always ends at the latest bar
  if (wStart < 0 && windowStart) wStart = Math.max(0, bars.length - 2);

  const up = (movePct ?? 0) >= 0;
  const deltaColor = up ? 'var(--up)' : 'var(--down)';
  const lastBar = bars[bars.length - 1];
  const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(1));

  // month tick at every first bar of a new month; on 1y/2y charts thin them
  // out (every 2nd/3rd month) and label month.year so the axis stays readable
  const firsts: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].d.slice(0, 7) !== bars[i - 1].d.slice(0, 7)) firsts.push(i);
  }
  const step = firsts.length > 14 ? 3 : firsts.length > 7 ? 2 : 1;
  const monthTicks = firsts.filter((_, k) => k % step === 0).map(i => ({
    i,
    label: step === 1
      ? `${Number(bars[i].d.slice(8, 10))}.${Number(bars[i].d.slice(5, 7))}`
      : `${Number(bars[i].d.slice(5, 7))}.${bars[i].d.slice(2, 4)}`,
  }));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="price-chart" role="img"
      aria-label={`גרף מחיר ${label}, התקופה הנחקרת מודגשת`}>
      <defs>
        <linearGradient id="pc-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.16" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* min/max reference lines */}
      {[max, min].map((v) => (
        <g key={v}>
          <path d={`M${PAD.left} ${y(v)} H${PAD.left + innerW}`} stroke="var(--border)" strokeWidth="1" strokeDasharray="2 5" />
          <text x={PAD.left + innerW + 8} y={y(v) + 4} fontSize="11" fill="var(--faint)"
            fontFamily="var(--font-mono), monospace">{fmt(v)}</text>
        </g>
      ))}

      {/* month ticks */}
      {monthTicks.map(t => (
        <text key={t.i} x={x(t.i)} y={H - 8} fontSize="11" fill="var(--faint)" textAnchor="middle"
          fontFamily="var(--font-mono), monospace">{t.label}</text>
      ))}

      {/* investigated-window band */}
      {wStart >= 0 && wStart < wEnd ? (
        <rect x={x(wStart)} y={PAD.top - 4} width={x(wEnd) - x(wStart)} height={innerH + 8}
          fill={deltaColor} opacity="0.09" />
      ) : null}
      {wStart >= 0 && wStart < wEnd ? (
        <path d={`M${x(wStart)} ${PAD.top - 4} V${PAD.top + innerH + 4}`} stroke={deltaColor} strokeWidth="1" strokeDasharray="3 4" opacity="0.7" />
      ) : null}

      {/* price line */}
      <path d={area} fill="url(#pc-fill)" />
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

      {/* window segment re-stroked in the semantic color */}
      {wStart >= 0 && wStart < wEnd ? (
        <path
          d={bars.slice(wStart).map((b, i) => `${i === 0 ? 'M' : 'L'}${x(wStart + i).toFixed(1)} ${y(b.c).toFixed(1)}`).join(' ')}
          fill="none" stroke={deltaColor} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"
        />
      ) : null}

      {/* last close marker + label */}
      <circle cx={x(bars.length - 1)} cy={y(lastBar.c)} r="4" fill={deltaColor} />
      <text x={PAD.left + innerW + 8} y={y(lastBar.c) + 4} fontSize="12" fontWeight="600" fill={deltaColor}
        fontFamily="var(--font-mono), monospace">{fmt(lastBar.c)}</text>
    </svg>
  );
}
