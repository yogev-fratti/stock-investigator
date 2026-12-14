import { NextResponse } from 'next/server';
import { getExplanation, sweepStuckPending, deleteExplanation } from '@/lib/db';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  sweepStuckPending();
  const row = getExplanation(Number(id));
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({
    ...row,
    summary: row.summary_json ? JSON.parse(row.summary_json) : null,
    sources: row.sources_json ? JSON.parse(row.sources_json) : null,
    followUps: row.follow_ups_json ? JSON.parse(row.follow_ups_json) : [],
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getExplanation(Number(id));
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  deleteExplanation(row.id);
  return NextResponse.json({ ok: true });
}
