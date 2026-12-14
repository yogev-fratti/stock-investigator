import { expect, test } from 'vitest';
import { parseFundamentals } from '@/lib/fundamentals';

const NOW = new Date('2026-07-18T12:00:00Z').getTime();
const day = 86400;
// Yahoo reports earnings at the actual expected moment on the exchange clock —
// verified live: TSLA/NVDA/AAPL all come back as 16:00 America/New_York (20:00Z),
// i.e. right after the close. Fixtures use that shape so the parser is exercised
// against real-world timestamps rather than an artificial UTC midnight.
const ep = (iso: string) => Math.floor(new Date(iso + 'T20:00:00Z').getTime() / 1000);

function summary(earnings: string[], history: object[]) {
  return {
    quoteSummary: {
      result: [{
        calendarEvents: { earnings: { earningsDate: earnings.map(d => ({ raw: ep(d) })) } },
        upgradeDowngradeHistory: { history },
      }],
      error: null,
    },
  };
}

test('splits next/last earnings and computes signed days-to', () => {
  const f = parseFundamentals(summary(['2026-05-01', '2026-07-22'], []), NOW);
  expect(f.nextEarnings).toBe('2026-07-22');
  expect(f.lastEarnings).toBe('2026-05-01');
  expect(f.daysToEarnings).toBe(4); // 18 -> 22 July
});

test('past-only earnings gives negative days-to', () => {
  const f = parseFundamentals(summary(['2026-07-10'], []), NOW);
  expect(f.nextEarnings).toBeNull();
  expect(f.lastEarnings).toBe('2026-07-10');
  expect(f.daysToEarnings).toBe(-8);
});

test('keeps recent analyst actions newest-first, flags real grade changes, drops old', () => {
  const f = parseFundamentals(summary([], [
    { epochGradeDate: ep('2026-07-14'), firm: 'Morgan Stanley', fromGrade: 'Equal-Weight', toGrade: 'Overweight', action: 'up' },
    { epochGradeDate: ep('2026-07-13'), firm: 'Jefferies', fromGrade: 'Hold', toGrade: 'Hold', action: 'main' },
    { epochGradeDate: ep('2026-01-01'), firm: 'Old Firm', fromGrade: 'Buy', toGrade: 'Sell', action: 'down' }, // >60d old
  ]), NOW);
  expect(f.analystActions.map(a => a.firm)).toEqual(['Morgan Stanley', 'Jefferies']);
  expect(f.analystActions[0].changed).toBe(true);
  expect(f.analystActions[1].changed).toBe(false); // reiteration
});

test('missing result → empty + error, never throws', () => {
  expect(parseFundamentals({ quoteSummary: { result: null } }, NOW).error).toBe('no fundamentals');
  expect(parseFundamentals(null, NOW).error).toBe('no fundamentals');
});
