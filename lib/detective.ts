import { fetchMove, fetchIntraday, fetchExtendedHours, isTransient, slimMove, type MoveData, type IntradayInfo, type ExtendedHours } from './yahoo';
import { fetchFundamentals, type Fundamentals } from './fundamentals';
import { runClaudeWithRetry, parseJsonObject, WEBSEARCH_ARGS } from './claude_cli';
import { PEERS_PROMPT, researchPrompt } from './prompts';
import { updateStage, finishExplanation, failExplanation, type Range, type Verdict } from './db';
import { nyDate } from './clock';
import { endRun, startRun } from './running';

export interface PeersInfo { sectorEtf: string; sectorNameHe: string; competitors: string[]; }
export interface NewsItem { title: string; date: string; source: string; url: string; }
export type Confidence = 'high' | 'medium' | 'low';
export const CAUSE_TYPES = [
  'earnings', 'analyst', 'rumor', 'legal', 'politics', 'macro', 'product',
  'insider', 'flows', 'sector-event', 'squeeze', 'technical', 'unknown',
] as const;
export type CauseType = typeof CAUSE_TYPES[number];
export interface Investigation {
  verdict: Verdict;
  cause: { type: CauseType; detail: string };
  confidence: Confidence;
  tldr: string;
  behindScenes: string;
  keyPoints: string[];
  story: string[];
  news: NewsItem[];
  competitorsNote: string;
  noNewsNote?: string;
}

const TICKER_RE = /^[A-Z0-9.\-]{1,10}$/;

export function parsePeers(raw: string, selfTicker = ''): PeersInfo {
  const o = parseJsonObject(raw);
  if (typeof o.sector_etf !== 'string' || !TICKER_RE.test(o.sector_etf.toUpperCase().trim())) throw new Error('peers: missing sector_etf');
  if (!Array.isArray(o.competitors)) throw new Error('peers: missing competitors');
  const self = selfTicker.toUpperCase().trim();
  // Claude occasionally returns company names, duplicates, or the ticker
  // itself — keep only real distinct symbols so Yahoo doesn't 404.
  const competitors = [...new Set(
    o.competitors.map((c: unknown) => String(c).toUpperCase().trim()).filter((c: string) => TICKER_RE.test(c) && c !== self)
  )].slice(0, 4) as string[];
  if (competitors.length === 0) throw new Error('peers: no valid competitors');
  return {
    sectorEtf: o.sector_etf.toUpperCase().trim(),
    sectorNameHe: typeof o.sector_name_he === 'string' ? o.sector_name_he : '',
    competitors,
  };
}

export function parseInvestigation(raw: string): Investigation {
  const o = parseJsonObject(raw);
  if (!['company', 'sector', 'macro', 'technical'].includes(o.verdict)) throw new Error(`bad verdict: ${o.verdict}`);
  // story may be a single string (new tight format) or an array (older prompt).
  const story: string[] = Array.isArray(o.story)
    ? o.story.map(String).filter((s: string) => s.trim())
    : typeof o.story === 'string' && o.story.trim() ? [o.story.trim()] : [];
  if (story.length === 0 && !(typeof o.tldr === 'string' && o.tldr.trim())) throw new Error('missing story');
  const keyPoints: string[] = Array.isArray(o.key_points)
    ? o.key_points.map(String).map((s: string) => s.trim()).filter(Boolean).slice(0, 5)
    : [];
  const news: NewsItem[] = (Array.isArray(o.news) ? o.news : [])
    .filter((n: NewsItem) => n && typeof n.url === 'string' && n.url.startsWith('http'))
    .map((n: NewsItem) => ({ title: String(n.title), date: String(n.date), source: String(n.source), url: n.url }));
  const confidence: Confidence = ['high', 'medium', 'low'].includes(o.confidence) ? o.confidence : 'medium';
  const tldr = typeof o.tldr === 'string' && o.tldr.trim() ? o.tldr.trim() : String(story[0] ?? '').split('.')[0];
  const causeType: CauseType = (CAUSE_TYPES as readonly string[]).includes(o.cause_type) ? o.cause_type : 'unknown';
  return {
    verdict: o.verdict,
    cause: { type: causeType, detail: typeof o.cause_detail === 'string' ? o.cause_detail.trim() : '' },
    confidence,
    tldr,
    // "what's really behind this" — added 20/07; old rows have no such field
    behindScenes: typeof o.behind_scenes === 'string' ? o.behind_scenes.trim() : '',
    keyPoints,
    story,
    news,
    competitorsNote: typeof o.competitors_note === 'string' ? o.competitors_note : '',
    ...(typeof o.no_news_note === 'string' && o.no_news_note ? { noNewsNote: o.no_news_note } : {}),
  };
}

