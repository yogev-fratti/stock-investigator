import { NextResponse } from 'next/server';
import { createEarningsCard, findActiveCard, listEarningsCards, sweepStuckEarnings } from '@/lib/db';
import { prepareCard } from '@/lib/earnings';
import { nyDate } from '@/lib/clock';

const TICKER_RE = /^[A-Z0-9.\-]{1,10}$/;

export async function GET() {
  sweepStuckEarnings();
  const rows = listEarningsCards();
  // list is lightweight — strip the heavy JSON payloads
  return NextResponse.json(rows.map(({ prep_json, result_json, ...rest }) => rest));
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { ticker?: unknown; force?: unknown } | null;
  const ticker = typeof body?.ticker === 'string' ? body.ticker.toUpperCase().trim() : '';
  if (!TICKER_RE.test(ticker)) return NextResponse.json({ error: 'טיקר לא תקין' }, { status: 400 });

  sweepStuckEarnings();

  // Reuse an active card for this ticker unless forced — a prep costs minutes.
  if (body?.force !== true) {
    const existing = findActiveCard(ticker, nyDate());
    if (existing) return NextResponse.json({ id: existing.id, existing: true });
  }

  const id = createEarningsCard(ticker, null);
  // fire-and-forget; prepareCard owns the card lifecycle and never throws
  void prepareCard(id, ticker);
  return NextResponse.json({ id });
}
