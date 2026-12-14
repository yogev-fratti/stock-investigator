import { NextResponse } from 'next/server';
import { getEarningsCard, sweepStuckEarnings, deleteEarningsCard } from '@/lib/db';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  sweepStuckEarnings();
  const row = getEarningsCard(Number(id));
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({
    ...row,
    prep: row.prep_json ? JSON.parse(row.prep_json) : null,
    result: row.result_json ? JSON.parse(row.result_json) : null,
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getEarningsCard(Number(id));
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  deleteEarningsCard(row.id);
  return NextResponse.json({ ok: true });
}
