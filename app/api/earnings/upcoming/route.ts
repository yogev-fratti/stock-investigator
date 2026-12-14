import { NextResponse } from 'next/server';
import { getWatchlist } from '@/lib/watchlist';
import { fetchFundamentals } from '@/lib/fundamentals';

export interface UpcomingRow { ticker: string; nextEarnings: string | null; daysToEarnings: number | null; }

// Surfaces which tickers on your watchlist report soon, so the earnings screen can offer
// a one-click prep for exactly the companies that matter this week. Read-only;
// any failure per-ticker collapses to a null date (never throws).
export async function GET() {
  const tickers = getWatchlist();
  const rows: UpcomingRow[] = await Promise.all(
    tickers.map(async (ticker): Promise<UpcomingRow> => {
      const f = await fetchFundamentals(ticker);
      return { ticker, nextEarnings: f.nextEarnings, daysToEarnings: f.daysToEarnings };
    }),
  );
  // upcoming first (soonest future date), then tickers with no known date
  const upcoming = rows
    .filter(r => r.daysToEarnings !== null && r.daysToEarnings >= 0)
    .sort((a, b) => (a.daysToEarnings! - b.daysToEarnings!));
  return NextResponse.json({ upcoming });
}
