// Brand art for חוקר המניות.
// DetectiveGlyph — small mark (topbar / favicon source): tilted fedora inside a
// scope ring over three candles. HeroScene — the home-page scene: a candlestick
// chart under a floating scope that pins the anomaly candle, with a sweeping
// analysis beam and terminal-style readouts.

const V = '#8b7cff';       // brand violet
const V_HI = '#bcb2ff';
const V_DEEP = '#5b4ad9';
const DATA = '#22d3ee';    // cyan data chrome
const UP = '#2de0a5';
const DOWN = '#ff5c6e';
const GRID = '#18213a';
const DIM = '#59648a';

export function DetectiveGlyph({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="25" r="20.5" stroke={V} strokeWidth="1.6" strokeDasharray="24 9" strokeLinecap="round" opacity="0.85" />
      <circle cx="24" cy="25" r="16" stroke={DATA} strokeWidth="0.8" opacity="0.3" />
      <g transform="rotate(-9 24 18)">
        <path d="M14.5 20.5 C14.5 10.5 18.5 7.5 24 7.5 C29.5 7.5 33.5 10.5 33.5 20.5 Z" fill={V} />
        <path d="M15 17.5 h18" stroke="#05080f" strokeWidth="2.6" />
        <rect x="9.5" y="20" width="29" height="4" rx="1" fill={V_HI} />
      </g>
      <path d="M17 31.5v9" stroke={DIM} strokeWidth="1.3" strokeLinecap="round" />
      <rect x="15.4" y="33.5" width="3.2" height="4.5" rx="0.5" fill={DOWN} />
      <path d="M24 29.5v11" stroke={DIM} strokeWidth="1.3" strokeLinecap="round" />
      <rect x="22.4" y="32" width="3.2" height="5.5" rx="0.5" fill={DOWN} />
      <path d="M31 30.5v9" stroke={DIM} strokeWidth="1.3" strokeLinecap="round" />
      <rect x="29.4" y="32" width="3.2" height="5" rx="0.5" fill={UP} />
    </svg>
  );
}

interface Candle { x: number; wt: number; wb: number; bt: number; bh: number; up: boolean; }

const CANDLES: Candle[] = [
  { x: 46, wt: 176, wb: 236, bt: 190, bh: 32, up: true },
  { x: 86, wt: 160, wb: 226, bt: 172, bh: 36, up: false },
  { x: 126, wt: 186, wb: 250, bt: 198, bh: 38, up: true },
  { x: 166, wt: 172, wb: 224, bt: 182, bh: 28, up: false },
  { x: 206, wt: 150, wb: 214, bt: 162, bh: 36, up: true },
  { x: 330, wt: 148, wb: 216, bt: 158, bh: 40, up: false },
  { x: 370, wt: 168, wb: 238, bt: 180, bh: 40, up: true },
  { x: 410, wt: 160, wb: 218, bt: 168, bh: 30, up: true },
  { x: 450, wt: 178, wb: 234, bt: 186, bh: 30, up: false },
];