export interface Deps {
  fetchMove: typeof fetchMove;
  fetchIntraday: typeof fetchIntraday;
  fetchExtendedHours: typeof fetchExtendedHours;
  fetchFundamentals: typeof fetchFundamentals;
  runClaude: typeof runClaudeWithRetry;
}

const EXT_KIND_HE: Record<ExtendedHours['kind'], string> = {
  pre: 'פרי־מרקט', post: 'אפטר־מרקט', futures: 'חוזים עתידיים על המדד',
};

function extPayload(e: ExtendedHours) {
  return {
    session: EXT_KIND_HE[e.kind],
    symbol: e.sourceSymbol,
    move_pct_since_last_close: e.movePct,
    price: e.price,
    last_close_price: e.anchorPrice,
    as_of_ny: e.asOf,
  };
}

const RANGE_HE: Record<Range, string> = {
  day: 'היום האחרון', week: 'השבוע האחרון', month: 'החודש האחרון',
  halfyear: 'חצי השנה האחרונה', year: 'השנה האחרונה',
};

// Full detective pipeline. Owns the DB row lifecycle: every exit path ends in
// finishExplanation or failExplanation — a row can never stay stuck in pending.
// Order matters: the WebSearch research call receives ALL real numbers (ticker,
// SPY, sector ETF, competitors) so the verdict is grounded in measured moves.
export async function investigate(id: number, ticker: string, range: Range, deps: Partial<Deps> = {}): Promise<void> {
  const d: Deps = { fetchMove, fetchIntraday, fetchExtendedHours, fetchFundamentals, runClaude: runClaudeWithRetry, ...deps };
  // Registered for the whole pipeline so POST /cancel can SIGTERM the claude
  // child instead of letting it run to completion for a discarded result.
  const signal = startRun(id);
  try {
    updateStage(id, 'numbers');
    // intraday pinpointing only matters when investigating a single session
    const [tickerMove, spyMove, intraday, fundamentals] = await Promise.all([
      d.fetchMove(ticker, range),
      d.fetchMove('SPY', range),
      range === 'day' ? d.fetchIntraday(ticker) : Promise.resolve(null),
      d.fetchFundamentals(ticker),
    ]);
    if (tickerMove.movePct === null) {
      // A rate-limit or Yahoo outage is not the same as a ticker that doesn't
      // exist — saying "לא מצאתי" for a hiccup sent the user hunting for a typo
      // in a perfectly valid symbol.
      failExplanation(id, isTransient(tickerMove.error)
        ? `Yahoo לא הגיב כרגע (${tickerMove.error}). הטיקר ${ticker} תקין — נסה שוב עוד רגע.`
        : `נתון לא זמין: לא הצלחתי למשוך מחירים ל-${ticker} (${tickerMove.error ?? 'unknown'})`);
      return;
    }

    // Outside regular hours the last daily bar is already history: pre-market /
    // after-hours (or the index futures) is what's moving NOW. The market-wide
    // read (S&P futures) tells the researcher whether it's the stock or everyone.
    const lastSession = tickerMove.windowEnd;
    const [extended, marketExtended] = !tickerMove.marketOpenNow && lastSession
      ? await Promise.all([
          d.fetchExtendedHours(ticker, lastSession, tickerMove.endPrice),
          ticker === '^GSPC' ? Promise.resolve(null) : d.fetchExtendedHours('^GSPC', lastSession, null),
        ])
      : [null, null];

    updateStage(id, 'peers');
    const peers = await d.runClaude(PEERS_PROMPT, ticker, (raw: string) => parsePeers(raw, ticker), [], signal);

    updateStage(id, 'peer-numbers');
    const [sectorMove, ...competitorMoves] = await Promise.all([
      d.fetchMove(peers.sectorEtf, range),
      ...peers.competitors.map((c) => d.fetchMove(c, range)),
    ]);

    updateStage(id, 'research');
    const payload = JSON.stringify({
      ticker,
      company_name: tickerMove.longName,
      range,
      range_he: RANGE_HE[range],
      // calendar anchor — without it the investigator doesn't know which days it's investigating
      window_start: tickerMove.windowStart,
      window_end: tickerMove.windowEnd,
      // exchange calendar, not UTC — after 20:00 New York time UTC is already
      // tomorrow, which sent the investigator hunting for news on a future day
      today: nyDate(),
      market_open_now: tickerMove.marketOpenNow,
      move_vs_spy_pct: tickerMove.movePct !== null && spyMove.movePct !== null
        ? tickerMove.movePct - spyMove.movePct : null,
      // real earnings calendar + analyst rating actions (no invention needed)
      fundamentals: fundamentals && !fundamentals.error ? {
        next_earnings: fundamentals.nextEarnings,
        last_earnings: fundamentals.lastEarnings,
        days_to_earnings: fundamentals.daysToEarnings,
        recent_analyst_actions: fundamentals.analystActions,
      } : null,
      // real technical indicators computed in code (never let the model invent these)
      technicals: tickerMove.technicals ? {
        rsi14: tickerMove.technicals.rsi14,
        sma20: tickerMove.technicals.sma20,
        sma50: tickerMove.technicals.sma50,
        vs_sma50_pct: tickerMove.technicals.vsSma50Pct,
        pct_from_52w_high: tickerMove.technicals.pctFrom52wHigh,
        pct_from_52w_low: tickerMove.technicals.pctFrom52wLow,
      } : null,
      // "when exactly": sharpest 15-minute stretch + overnight-gap split, so
      // the researcher can match the headline of that exact moment
      intraday: intraday && !intraday.error ? {
        sharpest_15min: intraday.sharpStart ? {
          from: intraday.sharpStart, to: intraday.sharpEnd, move_pct: intraday.sharpMovePct,
          note: 'שעון הבורסה (ניו-יורק). חפש מה פורסם בדיוק בדקות האלה.',
        } : null,
        overnight_gap_pct: intraday.gapPct,
        intraday_drift_pct: intraday.intradayPct,
      } : null,
      extended_hours: extended ? extPayload(extended) : null,
      market_extended_hours: marketExtended ? extPayload(marketExtended) : null,
      numbers: {
        ticker: slimMove(tickerMove),
        sector: slimMove(sectorMove),
        spy: slimMove(spyMove),
        competitors: competitorMoves.map(c => slimMove(c)),
      },
      sector_name_he: peers.sectorNameHe,
    });
    const investigation = await d.runClaude(researchPrompt(), payload, parseInvestigation, WEBSEARCH_ARGS, signal);

    const summary = {
      numbers: { ticker: tickerMove, sector: sectorMove, spy: spyMove, competitors: competitorMoves },
      intraday,
      extended,
      marketExtended,
      fundamentals,
      peers,
      investigation,
    };
    finishExplanation(id, tickerMove.movePct, investigation.verdict, JSON.stringify(summary), JSON.stringify(investigation.news));
  } catch (e) {
    failExplanation(id, e instanceof Error ? e.message : String(e));
  } finally {
    endRun(id);
  }
}
