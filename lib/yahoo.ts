import type { Range } from './db';

export interface MoveData {
  symbol: string;
  movePct: number | null;
  startPrice: number | null;
  endPrice: number | null;
  // Trading-calendar anchor of the measured window (ISO dates). Critical for
  // the research prompt: without them the investigator doesn't know which
  // days it is investigating.
  windowStart: string | null;
  windowEnd: string | null;
  // Window avg volume vs. the average of the bars BEFORE the window (the
  // window itself is excluded from the baseline). null for day-range while
  // the session is still open — a partial-day bar makes the ratio lie.
  volumeRatio: number | null;
  marketOpenNow: boolean;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  longName: string | null;
  currency: string | null;
  // Technical indicators computed IN CODE from the daily bars — real numbers,
  // never invented. Feeds the prompt so a 'technical' verdict cites facts.
  technicals: Technicals | null;
  source: 'Yahoo Finance';
  fetchedAt: string;
  // full daily closes of the fetched history — powers the case price chart.
  // Stripped from the research payload (see slimMove) so it never bloats the prompt.
  bars: { d: string; c: number }[];
  error?: string;
}

export interface Technicals {
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  vsSma50Pct: number | null;   // last close vs 50-day average, %
  pctFrom52wHigh: number | null;
  pctFrom52wLow: number | null;
}

function sma(closes: number[], n: number): number | null {
  if (closes.length < n) return null;
  const slice = closes.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / n;
}

// Wilder-free simple RSI over the last 14 deltas — enough to say "oversold/
// overbought" honestly without pretending to more precision than the data gives.
function rsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  const deltas: number[] = [];
  for (let i = closes.length - 14; i < closes.length; i++) deltas.push(closes[i] - closes[i - 1]);
  const gains = deltas.filter(d => d > 0).reduce((a, b) => a + b, 0) / 14;
  const losses = -deltas.filter(d => d < 0).reduce((a, b) => a + b, 0) / 14;
  if (losses === 0) return gains === 0 ? 50 : 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

function computeTechnicals(closes: number[], high: number | null, low: number | null): Technicals {
  const last = closes[closes.length - 1];
  const s50 = sma(closes, 50);
  return {
    rsi14: rsi14(closes) === null ? null : Math.round(rsi14(closes)! * 10) / 10,
    sma20: sma(closes, 20),
    sma50: s50,
    vsSma50Pct: s50 ? ((last - s50) / s50) * 100 : null,
    pctFrom52wHigh: high ? ((last - high) / high) * 100 : null,
    pctFrom52wLow: low ? ((last - low) / low) * 100 : null,
  };
}

// Prompt-friendly copy without the bar series.
export function slimMove(m: MoveData | null): Omit<MoveData, 'bars'> | null {
  if (!m) return null;
  const { bars: _bars, ...rest } = m;
  return rest;
}

const WINDOW: Record<Range, number> = { day: 1, week: 5, month: 21, halfyear: 126, year: 252 };

// How much daily history to pull: the window itself plus an equal-or-larger
// stretch before it (volume baseline + chart context). Short ranges keep the
// 3-month view the case chart was designed around.
export const FETCH_RANGE: Record<Range, '3mo' | '1y' | '2y'> = {
  day: '3mo', week: '3mo', month: '3mo', halfyear: '1y', year: '2y',
};

function empty(symbol: string, error: string): MoveData {
  return {
    symbol, movePct: null, startPrice: null, endPrice: null,
    windowStart: null, windowEnd: null,
    volumeRatio: null, marketOpenNow: false,
    fiftyTwoWeekHigh: null, fiftyTwoWeekLow: null, longName: null,
    technicals: null,
    currency: null, source: 'Yahoo Finance',
    fetchedAt: new Date().toISOString(), bars: [], error,
  };
}

// Rate limiting (429) and Yahoo's own 5xx blips are transient: the symbol is
// fine, the request just needs another go. A 404 (unknown ticker) is not — and
// must never be retried. Marked so the caller can tell the user the honest
// difference instead of "ticker not found" for what was really a hiccup.
export const TRANSIENT = /HTTP (429|5\d\d)|fetch failed|network|ETIMEDOUT|ECONNRESET|socket hang up|aborted|timed? ?out|The operation was aborted/i;

