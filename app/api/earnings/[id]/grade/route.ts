import { NextResponse } from 'next/server';
import { getEarningsCard, startGrade } from '@/lib/db';
import { gradeCard } from '@/lib/earnings';

// Kicks off the post-report grade. Only a card that has a prep (prepped / already
// graded / errored) can be graded — startGrade returns false otherwise.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const numId = Number(id);
  const row = getEarningsCard(numId);
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (!row.prep_json) return NextResponse.json({ error: 'הכרטיס עדיין לא מוכן' }, { status: 409 });
  if (!startGrade(numId)) return NextResponse.json({ error: 'הבדיקה כבר רצה' }, { status: 409 });
  // fire-and-forget; gradeCard owns the lifecycle and never throws
  void gradeCard(numId);
  return NextResponse.json({ ok: true });
}
