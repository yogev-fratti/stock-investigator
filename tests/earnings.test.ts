import { beforeEach, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEarningsPrep, parseEarningsGrade, gradeCard } from '@/lib/earnings';
import * as db from '@/lib/db';

// Minimal MoveData stand-in for gradeCard's injected fetchMove.
function fakeMove(over: Record<string, unknown> = {}) {
  return {
    symbol: 'GEV', longName: 'GE Vernova', movePct: -7.4, startPrice: 100, endPrice: 92.6,
    currency: 'USD', windowStart: '2026-07-22', windowEnd: '2026-07-22', marketOpenNow: false,
    technicals: null, bars: [], error: undefined, ...over,
  } as unknown as import('@/lib/yahoo').MoveData;
}

// A card sitting in 'grading' with a prep, ready for gradeCard to score.
function cardReadyToGrade(ticker: string, earningsDate: string | null) {
  const id = db.createEarningsCard(ticker, earningsDate);
  db.finishPrep(id, earningsDate, JSON.stringify({ watchBull: ['x'], watchBear: [], keyNumbers: [], whatMoves: 'y' }));
  db.startGrade(id);
  return id;
}

const okGrade = { grade: 'bad', headline: 'h', scorecard: [], guidanceResult: '', bullBearCheck: '', whatHappened: '', stockReaction: '', confidence: 'high', sources: [] };

beforeEach(() => {
  process.env.BALASH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'balash-'));
  db._resetForTests();
});

// ── parsers ────────────────────────────────────────────────────────────────

test('parseEarningsPrep reads a full card, stripping fences', () => {
  const raw = '```json\n' + JSON.stringify({
    company_he: 'טורבינות גז ורשת חשמל',
    when_he: 'היום אחרי הסגירה',
    consensus: 'השוק מצפה להמשך גידול בצבר ההזמנות',
    watch_bull: ['צבר הזמנות גדל', 'מרווחי Power מתרחבים', ' '],
    watch_bear: ['הפסדי הרוח מתרחבים'],
    key_numbers: [
      { label: 'Backlog', consensus: '$120B', why: 'ה-fuel לשנים קדימה' },
      { label: '', consensus: 'x', why: 'y' },
    ],
    guidance_note: 'התחזית קדימה היא ההימור',
    what_moves: 'הכל תלוי בצבר',
    confidence: 'high',
    sources: [{ title: 'A', date: '2026-07-22', source: 'Reuters', url: 'https://r.com/a' }],
  }) + '\n```';
  const p = parseEarningsPrep(raw);
  expect(p.watchBull).toEqual(['צבר הזמנות גדל', 'מרווחי Power מתרחבים']); // blank dropped
  expect(p.watchBear).toEqual(['הפסדי הרוח מתרחבים']);
  expect(p.keyNumbers).toHaveLength(1); // label-less row dropped
  expect(p.keyNumbers[0].label).toBe('Backlog');
  expect(p.confidence).toBe('high');
  expect(p.sources).toHaveLength(1);
});

test('parseEarningsPrep drops non-http sources and defaults confidence', () => {
  const p = parseEarningsPrep(JSON.stringify({
    watch_bull: ['x'], watch_bear: [],
    sources: [{ title: 'bad', url: 'ftp://nope' }, { title: 'ok', url: 'https://ok.com' }],
    confidence: 'bogus',
  }));
  expect(p.sources).toHaveLength(1);
  expect(p.sources[0].url).toBe('https://ok.com');
  expect(p.confidence).toBe('medium');
});

test('parseEarningsPrep throws when there is nothing to watch', () => {
  expect(() => parseEarningsPrep(JSON.stringify({ watch_bull: [], watch_bear: [] }))).toThrow(/no watch/);
});

test('parseEarningsGrade reads scorecard + normalizes verdict/grade', () => {
  const g = parseEarningsGrade(JSON.stringify({
    grade: 'good',
    headline: 'דוח חזק',
    scorecard: [
      { metric: 'EPS', expected: '1.2', actual: '1.4', verdict: 'beat' },
      { metric: 'הכנסות', expected: '10B', actual: '9B', verdict: 'miss' },
      { metric: 'x', verdict: 'weird' },
    ],
    guidance_result: 'הועלתה',
    bull_bear_check: 'הצבר גדל כמצופה',
    what_happened: 'עקפו והעלו תחזית',
    stock_reaction: 'קפצה 8%',
    confidence: 'high',
  }));
  expect(g.grade).toBe('good');
  expect(g.scorecard).toHaveLength(3);
  expect(g.scorecard[0].verdict).toBe('beat');
  expect(g.scorecard[2].verdict).toBe('inline'); // junk → inline
});

test('parseEarningsGrade defaults unknown grade to mixed and throws when empty', () => {
  expect(parseEarningsGrade(JSON.stringify({ grade: 'meh', headline: 'x' })).grade).toBe('mixed');
  expect(() => parseEarningsGrade(JSON.stringify({ grade: 'good', scorecard: [] }))).toThrow(/empty/);
});

// ── DB lifecycle ─────────────────────────────────────────────────────────────

test('card lifecycle: prepping → prepped → grading → graded', () => {
  const id = db.createEarningsCard('GEV', null);
  expect(db.getEarningsCard(id)!.status).toBe('prepping');

  db.updateEarningsStage(id, 'research');
  expect(db.getEarningsCard(id)!.stage).toBe('research');

  db.finishPrep(id, '2026-07-22', '{"watchBull":[]}');
  let row = db.getEarningsCard(id)!;
  expect(row.status).toBe('prepped');
  expect(row.earnings_date).toBe('2026-07-22');

  expect(db.startGrade(id)).toBe(true);
  expect(db.getEarningsCard(id)!.status).toBe('grading');

  db.finishGrade(id, '{"grade":"good"}');
  expect(db.getEarningsCard(id)!.status).toBe('graded');
});

