import { NextResponse } from 'next/server';
import { createExplanation, findTodayCase, sweepStuckPending } from '@/lib/db';
import { investigate } from '@/lib/detective';
import { validateRequest } from '@/lib/validate';

export async function POST(req: Request) {
  const parsed = validateRequest(await req.json().catch(() => null));
  if (!parsed) return NextResponse.json({ error: 'טיקר או טווח לא תקינים' }, { status: 400 });

  sweepStuckPending();

  // Same-day duplicate: reuse the existing case unless the user forces a
  // re-run — a full investigation costs minutes of claude + WebSearch.
  if (!parsed.force) {
    const existing = findTodayCase(parsed.ticker, parsed.range);
    if (existing) return NextResponse.json({ id: existing.id, existing: true });
  }

  const id = createExplanation(parsed.ticker, parsed.range);
  // fire-and-forget; investigate owns the row lifecycle and never throws
  void investigate(id, parsed.ticker, parsed.range);
  return NextResponse.json({ id });
}