// Per-request ceiling. Without it a stalled Yahoo socket hangs on undici's ~5min
// default and freezes the whole pipeline on a "numbers"/"research" spinner.
export const YAHOO_TIMEOUT_MS = 8000;
const timeoutSignal = () => AbortSignal.timeout(YAHOO_TIMEOUT_MS);

export function isTransient(error: string | undefined | null): boolean {
  return !!error && TRANSIENT.test(error);
}

// One retry after a short pause. Deliberately not a longer backoff chain: an
// investigation already takes minutes and the user is watching a progress screen.
async function retryTransient<T extends { error?: string }>(attempt: () => Promise<T>, delayMs = 700): Promise<T> {
  const first = await attempt();
  if (!isTransient(first.error)) return first;
  await new Promise((r) => setTimeout(r, delayMs));
  return attempt();
}

function isoDate(epochSec: number | undefined): string | null {
  if (typeof epochSec !== 'number' || !Number.isFinite(epochSec)) return null;
  return new Date(epochSec * 1000).toISOString().slice(0, 10);
}

export interface IntradayInfo {
  // sharpest 15-minute stretch of the session, exchange-local clock (HH:MM)
  sharpStart: string | null;
  sharpEnd: string | null;
  sharpMovePct: number | null;
  // overnight gap (open vs previous close) vs. what happened during the day
  gapPct: number | null;
  intradayPct: number | null;
  error?: string;
}

const EMPTY_INTRADAY: IntradayInfo = {
  sharpStart: null, sharpEnd: null, sharpMovePct: null, gapPct: null, intradayPct: null,
};

// 5-minute bars of the latest session: pinpoints WHEN the move happened so the
// researcher can match the exact headline, and splits overnight gap from
// intraday drift. Never throws.
export async function fetchIntraday(symbol: string, fetchFn: typeof fetch = fetch): Promise<IntradayInfo> {
  return retryTransient(() => fetchIntradayOnce(symbol, fetchFn));
}

