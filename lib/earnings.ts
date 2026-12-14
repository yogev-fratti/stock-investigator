import { fetchMove, fetchIntraday, isTransient, type MoveData } from './yahoo';
import { fetchFundamentals, type Fundamentals } from './fundamentals';
import { runClaudeWithRetry, parseJsonObject, WEBSEARCH_ARGS } from './claude_cli';
import { earningsPrepPrompt, earningsGradePrompt } from './prompts';
import {
  updateEarningsStage, finishPrep, finishGrade, failEarnings,
  getEarningsCard, type EarningsCard,
} from './db';
import type { NewsItem, Confidence } from './detective';
import { nyDate } from './clock';

export interface KeyNumber { label: string; consensus: string; why: string; }
export interface EarningsPrep {
  companyHe: string;
  whenHe: string;
  background: string;
  consensus: string;
  watchBull: string[];
  watchBear: string[];
  keyNumbers: KeyNumber[];
  guidanceNote: string;
  whatMoves: string;
  confidence: Confidence;
  sources: NewsItem[];
}

export type Grade = 'good' | 'mixed' | 'bad';
export interface ScoreRow { metric: string; expected: string; actual: string; verdict: 'beat' | 'miss' | 'inline'; }
export interface EarningsGrade {
  grade: Grade;
  headline: string;
  scorecard: ScoreRow[];
  guidanceResult: string;
  bullBearCheck: string;
  whatHappened: string;
  stockReaction: string;
  confidence: Confidence;
  sources: NewsItem[];
}

