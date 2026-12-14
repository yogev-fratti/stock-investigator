import { NextResponse } from 'next/server';
import { listExplanations, listByTicker } from '@/lib/db';

export async function GET(req: Request) {
  const ticker = new URL(req.url).searchParams.get('ticker');
  const rows = ticker ? listByTicker(ticker) : listExplanations();
  // journal list is lightweight — strip the heavy JSON payloads
  return NextResponse.json(rows.map(({ summary_json, sources_json, ...rest }) => rest));
}