export function HeroScene() {
  return (
    <svg className="hero-scene" viewBox="0 0 520 320" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="hs-spike" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8ff5d6" />
          <stop offset="1" stopColor={UP} />
        </linearGradient>
        <radialGradient id="hs-halo">
          <stop offset="0" stopColor={UP} stopOpacity="0.3" />
          <stop offset="1" stopColor={UP} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hs-beam" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={DATA} stopOpacity="0" />
          <stop offset="0.5" stopColor={DATA} stopOpacity="0.13" />
          <stop offset="1" stopColor={DATA} stopOpacity="0" />
        </linearGradient>
        <clipPath id="hs-clip"><rect x="12" y="16" width="496" height="288" /></clipPath>
      </defs>

      {/* fine measurement grid */}
      <g stroke={GRID} strokeWidth="1" opacity="0.55">
        {[40, 80, 120, 160, 200, 240, 280].map(y => <path key={`h${y}`} d={`M12 ${y} H508`} />)}
        {[60, 120, 180, 240, 300, 360, 420, 480].map(x => <path key={`v${x}`} d={`M${x} 16 V304`} />)}
      </g>
      {/* frame corner ticks — instrument feel */}
      <g stroke={DATA} strokeWidth="1.4" opacity="0.45">
        <path d="M12 30 V16 H26" /><path d="M494 16 H508 V30" />
        <path d="M508 290 V304 H494" /><path d="M26 304 H12 V290" />
      </g>

      {/* sweeping analysis beam */}
      <g clipPath="url(#hs-clip)">
        <g className="beam">
          <rect x="248" y="16" width="24" height="288" fill="url(#hs-beam)" />
          <path d="M260 16 V304" stroke={DATA} strokeWidth="0.8" opacity="0.45" />
        </g>
      </g>

      {/* dotted trend line spiking into the anomaly */}
      <path d="M30 196 C110 192 170 200 236 192 C256 189 260 158 268 126 C275 98 288 100 306 132 C330 174 400 162 490 154"
        stroke={DIM} strokeWidth="1.4" strokeDasharray="1 7" strokeLinecap="round" opacity="0.65" />

      {/* ordinary candles, dimmed — the investigator ignores the routine */}
      <g opacity="0.5">
        {CANDLES.map(c => (
          <g key={c.x}>
            <path d={`M${c.x} ${c.wt}v${c.wb - c.wt}`} stroke={DIM} strokeWidth="1.6" strokeLinecap="round" />
            <rect x={c.x - 7} y={c.bt} width="14" height={c.bh} rx="1" fill={c.up ? '#1f7a5f' : '#8f4650'} />
          </g>
        ))}
      </g>

      {/* the anomaly candle — sharp green spike, glowing */}
      <ellipse cx="268" cy="148" rx="46" ry="66" fill="url(#hs-halo)" />
      <path d="M268 76 v150" stroke="#bdf7e4" strokeWidth="2" strokeLinecap="round" />
      <rect x="259" y="90" width="18" height="100" rx="1.5" fill="url(#hs-spike)" />
      <rect x="259" y="90" width="18" height="100" rx="1.5" stroke="#d1fae5" strokeWidth="0.8" opacity="0.55" />

      {/* scope pinned on the anomaly */}
      <g className="lens-float">
        <circle cx="268" cy="150" r="74" fill={V} opacity="0.05" />
        <circle cx="268" cy="150" r="74" stroke={V} strokeWidth="3" />
        <circle cx="268" cy="150" r="68" stroke={DATA} strokeWidth="0.8" opacity="0.35" strokeDasharray="3 6" />
        <circle cx="268" cy="150" r="62" stroke="#ffffff" strokeWidth="1" opacity="0.1" />
        {/* crosshair */}
        <path d="M268 108 v-16 M268 208 v16 M226 150 h-16 M310 150 h16" stroke={DATA} strokeWidth="1.4" opacity="0.85" />
        <circle cx="268" cy="150" r="3" stroke={DATA} strokeWidth="1.2" />
        {/* lens glint */}
        <path d="M218 118 A62 62 0 0 1 250 92" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" opacity="0.2" />
        {/* handle */}
        <path d="M322 203 L368 251" stroke={V} strokeWidth="13" strokeLinecap="round" />
        <path d="M326 207 L364 247" stroke={V_DEEP} strokeWidth="5" strokeLinecap="round" />
      </g>

      {/* readout: the question tag */}
      <g className="hero-tag">
        <path d="M150 262 L202 218" stroke={DATA} strokeWidth="1.2" opacity="0.7" />
        <rect x="60" y="250" width="126" height="34" rx="2" fill="#05080f" stroke={DATA} strokeWidth="1.1" opacity="0.95" />
        <text x="123" y="272" textAnchor="middle" fill={DATA} fontFamily="var(--font-mono), monospace" fontSize="14" fontWeight="600" letterSpacing="1">?למה</text>
      </g>

      {/* readout: anomaly stamp, pinned off the scope.
          direction="ltr" is required — the page is RTL and SVG text inherits it. */}
      <g opacity="0.92" direction="ltr">
        <path d="M332 96 L376 76" stroke={UP} strokeWidth="1.2" opacity="0.55" />
        <rect x="376" y="56" width="116" height="36" rx="2" fill="#05080f" stroke={UP} strokeWidth="1.1" />
        <text x="434" y="70" textAnchor="middle" fill={DIM} fontFamily="var(--font-mono), monospace" fontSize="8" letterSpacing="2.5">ANOMALY</text>
        <text x="434" y="85" textAnchor="middle" fill={UP} fontFamily="var(--font-mono), monospace" fontSize="13" fontWeight="700">+17.2%</text>
      </g>
    </svg>
  );
}
