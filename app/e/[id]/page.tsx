'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Explanation, Verdict, Range } from '@/lib/db';
import type { MoveData, IntradayInfo, ExtendedHours } from '@/lib/yahoo';
import type { Fundamentals } from '@/lib/fundamentals';
import type { PeersInfo, Investigation } from '@/lib/detective';
import { CompareBars, fmtPct, pctClass, RANGE_HE, VERDICT_HE, CAUSE_HE } from '@/app/components/ui';
import { PriceChart } from '@/app/components/PriceChart';
import type { FollowUp } from '@/lib/db';

interface Summary {
  numbers: { ticker: MoveData; sector: MoveData | null; spy: MoveData; competitors: MoveData[] };
  intraday?: IntradayInfo | null;
  extended?: ExtendedHours | null;
  marketExtended?: ExtendedHours | null;
  fundamentals?: Fundamentals | null;
  peers: PeersInfo;
  investigation: Investigation;
}

interface ApiExplanation extends Explanation { summary: Summary | null; followUps?: FollowUp[]; }

const STAGES: { key: string; label: string }[] = [
  { key: 'numbers', label: 'שולף מספרים אמיתיים מ-Yahoo Finance' },
  { key: 'peers', label: 'מזהה את הסקטור והמתחרות' },
  { key: 'peer-numbers', label: 'מודד את הסקטור והמתחרות' },
  { key: 'research', label: 'קורא חדשות ופותח כתבות — החלק הארוך' },
];

const EXT_LABEL: Record<ExtendedHours['kind'], string> = {
  pre: 'עכשיו בפרי־מרקט', post: 'עכשיו באפטר־מרקט', futures: 'עכשיו בחוזים העתידיים',
};

const CONFIDENCE_HE: Record<string, string> = { high: 'ביטחון גבוה', medium: 'ביטחון בינוני', low: 'ביטחון נמוך' };

// Raw exception texts are useless to a Hebrew speaker — map the known
// failure shapes to honest copy, keep the original as small print.
function hebrewError(msg: string | null): { main: string; detail?: string } {
  if (!msg) return { main: 'החקירה נכשלה מסיבה לא ידועה' };
  if (/נתון לא זמין|נקטעה|בוטלה|התנתק/.test(msg)) return { main: msg };
  if (/exited 143/.test(msg)) return { main: 'החקירה לקחה יותר מדי זמן ונעצרה — שווה לנסות שוב', detail: msg };
  if (/exited \d+/.test(msg)) return { main: 'החוקר נתקל בתקלה זמנית — ניסיון נוסף בדרך כלל פותר', detail: msg };
  if (/failed to parse|no JSON/.test(msg)) return { main: 'החוקר החזיר תשובה לא תקינה — נסה שוב', detail: msg };
  return { main: 'החקירה נכשלה', detail: msg };
}

function ageSeconds(askedAt: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(askedAt.replace(' ', 'T') + 'Z').getTime()) / 1000));
}

function fmtClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtWhen(askedAt: string): string {
  return new Date(askedAt.replace(' ', 'T') + 'Z').toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
}


const CONF_LEVEL: Record<string, number> = { high: 3, medium: 2, low: 1 };

// The verdict is the headline finding, so it gets an instrument-panel block —
// label, a 3-segment confidence meter, and the hue that keys every other
// verdict-colored element on the page.
function VerdictBlock({ verdict, confidence }: { verdict: Verdict; confidence?: string | null }) {
  const lit = confidence ? CONF_LEVEL[confidence] ?? 0 : 0;
  return (
    <div className={`verdict-block verdict-${verdict}`}>
      <span className="vb-eyebrow">
        <span>VERDICT</span>
        <span>{verdict.toUpperCase()}</span>
      </span>
      <span className="vb-label">{VERDICT_HE[verdict]}</span>
      {lit > 0 ? (
        <>
          <span className="vb-meter" aria-hidden="true">
            {[1, 2, 3].map(i => <i key={i} className={i <= lit ? 'lit' : ''} />)}
          </span>
          <span className="vb-conf">{CONFIDENCE_HE[confidence!]}</span>
        </>
      ) : null}
    </div>
  );
}

