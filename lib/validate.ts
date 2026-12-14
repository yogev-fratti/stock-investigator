import type { Range } from './db';

const TICKER_RE = /^\^?[A-Z0-9.\-]{1,10}$/;
const RANGES: Range[] = ['day', 'week', 'month', 'halfyear', 'year'];

// Index names people type → the symbol Yahoo actually serves (plain "SPX" is a 404 there).
const INDEX_ALIASES: Record<string, string> = {
  SPX: '^GSPC', 'S&P500': '^GSPC', SP500: '^GSPC', GSPC: '^GSPC',
  NDX: '^NDX', NASDAQ: '^IXIC', IXIC: '^IXIC', COMP: '^IXIC',
  DJI: '^DJI', DJIA: '^DJI', DOW: '^DJI',
  RUT: '^RUT', VIX: '^VIX',
};

export function normalizeTicker(raw: string): string {
  const t = raw.toUpperCase().replace(/\s+/g, '');
  return INDEX_ALIASES[t.replace(/^\^/, '')] ?? t;
}

export function validateRequest(body: unknown): { ticker: string; range: Range; force: boolean } | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as { ticker?: unknown; range?: unknown; force?: unknown };
  const ticker = typeof b.ticker === 'string' ? normalizeTicker(b.ticker) : '';
  if (!TICKER_RE.test(ticker)) return null;
  if (!RANGES.includes(b.range as Range)) return null;
  return { ticker, range: b.range as Range, force: b.force === true };
}