async function fetchIntradayOnce(symbol: string, fetchFn: typeof fetch): Promise<IntradayInfo> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m`;
  try {
    const res = await fetchFn(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: timeoutSignal() });
    if (!res.ok) return { ...EMPTY_INTRADAY, error: `HTTP ${res.status}` };
    const json = await res.json();
    const result = json?.chart?.result?.[0];
    const quote = result?.indicators?.quote?.[0];
    if (!result || !quote) return { ...EMPTY_INTRADAY, error: json?.chart?.error?.description ?? 'no intraday data' };

    const bars: { close: number; ts: number }[] = [];
    for (let i = 0; i < (quote.close?.length ?? 0); i++) {
      const c = quote.close[i];
      const ts = result.timestamp?.[i];
      if (typeof c === 'number' && Number.isFinite(c) && typeof ts === 'number') bars.push({ close: c, ts });
    }
    if (bars.length < 4) return { ...EMPTY_INTRADAY, error: `only ${bars.length} bars` };

    const gmtoffset = typeof result.meta?.gmtoffset === 'number' ? result.meta.gmtoffset : 0;
    const hhmm = (ts: number) => new Date((ts + gmtoffset) * 1000).toISOString().slice(11, 16);

    // sharpest move over a sliding 3-bar (15-minute) window
    let best = 0;
    let bestIdx = -1;
    for (let i = 0; i + 3 < bars.length; i++) {
      const pct = ((bars[i + 3].close - bars[i].close) / bars[i].close) * 100;
      if (Math.abs(pct) > Math.abs(best)) { best = pct; bestIdx = i; }
    }

    // The true 09:30 session open, not the first 5-min bar's close (~09:35):
    // using the bar close mislabels the first five minutes' move as the overnight
    // gap and can flip the "opened up then sold off" read. Fall back to the bar
    // only if Yahoo omits the meta open.
    const metaOpen = typeof result.meta?.regularMarketOpen === 'number' && Number.isFinite(result.meta.regularMarketOpen)
      ? result.meta.regularMarketOpen : null;
    const open = metaOpen ?? bars[0].close;
    const last = bars[bars.length - 1].close;
    const prevClose = typeof result.meta?.chartPreviousClose === 'number' ? result.meta.chartPreviousClose : null;

    return {
      sharpStart: bestIdx >= 0 ? hhmm(bars[bestIdx].ts) : null,
      sharpEnd: bestIdx >= 0 ? hhmm(bars[bestIdx + 3].ts) : null,
      sharpMovePct: bestIdx >= 0 ? best : null,
      gapPct: prevClose ? ((open - prevClose) / prevClose) * 100 : null,
      intradayPct: ((last - open) / open) * 100,
    };
  } catch (e) {
    return { ...EMPTY_INTRADAY, error: e instanceof Error ? e.message : String(e) };
  }
}

// Cash indices don't trade outside the session — what moves overnight is their
// futures contract. VIX has no clean equivalent, so it gets no extended read.
export const INDEX_FUTURES: Record<string, string> = {
  '^GSPC': 'ES=F', '^NDX': 'NQ=F', '^IXIC': 'NQ=F', '^DJI': 'YM=F', '^RUT': 'RTY=F',
};

export interface ExtendedHours {
  // pre = pre-market, post = after-hours, futures = index futures (trade ~23h)
  kind: 'pre' | 'post' | 'futures';
  sourceSymbol: string;
  price: number;
  anchorPrice: number;   // price at the last regular-session close
  movePct: number;
  asOf: string;          // 'YYYY-MM-DD HH:MM', New York clock
}

// What the stock (or the index's futures) is doing NOW, outside regular hours,
// measured from the close of the last regular session (lastSessionDate, ISO).
// stockClose is that session's official close — the anchor for stocks/ETFs.
// Returns null when there is nothing honest to report: no extended trading yet,
// an index without futures, or a fetch failure. Never throws.
export async function fetchExtendedHours(
  symbol: string, lastSessionDate: string, stockClose: number | null, fetchFn: typeof fetch = fetch,
): Promise<ExtendedHours | null> {
  const futures = INDEX_FUTURES[symbol];
  if (symbol.startsWith('^') && !futures) return null;
  try {
    return await fetchExtendedHoursOnce(futures ?? symbol, !!futures, lastSessionDate, stockClose, fetchFn);
  } catch {
    return null;
  }
}

async function fetchExtendedHoursOnce(
  src: string, isFutures: boolean, lastSessionDate: string, stockClose: number | null, fetchFn: typeof fetch,
): Promise<ExtendedHours | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(src)}?range=5d&interval=5m&includePrePost=true`;
  const res = await fetchFn(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: timeoutSignal() });
  if (!res.ok) return null;
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0];
  if (!result || !quote) return null;

  const bars: { close: number; ts: number }[] = [];
  for (let i = 0; i < (quote.close?.length ?? 0); i++) {
    const c = quote.close[i];
    const ts = result.timestamp?.[i];
    if (typeof c === 'number' && Number.isFinite(c) && typeof ts === 'number') bars.push({ close: c, ts });
  }
  const gmtoffset = typeof result.meta?.gmtoffset === 'number' ? result.meta.gmtoffset : 0;
  const [y, m, d] = lastSessionDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  // 16:00 New York on the last session day, as epoch seconds
  const closeEpoch = Date.UTC(y, m - 1, d, 16, 0) / 1000 - gmtoffset;

  const after = bars.filter(b => b.ts >= closeEpoch);
  if (!after.length) return null;
  const last = after[after.length - 1];

  let anchor: number | null;
  if (isFutures) {
    const before = bars.filter(b => b.ts < closeEpoch);
    anchor = before.length ? before[before.length - 1].close : null;
  } else {
    anchor = stockClose;
  }
  if (!anchor) return null;

  const ny = new Date((last.ts + gmtoffset) * 1000).toISOString();
  const nyDay = ny.slice(0, 10);
  const kind: ExtendedHours['kind'] = isFutures ? 'futures' : nyDay === lastSessionDate ? 'post' : 'pre';
  return {
    kind,
    sourceSymbol: src,
    price: last.close,
    anchorPrice: anchor,
    movePct: ((last.close - anchor) / anchor) * 100,
    asOf: `${nyDay} ${ny.slice(11, 16)}`,
  };
}