// Whole days between two 'YYYY-MM-DD' dates (absolute). Used to check the graded
// session is actually the report-reaction day and not some unrelated later day.
function daysBetween(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`), tb = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return Infinity;
  return Math.abs(tb - ta) / 86_400_000;
}

function strList(v: unknown, cap = 6): string[] {
  return Array.isArray(v) ? v.map(String).map(s => s.trim()).filter(Boolean).slice(0, cap) : [];
}

function sourceList(v: unknown): NewsItem[] {
  return (Array.isArray(v) ? v : [])
    .filter((n: unknown): n is NewsItem => !!n && typeof (n as NewsItem).url === 'string' && (n as NewsItem).url.startsWith('http'))
    .map((n: NewsItem) => ({ title: String(n.title ?? ''), date: String(n.date ?? ''), source: String(n.source ?? ''), url: n.url }));
}

function conf(v: unknown): Confidence {
  return v === 'high' || v === 'low' ? v : 'medium';
}

export function parseEarningsPrep(raw: string): EarningsPrep {
  const o = parseJsonObject(raw);
  const watchBull = strList(o.watch_bull);
  const watchBear = strList(o.watch_bear);
  if (watchBull.length === 0 && watchBear.length === 0) throw new Error('prep: no watch items');
  const keyNumbers: KeyNumber[] = (Array.isArray(o.key_numbers) ? o.key_numbers : [])
    .map((k: Record<string, unknown>) => ({
      label: String(k?.label ?? '').trim(),
      consensus: String(k?.consensus ?? '').trim(),
      why: String(k?.why ?? '').trim(),
    }))
    .filter((k: KeyNumber) => k.label)
    .slice(0, 5);
  return {
    companyHe: typeof o.company_he === 'string' ? o.company_he.trim() : '',
    whenHe: typeof o.when_he === 'string' ? o.when_he.trim() : '',
    background: typeof o.background === 'string' ? o.background.trim() : '',
    consensus: typeof o.consensus === 'string' ? o.consensus.trim() : '',
    watchBull,
    watchBear,
    keyNumbers,
    guidanceNote: typeof o.guidance_note === 'string' ? o.guidance_note.trim() : '',
    whatMoves: typeof o.what_moves === 'string' ? o.what_moves.trim() : '',
    confidence: conf(o.confidence),
    sources: sourceList(o.sources),
  };
}

export function parseEarningsGrade(raw: string): EarningsGrade {
  const o = parseJsonObject(raw);
  const grade: Grade = o.grade === 'good' || o.grade === 'bad' ? o.grade : 'mixed';
  const scorecard: ScoreRow[] = (Array.isArray(o.scorecard) ? o.scorecard : [])
    .map((r: Record<string, unknown>) => ({
      metric: String(r?.metric ?? '').trim(),
      expected: String(r?.expected ?? '').trim(),
      actual: String(r?.actual ?? '').trim(),
      verdict: r?.verdict === 'beat' || r?.verdict === 'miss' ? r.verdict : 'inline',
    }))
    .filter((r: ScoreRow) => r.metric)
    .slice(0, 5) as ScoreRow[];
  const headline = typeof o.headline === 'string' && o.headline.trim() ? o.headline.trim() : '';
  if (!headline && scorecard.length === 0) throw new Error('grade: empty');
  return {
    grade,
    headline,
    scorecard,
    guidanceResult: typeof o.guidance_result === 'string' ? o.guidance_result.trim() : '',
    bullBearCheck: typeof o.bull_bear_check === 'string' ? o.bull_bear_check.trim() : '',
    whatHappened: typeof o.what_happened === 'string' ? o.what_happened.trim() : '',
    stockReaction: typeof o.stock_reaction === 'string' ? o.stock_reaction.trim() : '',
    confidence: conf(o.confidence),
    sources: sourceList(o.sources),
  };
}

export interface PrepDeps {
  fetchMove: typeof fetchMove;
  fetchIntraday: typeof fetchIntraday;
  fetchFundamentals: typeof fetchFundamentals;
  runClaude: typeof runClaudeWithRetry;
}

function fundamentalsPayload(f: Fundamentals | null) {
  return f && !f.error ? {
    next_earnings: f.nextEarnings,
    last_earnings: f.lastEarnings,
    days_to_earnings: f.daysToEarnings,
    recent_analyst_actions: f.analystActions,
  } : null;
}

function technicalsPayload(m: MoveData) {
  return m.technicals ? {
    rsi14: m.technicals.rsi14,
    vs_sma50_pct: m.technicals.vsSma50Pct,
    pct_from_52w_high: m.technicals.pctFrom52wHigh,
    pct_from_52w_low: m.technicals.pctFrom52wLow,
  } : null;
}

// Prep pipeline. Owns the card lifecycle: every exit path ends in finishPrep or
// failEarnings — a card can never stay stuck in 'prepping'. Mirrors detective.ts.
export async function prepareCard(id: number, ticker: string, deps: Partial<PrepDeps> = {}): Promise<void> {
  const d: PrepDeps = { fetchMove, fetchIntraday, fetchFundamentals, runClaude: runClaudeWithRetry, ...deps };
  try {
    updateEarningsStage(id, 'numbers');
    const [move, fundamentals] = await Promise.all([
      d.fetchMove(ticker, 'day'),
      d.fetchFundamentals(ticker),
    ]);
    // Same distinction detective makes: a Yahoo hiccup is not a bad ticker.
    if (move.movePct === null && move.longName === null) {
      failEarnings(id, isTransient(move.error)
        ? `Yahoo לא הגיב כרגע (${move.error}). הטיקר ${ticker} תקין — נסה שוב עוד רגע.`
        : `נתון לא זמין: לא הצלחתי למשוך נתונים ל-${ticker} (${move.error ?? 'unknown'})`);
      return;
    }

    updateEarningsStage(id, 'research');
    const earningsDate = fundamentals && !fundamentals.error ? fundamentals.nextEarnings : null;
    const payload = JSON.stringify({
      ticker,
      company_name: move.longName,
      today: nyDate(),
      earnings_date: earningsDate,
      fundamentals: fundamentalsPayload(fundamentals),
      technicals: technicalsPayload(move),
    });
    const prep = await d.runClaude(earningsPrepPrompt(), payload, parseEarningsPrep, WEBSEARCH_ARGS);
    finishPrep(id, earningsDate, JSON.stringify(prep));
  } catch (e) {
    failEarnings(id, e instanceof Error ? e.message : String(e));
  }
}

// Grade pipeline. Reads the prep card back, measures the real post-report move,
// and scores it. Owns the lifecycle from 'grading' → 'graded'/'error'.
export async function gradeCard(id: number, deps: Partial<PrepDeps> = {}): Promise<void> {
  const d: PrepDeps = { fetchMove, fetchIntraday, fetchFundamentals, runClaude: runClaudeWithRetry, ...deps };
  try {
    const card = getEarningsCard(id);
    if (!card) return; // deleted mid-flight
    const prep: EarningsPrep | null = card.prep_json ? JSON.parse(card.prep_json) : null;

    updateEarningsStage(id, 'grade-numbers');
    // The reaction is TODAY's move, not a trailing week: a report released this
    // morning is fully in the day candle (open gap + intraday drift). Using
    // 'week' ended the window before the report and missed the whole move.
    // SPY is fetched alongside so the grade can tell a company-specific drop
    // from a market-wide one (never pin a macro selloff on the report).
    const [move, spyMove, intraday, fundamentals] = await Promise.all([
      d.fetchMove(card.ticker, 'day'),
      d.fetchMove('SPY', 'day'),
      d.fetchIntraday(card.ticker),
      d.fetchFundamentals(card.ticker),
    ]);
    // A report in the future can't be graded, and a Yahoo failure must never
    // produce a blind grade off a null number — fail honestly instead (data
    // integrity: null on failure, never fabricate).
    if (card.earnings_date && card.earnings_date > nyDate()) {
      failEarnings(id, `הדוח של ${card.ticker} עוד לא פורסם (${card.earnings_date}) — אין מה לדרג עדיין.`);
      return;
    }
    if (move.movePct === null) {
      failEarnings(id, isTransient(move.error)
        ? `Yahoo לא הגיב כרגע (${move.error}). נסה לדרג שוב עוד רגע.`
        : `נתון לא זמין: לא הצלחתי למשוך את תנועת ${card.ticker} (${move.error ?? 'unknown'})`);
      return;
    }
    // Is the measured day actually the report reaction? If the report is old and
    // today's candle is an unrelated session, the move must NOT be labeled "the
    // reaction" — flag it so the grade cites reported numbers, not this day's %.
    const moveIsReportDay = !!card.earnings_date &&
      !!move.windowEnd && move.windowEnd >= card.earnings_date &&
      daysBetween(card.earnings_date, move.windowEnd) <= 4;

    updateEarningsStage(id, 'grade-research');
    const payload = JSON.stringify({
      ticker: card.ticker,
      company_name: move.longName,
      today: nyDate(),
      earnings_date: card.earnings_date,
      // net reaction since the report (today's candle: gap + intraday)
      move_pct: move.movePct,
      // true only when the measured day IS the report-reaction session; when
      // false the move belongs to some later day and isn't the report's reaction
      move_is_report_reaction: moveIsReportDay,
      // market benchmark: lets the grade separate a company drop from a red tape
      move_vs_spy_pct: move.movePct !== null && spyMove.movePct !== null
        ? Number((move.movePct - spyMove.movePct).toFixed(2)) : null,
      spy_move_pct: spyMove.movePct,
      window_start: move.windowStart,
      window_end: move.windowEnd,
      // the swing behind the net number: a report that spiked then reversed nets
      // near zero but is NOT a quiet day — feed the gap/drift split so the grade
      // can read "opened up then sold off" instead of "barely moved"
      intraday: intraday && !intraday.error ? {
        sharpest_15min: intraday.sharpStart ? {
          from: intraday.sharpStart, to: intraday.sharpEnd, move_pct: intraday.sharpMovePct,
        } : null,
        overnight_gap_pct: intraday.gapPct,
        intraday_drift_pct: intraday.intradayPct,
      } : null,
      fundamentals: fundamentalsPayload(fundamentals),
      prep: prep ? {
        watch_bull: prep.watchBull,
        watch_bear: prep.watchBear,
        key_numbers: prep.keyNumbers,
        what_moves: prep.whatMoves,
      } : null,
    });
    const grade = await d.runClaude(earningsGradePrompt(), payload, parseEarningsGrade, WEBSEARCH_ARGS);
    finishGrade(id, JSON.stringify(grade));
  } catch (e) {
    failEarnings(id, e instanceof Error ? e.message : String(e));
  }
}

export type { EarningsCard };