test('finishPrep will not overwrite a card that already failed', () => {
  const id = db.createEarningsCard('X', null);
  db.failEarnings(id, 'boom');
  db.finishPrep(id, '2026-01-01', '{}');
  const row = db.getEarningsCard(id)!;
  expect(row.status).toBe('error'); // stayed failed
  expect(row.prep_json).toBeNull();
});

// ── gradeCard data-integrity guards ──────────────────────────────────────────

test('gradeCard refuses to grade a report dated in the future', async () => {
  const id = cardReadyToGrade('GEV', '2099-01-01');
  let claudeCalled = false;
  await gradeCard(id, {
    fetchMove: (async () => fakeMove()) as never,
    fetchIntraday: (async () => ({ error: 'x' })) as never,
    fetchFundamentals: (async () => ({ error: 'x' })) as never,
    runClaude: (async () => { claudeCalled = true; return okGrade; }) as never,
  });
  const row = db.getEarningsCard(id)!;
  expect(row.status).toBe('error');       // did not grade
  expect(claudeCalled).toBe(false);       // never spent a claude call
});

test('gradeCard fails honestly on a Yahoo miss instead of grading a null move', async () => {
  const id = cardReadyToGrade('GEV', '2026-07-22');
  let claudeCalled = false;
  await gradeCard(id, {
    fetchMove: (async (s: string) => fakeMove(
      s === 'SPY' ? { symbol: 'SPY', movePct: -0.3 } : { movePct: null, longName: null, error: 'HTTP 429' },
    )) as never,
    fetchIntraday: (async () => ({ error: 'x' })) as never,
    fetchFundamentals: (async () => ({ error: 'x' })) as never,
    runClaude: (async () => { claudeCalled = true; return okGrade; }) as never,
  });
  expect(db.getEarningsCard(id)!.status).toBe('error');
  expect(claudeCalled).toBe(false);       // never grades blind on a null number
});

test('gradeCard flags move_is_report_reaction false when the measured day is not the report day', async () => {
  const captured: Record<string, unknown>[] = [];
  const runFake = (async (_p: string, payload: string) => { captured.push(JSON.parse(payload)); return okGrade; }) as never;
  const deps = (over: Record<string, unknown>) => ({
    fetchMove: (async (s: string) => s === 'SPY' ? fakeMove({ symbol: 'SPY', movePct: -0.3 }) : fakeMove(over)) as never,
    fetchIntraday: (async () => ({ error: 'x' })) as never,
    fetchFundamentals: (async () => ({ error: 'x' })) as never,
    runClaude: runFake,
  });

  // report day == measured day → true
  const sameDay = cardReadyToGrade('GEV', '2026-07-22');
  await gradeCard(sameDay, deps({ windowEnd: '2026-07-22' }));
  // report 3 weeks before the measured day → false (an unrelated later session)
  const staleDay = cardReadyToGrade('MU', '2026-07-01');
  await gradeCard(staleDay, deps({ windowEnd: '2026-07-22' }));

  expect(captured[0].move_is_report_reaction).toBe(true);
  expect(captured[1].move_is_report_reaction).toBe(false);
  expect(captured[0].move_vs_spy_pct).toBeCloseTo(-7.1); // -7.4 − (−0.3)
});

test('startGrade rejects a card with no prep phase reached (still prepping)', () => {
  const id = db.createEarningsCard('X', null);
  expect(db.startGrade(id)).toBe(false); // only prepped/graded/error may grade
});

test('grade failure keeps the existing prep card intact', () => {
  const id = db.createEarningsCard('X', null);
  db.finishPrep(id, '2026-01-01', '{"prep":1}');
  db.startGrade(id);
  db.failEarnings(id, 'grade flaked');
  const row = db.getEarningsCard(id)!;
  expect(row.status).toBe('error');
  expect(row.prep_json).toBe('{"prep":1}'); // prep survived
});

test('findActiveCard reuses a future card, ignores a past-date one', () => {
  const past = db.createEarningsCard('AAA', null);
  db.finishPrep(past, '2020-01-01', '{}');
  expect(db.findActiveCard('AAA', '2026-07-22')).toBeNull();

  const future = db.createEarningsCard('BBB', null);
  db.finishPrep(future, '2026-08-01', '{}');
  expect(db.findActiveCard('BBB', '2026-07-22')!.id).toBe(future);
});

test('sweepStuckEarnings fails cards stuck past the timeout window (keys off updated_at)', () => {
  const id = db.createEarningsCard('STUCK', null);
  db._rawDb().prepare(`UPDATE earnings_cards SET updated_at = datetime('now','-40 minutes') WHERE id=?`).run(id);
  expect(db.sweepStuckEarnings()).toBe(1);
  expect(db.getEarningsCard(id)!.status).toBe('error');
});

test('sweepStuckEarnings does NOT sweep a card whose phase just started (old created_at, fresh updated_at)', () => {
  const id = db.createEarningsCard('FRESH', null);
  db.finishPrep(id, '2026-08-01', '{"prep":1}');
  // created long ago, but grade just kicked off → updated_at is now
  db._rawDb().prepare(`UPDATE earnings_cards SET created_at = datetime('now','-90 minutes') WHERE id=?`).run(id);
  db.startGrade(id);
  expect(db.sweepStuckEarnings()).toBe(0); // not swept — grade only just began
  expect(db.getEarningsCard(id)!.status).toBe('grading');
});
