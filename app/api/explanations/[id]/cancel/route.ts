import { NextResponse } from 'next/server';
import { failExplanation, getExplanation } from '@/lib/db';
import { abortRun } from '@/lib/running';

// Cancels a case: marks the row first (so the pipeline's own failure path finds
// a non-pending row and stays quiet), then SIGTERMs the claude child process.
// It used to only mark the row — the investigation kept running to completion in
// the background, spending minutes of subscription time and WebSearch calls on
// an answer nobody would ever read.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getExplanation(Number(id));
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (row.status === 'pending') failExplanation(row.id, 'החקירה בוטלה על ידך');
  const stopped = abortRun(row.id);
  return NextResponse.json({ ok: true, stopped });
}