// Fetches daily bars (3mo / 1y / 2y, see FETCH_RANGE) and computes the move over the last N trading
// days (N per Range). Never throws: any failure yields nulls + error string,
// so the caller renders "נתון לא זמין" instead of a fabricated number.
export async function fetchMove(symbol: string, range: Range, fetchFn: typeof fetch = fetch, nowMs: number = Date.now()): Promise<MoveData> {
  return retryTransient(() => fetchMoveOnce(symbol, range, fetchFn, nowMs));
}

async function fetchMoveOnce(symbol: string, range: Range, fetchFn: typeof fetch, nowMs: number): Promise<MoveData> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${FETCH_RANGE[range]}&interval=1d`;
  try {
    const res = await fetchFn(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: timeoutSignal() });
    if (!res.ok) return empty(symbol, `HTTP ${res.status}`);
    const json = await res.json();
    const result = json?.chart?.result?.[0];
    const quote = result?.indicators?.quote?.[0];
    if (!result || !quote) return empty(symbol, json?.chart?.error?.description ?? 'no chart data');

    const bars: { close: number; volume: number | null; ts: number | null }[] = [];
    for (let i = 0; i < (quote.close?.length ?? 0); i++) {
      const c = quote.close[i];
      if (typeof c === 'number' && Number.isFinite(c)) {
        bars.push({
          close: c,
          volume: typeof quote.volume?.[i] === 'number' ? quote.volume[i] : null,
          ts: typeof result.timestamp?.[i] === 'number' ? result.timestamp[i] : null,
        });
      }
    }
    const window = WINDOW[range];
    if (bars.length < window + 1) return empty(symbol, `only ${bars.length} bars`);

    const end = bars[bars.length - 1].close;
    const start = bars[bars.length - 1 - window].close;
    const movePct = ((end - start) / start) * 100;

    const regular = result.meta?.currentTradingPeriod?.regular;
    const nowSec = nowMs / 1000;
    const marketOpenNow =
      typeof regular?.start === 'number' && typeof regular?.end === 'number' &&
      nowSec >= regular.start && nowSec < regular.end;

    // Baseline excludes the window itself so a huge move-day doesn't inflate
    // its own denominator.
    const baseVols = bars.slice(0, bars.length - window).map(b => b.volume).filter((v): v is number => v !== null && v > 0);
    const winVols = bars.slice(-window).map(b => b.volume).filter((v): v is number => v !== null && v > 0);
    const avgBase = baseVols.length ? baseVols.reduce((a, b) => a + b, 0) / baseVols.length : null;
    const avgWin = winVols.length ? winVols.reduce((a, b) => a + b, 0) / winVols.length : null;
    const partialDayBar = range === 'day' && marketOpenNow;
    const volumeRatio = !partialDayBar && avgBase && avgWin ? avgWin / avgBase : null;

    return {
      symbol,
      movePct,
      startPrice: start,
      endPrice: end,
      windowStart: isoDate(bars[bars.length - 1 - window].ts ?? undefined),
      windowEnd: isoDate(bars[bars.length - 1].ts ?? undefined),
      volumeRatio,
      marketOpenNow,
      fiftyTwoWeekHigh: typeof result.meta?.fiftyTwoWeekHigh === 'number' ? result.meta.fiftyTwoWeekHigh : null,
      fiftyTwoWeekLow: typeof result.meta?.fiftyTwoWeekLow === 'number' ? result.meta.fiftyTwoWeekLow : null,
      longName: typeof result.meta?.longName === 'string' ? result.meta.longName : null,
      technicals: computeTechnicals(
        bars.map(b => b.close),
        typeof result.meta?.fiftyTwoWeekHigh === 'number' ? result.meta.fiftyTwoWeekHigh : null,
        typeof result.meta?.fiftyTwoWeekLow === 'number' ? result.meta.fiftyTwoWeekLow : null,
      ),
      currency: result.meta?.currency ?? null,
      source: 'Yahoo Finance',
      fetchedAt: new Date().toISOString(),
      bars: bars.map(b => ({ d: isoDate(b.ts ?? undefined) ?? '', c: b.close })),
    };
  } catch (e) {
    return empty(symbol, e instanceof Error ? e.message : String(e));
  }
}
