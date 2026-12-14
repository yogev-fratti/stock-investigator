import { NextResponse } from 'next/server';
import { askFollowUp } from '@/lib/followup';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null) as { question?: unknown } | null;
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > 400) {
    return NextResponse.json({ error: 'שאלה ריקה או ארוכה מדי' }, { status: 400 });
  }
  try {
    const followUps = await askFollowUp(Number(id), question);
    return NextResponse.json({ followUps });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
