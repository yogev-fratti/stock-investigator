import type { Verdict } from '@/lib/db';
import type { MoveData } from '@/lib/yahoo';

export const VERDICT_HE: Record<Verdict, string> = {
  company: 'סיפור של החברה',
  sector: 'סיפור של הסקטור',
  macro: 'סיפור של כל השוק',
  technical: 'תנועה טכנית',
};

export const RANGE_HE: Record<string, string> = { day: 'היום', week: 'השבוע', month: 'החודש', halfyear: 'חצי שנה', year: 'שנה אחרונה' };

export const CAUSE_HE: Record<string, string> = {
  earnings: 'דוח כספי / תחזית',
  analyst: 'פעולת אנליסטים',
  rumor: 'שמועה',
  legal: 'משפטי / רגולציה',
  politics: 'פוליטיקה / ממשל',
  macro: 'אירוע מאקרו',
  product: 'מוצר / חוזה / עסקה',
  insider: 'בכירים / בעלות',
  flows: 'מדדים / זרימות',
  'sector-event': 'אירוע בסקטור',
  squeeze: 'שורט סקוויז',
  technical: 'טכני בלבד',
  unknown: 'גורם לא אותר',
};

export function VerdictBadge({ verdict }: { verdict: Verdict; small?: boolean }) {
  return (
    <span className={`badge verdict-${verdict}`}>
      {VERDICT_HE[verdict]}
    </span>
  );
}

export function fmtPct(pct: number | null): string {
  if (pct === null) return 'נתון לא זמין';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export function pctClass(pct: number | null): string {
  if (pct === null) return 'na';
  return pct >= 0 ? 'pos' : 'neg';
}

export function fmtUsd(v: number | null): string {
  if (v === null) return 'נתון לא זמין';
  const sign = v > 0 ? '+' : v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toFixed(0)}`;
}

export function MoveStat({ label, move, sub }: { label: string; move: MoveData | null; sub?: string }) {
  const pct = move?.movePct ?? null;
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className={`value num ${pctClass(pct)}`}>{fmtPct(pct)}</div>
      {sub ? <div className="sub">{sub}</div> : null}
    </div>
  );
}

export interface CompareRow {
  /** Hebrew label for the row */
  name: string;
  /** ticker/ETF symbol shown in mono, LTR */
  symbol?: string;
  /** small grey line under the name */
  sub?: string;
  pct: number | null;
  /** the investigated stock — gets the outlined bar */
  lead?: boolean;
}

/**
 * Diverging bar chart: every row shares one scale and one zero axis, so the
 * "did it move more than its sector / the market?" question is answered by
 * bar length alone — no mental arithmetic across three separate cards.
 * Bars grow right for gains and left for losses (physical direction, on
 * purpose: that convention is the same in RTL and LTR finance UIs).
 */
export function CompareBars({ rows, foot }: { rows: CompareRow[]; foot?: string[] }) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r.pct ?? 0)));
  return (
    <div>
      {rows.map((r, i) => {
        const pct = r.pct;
        const width = pct === null ? 0 : (Math.abs(pct) / max) * 50;
        const up = (pct ?? 0) >= 0;
        return (
          <div className="cmp-row" key={i}>
            <div className="cmp-name">
              {r.symbol ? <span className="tk">{r.symbol}</span> : null}
              {r.symbol ? ' ' : null}
              {r.name}
              {r.sub ? <span className="sub">{r.sub}</span> : null}
            </div>
            <div className="cmp-track">
              {pct !== null ? (
                <span
                  className={`bar-fill ${up ? 'pos' : 'neg'}${r.lead ? ' lead' : ''}`}
                  style={{
                    [up ? 'left' : 'right']: '50%',
                    width: `${width}%`,
                    ['--origin' as string]: up ? 'left' : 'right',
                    animationDelay: `${0.1 + i * 0.09}s`,
                  }}
                />
              ) : null}
            </div>
            <div className={`cmp-val ${pctClass(pct)}`}>{fmtPct(pct)}</div>
          </div>
        );
      })}
      {foot && foot.length > 0 ? (
        <p className="compare-foot">{foot.map((f, i) => <span key={i}>{f}</span>)}</p>
      ) : null}
    </div>
  );
}
