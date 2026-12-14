// Real earnings dates + analyst rating actions from Yahoo's quoteSummary.
// No API key: uses the cookie+crumb dance (same as yfinance). Per-request, so
// a long-lived stale cookie can't break it. Never throws.

import { daysBetween, nyDate } from './clock';

export interface AnalystAction {
  date: string;        // YYYY-MM-DD
  firm: string;
  from: string;
  to: string;
  action: string;      // up | down | init | reit | main | ...
  changed: boolean;    // grade actually changed (from !== to)
}

export interface Fundamentals {
  nextEarnings: string | null;   // YYYY-MM-DD, upcoming
  lastEarnings: string | null;   // YYYY-MM-DD, most recent past
  daysToEarnings: number | null; // signed: +future, -past
  analystActions: AnalystAction[]; // recent, newest first
  error?: string;
}

const EMPTY: Fundamentals = { nextEarnings: null, lastEarnings: null, daysToEarnings: null, analystActions: [] };
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';

// Exchange-calendar date, not UTC: an after-hours earnings timestamp (e.g. 20:00
// ET) is already the next day in UTC and would otherwise be filed a day late.
function isoFromEpoch(sec: unknown): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return null;
  return nyDate(sec * 1000);
}

// Pure parser — testable without the network. `nowMs` anchors past/future split
// and the "recent" analyst window.
export function parseFundamentals(json: unknown, nowMs: number = Date.now()): Fundamentals {
  const result = (json as { quoteSummary?: { result?: unknown[] } })?.quoteSummary?.result?.[0] as
    { calendarEvents?: { earnings?: { earningsDate?: { raw?: number }[] } };
      upgradeDowngradeHistory?: { history?: { epochGradeDate?: number; firm?: string; toGrade?: string; fromGrade?: string; action?: string }[] } }
    | undefined;
  if (!result) return { ...EMPTY, error: 'no fundamentals' };

  const today = nyDate(nowMs);
  const earningsDates = (result.calendarEvents?.earnings?.earningsDate ?? [])
    .map(e => isoFromEpoch(e.raw)).filter((d): d is string => !!d).sort();
  const nextEarnings = earningsDates.find(d => d >= today) ?? null;
  const lastEarnings = [...earningsDates].reverse().find(d => d < today) ?? null;
  const anchor = nextEarnings ?? lastEarnings;
  const daysToEarnings = anchor ? daysBetween(today, anchor) : null;

  const cutoff = nyDate(nowMs - 60 * 86400000);
  const analystActions: AnalystAction[] = (result.upgradeDowngradeHistory?.history ?? [])
    .map(h => {
      const date = isoFromEpoch(h.epochGradeDate);
      const from = h.fromGrade ?? '';
      const to = h.toGrade ?? '';
      return date ? { date, firm: h.firm ?? '', from, to, action: h.action ?? '', changed: !!from && from !== to } : null;
    })
    .filter((a): a is AnalystAction => a !== null && a.date >= cutoff)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 8);

  return { nextEarnings, lastEarnings, daysToEarnings, analystActions };
}

// Extracts the Yahoo session cookie value from a Set-Cookie header.
function cookieFrom(setCookie: string | null): string | null {
  if (!setCookie) return null;
  const first = setCookie.split(',').map(s => s.trim()).find(s => /^A[0-9SB]?=/.test(s)) ?? setCookie.split(';')[0];
  return first ? first.split(';')[0] : null;
}

export async function fetchFundamentals(symbol: string, fetchFn: typeof fetch = fetch, nowMs: number = Date.now()): Promise<Fundamentals> {
  // Three sequential Yahoo calls (cookie → crumb → quoteSummary); without a
  // per-request timeout a single stalled socket hangs the whole pipeline for
  // undici's ~5min default, three times over.
  const sig = () => AbortSignal.timeout(8000);
  try {
    const cookieRes = await fetchFn('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, signal: sig() });
    const cookie = cookieFrom(cookieRes.headers.get('set-cookie'));
    const headers: Record<string, string> = { 'User-Agent': UA, ...(cookie ? { Cookie: cookie } : {}) };
    const crumbRes = await fetchFn('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers, signal: sig() });
    const crumb = (await crumbRes.text()).trim();
    if (!crumb || crumb.includes('<')) return { ...EMPTY, error: 'no crumb' };
    const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=calendarEvents,upgradeDowngradeHistory&crumb=${encodeURIComponent(crumb)}`;
    const res = await fetchFn(url, { headers, signal: sig() });
    if (!res.ok) return { ...EMPTY, error: `HTTP ${res.status}` };
    return parseFundamentals(await res.json(), nowMs);
  } catch (e) {
    return { ...EMPTY, error: e instanceof Error ? e.message : String(e) };
  }
}
