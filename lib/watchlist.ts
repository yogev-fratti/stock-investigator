// Optional quick-pick list for the home and earnings screens.
// Set WATCHLIST in .env.local, e.g. WATCHLIST=NVDA,AAPL,MSFT
// Nothing set → empty list, and the chips row simply does not render.
const TICKER_RE = /^[A-Z0-9.\-^]{1,10}$/;

export function getWatchlist(raw: string | undefined = process.env.WATCHLIST): string[] {
  if (!raw) return [];
  const list = raw.split(',').map((t) => t.toUpperCase().trim()).filter((t) => TICKER_RE.test(t));
  return [...new Set(list)].slice(0, 12);
}
