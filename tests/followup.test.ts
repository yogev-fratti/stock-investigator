import { beforeEach, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { askFollowUp, _parseAnswerForTests } from '@/lib/followup';
import * as db from '@/lib/db';

beforeEach(() => {
  process.env.BALASH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'balash-'));
  db._resetForTests();
});

test('parseAnswer extracts answer, rejects empty', () => {
  expect(_parseAnswerForTests('```json\n{"answer":"בעצם ככה..."}\n```')).toBe('בעצם ככה...');
  expect(() => _parseAnswerForTests('{"answer":""}')).toThrow(/no answer/);
});

test('askFollowUp appends Q&A to a ready case, strips bars from the payload', async () => {
  const id = db.createExplanation('NVDA', 'day');
  db.finishExplanation(id, -3, 'sector', JSON.stringify({
    numbers: { ticker: { symbol: 'NVDA', movePct: -3, bars: [{ d: '2026-07-17', c: 100 }] }, sector: null, spy: null, competitors: [] },
    investigation: { verdict: 'sector', tldr: 'x', story: ['y'], news: [], competitorsNote: '' },
  }), '[]');

  let seenPayload = '';
  const runner = (async (_p: string, payload: string) => { seenPayload = payload; return 'תשובה'; }) as never;
  const list = await askFollowUp(id, 'ומה עם סין?', runner);
  expect(list).toHaveLength(1);
  expect(list[0].q).toBe('ומה עם סין?');
  expect(list[0].a).toBe('תשובה');
  const p = JSON.parse(seenPayload);
  expect(p.case.numbers.ticker.bars).toBeUndefined();
  expect(db.getExplanation(id)!.follow_ups_json).toContain('ומה עם סין');
});

test('askFollowUp refuses a case that is not ready', async () => {
  const id = db.createExplanation('NVDA', 'day');
  await expect(askFollowUp(id, 'שאלה', (async () => 'x') as never)).rejects.toThrow(/עוד לא סגור/);
});
