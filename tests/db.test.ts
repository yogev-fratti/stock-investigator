import { beforeEach, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as db from '@/lib/db';
import { startRun } from '@/lib/running';

beforeEach(() => {
  process.env.BALASH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'balash-'));
  db._resetForTests();
});

test('create → pending, then finish → ready with payload', () => {
  const id = db.createExplanation('NVDA', 'week');
  let row = db.getExplanation(id)!;
  expect(row.status).toBe('pending');
  expect(row.ticker).toBe('NVDA');

  db.updateStage(id, 'research');
  expect(db.getExplanation(id)!.stage).toBe('research');

  db.finishExplanation(id, -8.4, 'sector', '{"a":1}', '[]');
  row = db.getExplanation(id)!;
  expect(row.status).toBe('ready');
  expect(row.price_move_pct).toBeCloseTo(-8.4);
  expect(row.verdict).toBe('sector');
});

test('fail stores error message', () => {
  const id = db.createExplanation('TSLA', 'day');
  db.failExplanation(id, 'yahoo down');
  const row = db.getExplanation(id)!;
  expect(row.status).toBe('error');
  expect(row.error_message).toBe('yahoo down');
});

test('cancelled/failed row is never overwritten by a late pipeline', () => {
  const id = db.createExplanation('NVDA', 'day');
  db.failExplanation(id, 'בוטל על ידך');
  db.finishExplanation(id, 5, 'company', '{}', '[]'); // late pipeline result
  const row = db.getExplanation(id)!;
  expect(row.status).toBe('error');
  expect(row.error_message).toBe('בוטל על ידך');
  db.failExplanation(id, 'other'); // second fail also ignored
  expect(db.getExplanation(id)!.error_message).toBe('בוטל על ידך');
});

test('sweepStuckPending fails only old pending rows', () => {
  const fresh = db.createExplanation('NVDA', 'day');
  const stuck = db.createExplanation('AMD', 'day');
  // age the stuck row artificially
  db._rawDb().prepare(`UPDATE explanations SET asked_at = datetime('now', '-60 minutes') WHERE id = ?`).run(stuck);
  const changed = db.sweepStuckPending(25);
  expect(changed).toBe(1);
  expect(db.getExplanation(stuck)!.status).toBe('error');
  expect(db.getExplanation(fresh)!.status).toBe('pending');
});

test('a dead pending row (not running) is not handed back as a live case', () => {
  const a = db.createExplanation('NVDA', 'week');
  // no startRun → simulates a row left pending by a server that has restarted
  expect(db.findTodayCase('NVDA', 'week')).toBeNull();
  startRun(a); // once it is actually running again, it is reusable
  expect(db.findTodayCase('NVDA', 'week')!.id).toBe(a);
});

test('sweepStuckPending never errors a row that is still running', () => {
  const live = db.createExplanation('NVDA', 'day');
  const dead = db.createExplanation('AMD', 'day');
  startRun(live); // live is in the registry; dead is not
  db._rawDb().prepare("UPDATE explanations SET asked_at = datetime('now','-90 minutes')").run();
  expect(db.sweepStuckPending()).toBe(1);                 // only the dead one
  expect(db.getExplanation(live)!.status).toBe('pending'); // live survives
  expect(db.getExplanation(dead)!.status).toBe('error');
});

test('findTodayCase finds pending/ready from today, ignores errors', () => {
  const a = db.createExplanation('NVDA', 'week');
  startRun(a); // a pending row is "live" only while its run is registered
  expect(db.findTodayCase('nvda', 'week')!.id).toBe(a);
  expect(db.findTodayCase('NVDA', 'day')).toBeNull();
  db.failExplanation(a, 'x');
  expect(db.findTodayCase('NVDA', 'week')).toBeNull();
});

test('follow-ups append and persist; delete removes the case', () => {
  const id = db.createExplanation('NVDA', 'day');
  const l1 = db.appendFollowUp(id, 'ומה עם סין?', 'תשובה 1');
  expect(l1).toHaveLength(1);
  const l2 = db.appendFollowUp(id, 'ומה הלאה?', 'תשובה 2');
  expect(l2).toHaveLength(2);
  const row = db.getExplanation(id)!;
  expect(JSON.parse(row.follow_ups_json!)[1].q).toBe('ומה הלאה?');

  db.deleteExplanation(id);
  expect(db.getExplanation(id)).toBeNull();
});

test('journal lists newest first and filters by ticker', () => {
  const a = db.createExplanation('NVDA', 'day');
  const b = db.createExplanation('AMD', 'day');
  const c = db.createExplanation('NVDA', 'month');
  expect(db.listExplanations().map(r => r.id)).toEqual([c, b, a]);
  expect(db.listByTicker('nvda').map(r => r.id)).toEqual([c, a]);
});

test('daily dedup follows the New York trading day, not the UTC day', () => {
  const id = db.createExplanation('NVDA', 'day');
  startRun(id); // registered as live so the pending row is reusable for dedup
  // Case opened at 21:00 ET on 21 July — already 22 July in UTC, which is how
  // asked_at is stored. Comparing UTC dates used to split one trading evening
  // into two "days", so a repeat question minutes later opened a duplicate case.
  db._rawDb().prepare('UPDATE explanations SET asked_at = ? WHERE id = ?')
    .run('2026-07-22 01:00:00', id);

  const laterSameNyDay = Date.parse('2026-07-22T01:40:00Z'); // 21:40 ET, still 21 July in NY
  expect(db.findTodayCase('NVDA', 'day', laterSameNyDay)?.id).toBe(id);

  // A day case older than an hour is stale: after-hours / pre-market moved on.
  const hoursLater = Date.parse('2026-07-22T02:30:00Z');
  expect(db.findTodayCase('NVDA', 'day', hoursLater)).toBeNull();

  // Next NY trading day: the guard must not suppress a fresh investigation.
  const nextNyDay = Date.parse('2026-07-22T14:00:00Z'); // 10:00 ET on 22 July
  expect(db.findTodayCase('NVDA', 'day', nextNyDay)).toBeNull();
});