export default function AnswerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [row, setRow] = useState<ApiExplanation | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busyAction, setBusyAction] = useState(false);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');

  useEffect(() => {
    let stop = false;
    async function poll() {
      try {
        const res = await fetch(`/api/explanations/${id}`, { cache: 'no-store' });
        if (res.status === 404) { setNotFound(true); return; }
        const json: ApiExplanation = await res.json();
        if (stop) return;
        setRow(json);
        if (json.status === 'pending') setTimeout(poll, 2500);
      } catch {
        if (!stop) setTimeout(poll, 4000);
      }
    }
    poll();
    return () => { stop = true; };
  }, [id]);

  // live elapsed clock while pending
  useEffect(() => {
    if (!row || row.status !== 'pending') return;
    setElapsed(ageSeconds(row.asked_at));
    const t = setInterval(() => setElapsed(ageSeconds(row.asked_at)), 1000);
    return () => clearInterval(t);
  }, [row?.status, row?.asked_at]);

  async function rerun(ticker: string, range: Range) {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const res = await fetch('/api/investigate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticker, range, force: true }),
      });
      const json = await res.json();
      if (res.ok) {
        router.push(`/e/${json.id}`);
        setRow(null);
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || asking) return;
    setAsking(true);
    setAskError('');
    try {
      const res = await fetch(`/api/explanations/${id}/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAskError(json.error ?? 'משהו השתבש, נסה שוב');
      } else {
        setRow(r => (r ? { ...r, followUps: json.followUps } : r));
        setQuestion('');
      }
    } catch {
      setAskError('השרת לא מגיב, נסה שוב');
    } finally {
      setAsking(false);
    }
  }

  async function cancel() {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await fetch(`/api/explanations/${id}/cancel`, { method: 'POST' });
    } finally {
      setBusyAction(false);
    }
  }

  if (notFound) {
    return (
      <main className="error-card">
        <h2>התיק לא נמצא בארכיון</h2>
        <Link href="/" className="cta">פתח תיק חדש</Link>
      </main>
    );
  }

  if (!row || row.status === 'pending') {
    const stageIdx = row?.stage ? STAGES.findIndex(s => s.key === row.stage) : -1;
    return (
      <main className="terminal" aria-live="polite">
        <div className="scanbar" />
        <div className="terminal-head">
          <div className="dots"><span /><span /><span /></div>
          <span className="terminal-title">
            תיק <span className="num">#{id}</span> {row ? <>· <span className="num">{row.ticker}</span></> : null} · חקירה פעילה
          </span>
          <span className="terminal-elapsed num">{fmtClock(elapsed)}</span>
        </div>
        <div className="terminal-body">
          <p className="terminal-note">
            {elapsed > 240
              ? 'עדיין רץ — חקירות עמוקות יכולות לקחת כמה דקות טובות. אפשר לבטל ולנסות שוב.'
              : elapsed > 90
                ? 'לוקח קצת יותר מהרגיל — החוקר כנראה פותח וקורא כתבות.'
                : 'המחקר לוקח בדרך כלל כמה דקות — החוקר עובר על חדשות אמיתיות, לא ממציא.'}
          </p>
          {STAGES.map((s, i) => {
            const state = i < stageIdx ? 'done' : i === stageIdx ? 'now' : '';
            return (
              <div key={s.key} className={`tline ${state}`}>
                {/* non-directional glyphs on purpose: '>' visually flips in RTL */}
                <span className="prompt">{state === 'done' ? '✓' : state === 'now' ? '●' : '·'}</span>
                <span>
                  {s.label}
                  {state === 'now' ? <span className="cursor" /> : null}
                </span>
              </div>
            );
          })}
          {row ? (
            <button className="cancel-btn" onClick={cancel} disabled={busyAction}>בטל חקירה</button>
          ) : null}
        </div>
      </main>
    );
  }

  if (row.status === 'error') {
    const err = hebrewError(row.error_message);
    return (
      <main className="error-card">
        <h2>החקירה נעצרה</h2>
        <p>{err.main}</p>
        {err.detail ? <p className="error-detail num">{err.detail.slice(0, 160)}</p> : null}
        <div className="error-actions">
          <button className="cta" onClick={() => rerun(row.ticker, row.range)} disabled={busyAction}>
            {busyAction ? 'פותח תיק...' : `חקור שוב את ${row.ticker}`}
          </button>
          <Link href="/" className="navlink">תיק חדש</Link>
        </div>
      </main>
    );
  }

  const s = row.summary!;
  const inv = s.investigation;
  const rangeHe = RANGE_HE[row.range] ?? row.range;
  // matches FETCH_RANGE in lib/yahoo.ts: the chart shows the whole fetched history
  const chartSpan = row.range === 'year' ? { he: 'שנתיים', en: '2Y' }
    : row.range === 'halfyear' ? { he: 'שנה', en: '1Y' }
    : { he: '3 חודשים', en: '3MO' };
  const caseNo = String(row.id).padStart(3, '0');
  const t = s.numbers.ticker;
  const from52wHigh = t.endPrice !== null && t.fiftyTwoWeekHigh ? ((t.endPrice - t.fiftyTwoWeekHigh) / t.fiftyTwoWeekHigh) * 100 : null;

  return (
    <main>
      <div className="case-head">
        <div className="case-id-block">
          <span className="eyebrow">CASE #{caseNo} // CLOSED</span>
          <h1>{row.ticker}</h1>
        </div>
        <span className={`case-move num ${pctClass(t.movePct)}`}>
          {fmtPct(t.movePct)}
        </span>
        <VerdictBlock verdict={row.verdict as Verdict} confidence={inv.confidence} />
      </div>

      {s.extended ? (
        <div className="moment-line ext-line">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4" /><circle cx="12" cy="12" r="4" />
          </svg>
          <span>
            {EXT_LABEL[s.extended.kind]}: <b className={`num ${pctClass(s.extended.movePct)}`}>{fmtPct(s.extended.movePct)}</b>
            {s.extended.kind === 'futures' ? <> <span className="num">({s.extended.sourceSymbol})</span></> : null}
            {' '}מהסגירה האחרונה
            <span className="moment-split"> · <span className="num">{s.extended.asOf.slice(11)}</span> שעון ניו-יורק</span>
            {s.marketExtended ? (
              <span className="moment-split"> · חוזי S&amp;P 500 <span className={`num ${pctClass(s.marketExtended.movePct)}`}>{fmtPct(s.marketExtended.movePct)}</span></span>
            ) : null}
          </span>
        </div>
      ) : null}

      {inv.tldr ? <p className="tldr">{inv.tldr}</p> : null}

      {inv.cause && inv.cause.type !== 'unknown' ? (
        <div className="cause-line">
          <span className="cause-chip">{CAUSE_HE[inv.cause.type] ?? inv.cause.type}</span>
          {inv.cause.detail ? <span className="cause-detail">{inv.cause.detail}</span> : null}
        </div>
      ) : null}

      {inv.keyPoints && inv.keyPoints.length > 0 ? (
        <ul className="key-points">
          {inv.keyPoints.map((k, i) => <li key={i}>{k}</li>)}
        </ul>
      ) : null}

      {inv.behindScenes ? (
        <section className="behind">
          <div className="behind-head">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" />
            </svg>
            <span>מה עומד מאחורי הקלעים</span>
          </div>
          <p>{inv.behindScenes}</p>
        </section>
      ) : null}

      {s.fundamentals && !s.fundamentals.error && (s.fundamentals.daysToEarnings !== null || s.fundamentals.analystActions.length > 0) ? (
        <div className="facts-line">
          {s.fundamentals.daysToEarnings !== null ? (
            <span className="fact-chip">
              {s.fundamentals.daysToEarnings > 0
                ? <>דוח קרוב בעוד <b>{s.fundamentals.daysToEarnings}</b> ימים <span className="num">({s.fundamentals.nextEarnings})</span></>
                : s.fundamentals.daysToEarnings === 0
                  ? <>דוח <b>היום</b></>
                  : <>דוח אחרון לפני <b>{-s.fundamentals.daysToEarnings}</b> ימים <span className="num">({s.fundamentals.lastEarnings})</span></>}
            </span>
          ) : null}
          {s.fundamentals.analystActions.slice(0, 2).map((a, i) => (
            <span key={i} className={`fact-chip ${a.changed ? 'fact-change' : ''}`}>
              {a.firm}: {a.changed ? <>{a.from} → <b>{a.to}</b></> : <>אישרר {a.to}</>} <span className="num">({a.date})</span>
            </span>
          ))}
        </div>
      ) : null}

      {s.intraday && !s.intraday.error && s.intraday.sharpStart ? (
        <div className="moment-line">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" />
          </svg>
          <span>
            הרגע החם: <b className="num">{s.intraday.sharpStart}–{s.intraday.sharpEnd}</b> (שעון ניו-יורק)
            {s.intraday.sharpMovePct !== null ? <> · <b className={`num ${pctClass(s.intraday.sharpMovePct)}`}>{fmtPct(s.intraday.sharpMovePct)}</b> ברבע שעה</> : null}
            {s.intraday.gapPct !== null && s.intraday.intradayPct !== null ? (
              <span className="moment-split"> · גאפ לילה <span className={`num ${pctClass(s.intraday.gapPct)}`}>{fmtPct(s.intraday.gapPct)}</span> · במהלך היום <span className={`num ${pctClass(s.intraday.intradayPct)}`}>{fmtPct(s.intraday.intradayPct)}</span></span>
            ) : null}
          </span>
        </div>
      ) : null}

      <p className="answer-sub">
        טווח: {rangeHe}
        {t.windowStart && t.windowEnd ? <> · ימי מסחר <span className="num">{t.windowStart}</span> עד <span className="num">{t.windowEnd}</span></> : null}
        {' '}· נפתח ב-{fmtWhen(row.asked_at)}
      </p>

      <details className="report-expand">
        <summary>
          <span>כל הפרטים והראיות</span>
          <span className="expand-hint">מספרים · גרף · חדשות · מתחרות</span>
        </summary>

        <section className="compare">
          <div className="compare-head">
            <h2>המניה מול הסקטור מול השוק</h2>
            <span className="eyebrow">BENCHMARK // {row.range.toUpperCase()}</span>
          </div>
          <CompareBars
            rows={[
              { name: rangeHe, symbol: row.ticker, pct: t.movePct, lead: true },
              { name: 'הסקטור', symbol: s.peers.sectorEtf, sub: s.peers.sectorNameHe, pct: s.numbers.sector?.movePct ?? null },
              { name: 'השוק כולו', symbol: 'SPY', sub: 'S&P 500', pct: s.numbers.spy?.movePct ?? null },
            ]}
            foot={[
              ...(t.volumeRatio !== null ? [`ווליום פי ${t.volumeRatio.toFixed(1)} מהממוצע`] : []),
              ...(from52wHigh !== null ? [`${from52wHigh.toFixed(0)}% מהשיא השנתי`] : []),
            ]}
          />
        </section>

        {t.bars && t.bars.length > 5 ? (
          <section className="section chart-section">
            <div className="section-head">
              <h2>תמונת {chartSpan.he}</h2>
              <span className="eyebrow">PRICE // {chartSpan.en}</span>
            </div>
            <PriceChart bars={t.bars} windowStart={t.windowStart} windowEnd={t.windowEnd} movePct={t.movePct} label={chartSpan.he} />
          </section>
        ) : null}

        {inv.story.length > 0 ? (
          <section className="section story">
            <div className="section-head">
              <h2>הרחבה</h2>
              <span className="eyebrow">THE STORY</span>
            </div>
            {inv.story.map((p, i) => <p key={i}>{p}</p>)}
          </section>
        ) : null}

        <section className="section">
          <div className="section-head">
            <h2>עדויות מהשטח</h2>
            <span className="eyebrow">EVIDENCE // PRESS</span>
          </div>
          {inv.news.length === 0 ? (
            <p className="honest-note">{inv.noNewsNote ?? 'לא נמצאו חדשות רלוונטיות לתקופה הזאת — ביושר.'}</p>
          ) : (
            inv.news.map((n, i) => (
              <a key={i} className="news-item" href={n.url} target="_blank" rel="noopener noreferrer">
                <div className="title">{n.title}</div>
                <div className="meta"><span>{n.source}</span><span>·</span><span>{n.date}</span></div>
              </a>
            ))
          )}
          {inv.news.length > 0 && inv.noNewsNote ? <p className="honest-note" style={{ marginTop: 10 }}>{inv.noNewsNote}</p> : null}
        </section>

        <section className="section">
          <div className="section-head">
            <h2>בדיקה מוצלבת</h2>
            <span className="eyebrow">CROSS-CHECK // PEERS</span>
          </div>
          <table className="peers">
            <thead>
              <tr><th>טיקר</th><th>תנועה {rangeHe}</th></tr>
            </thead>
            <tbody>
              {/* `.num` forces direction:ltr — keep it on the inner span so the
                  cell itself stays RTL and the value lines up with its header */}
              {s.numbers.competitors.map((c) => (
                <tr key={c.symbol}>
                  <td><span className="num" style={{ fontWeight: 600 }}>{c.symbol}</span></td>
                  <td><span className={`num ${pctClass(c.movePct)}`}>{fmtPct(c.movePct)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {inv.competitorsNote ? <p className="honest-note" style={{ marginTop: 12 }}>{inv.competitorsNote}</p> : null}
        </section>
      </details>

      <section className="section">
        <div className="section-head">
          <h2>שאלה לחוקר</h2>
          <span className="eyebrow">FOLLOW-UP</span>
        </div>
        {(row.followUps ?? []).map((f, i) => (
          <div key={i} className="followup">
            <p className="followup-q">{f.q}</p>
            <p className="followup-a">{f.a}</p>
          </div>
        ))}
        <form className="ask-form" onSubmit={ask}>
          <input
            className="ask-input"
            placeholder="שאלת המשך על התיק... (למשל: ומה עם המכירות בסין?)"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={400}
            disabled={asking}
          />
          <button className="cta ask-btn" type="submit" disabled={asking || !question.trim()}>
            {asking ? 'החוקר בודק...' : 'שאל'}
          </button>
        </form>
        {asking ? <p className="honest-note" style={{ marginTop: 10 }}>זה יכול לקחת עד דקה — החוקר עונה מתוך התיק, ואם צריך גם בודק ברשת.</p> : null}
        {askError ? <p className="form-error" style={{ marginTop: 10 }}>{askError}</p> : null}
      </section>

      <div className="case-actions">
        <Link href={`/journal/${row.ticker}`} className="navlink">כל התיקים של {row.ticker}</Link>
        <button className="navlink rerun-btn" onClick={() => rerun(row.ticker, row.range)} disabled={busyAction}>
          {busyAction ? 'פותח תיק...' : 'חקור מחדש עכשיו'}
        </button>
      </div>

      <p className="stamp-footer">
        SOURCE: {t.source} · FETCHED {new Date(t.fetchedAt).toLocaleString('he-IL')}
      </p>
    </main>
  );
}
