import { expect, test } from 'vitest';
import { daysBetween, nyDate, nyDayStartUtc } from '@/lib/clock';

// The regression this file guards: "today" used to be
// `new Date().toISOString().slice(0, 10)`. Every evening between 20:00 ET and
// midnight ET — i.e. the close plus the whole after-hours session — UTC has
// already rolled into the next date, so the investigator was told to research a
// trading day that had not happened yet.
test('during the UTC-rollover window the NY date is still the current trading day', () => {
  const duringAfterHours = Date.parse('2026-07-22T01:00:00Z'); // 21:00 ET on 21 July
  expect(new Date(duringAfterHours).toISOString().slice(0, 10)).toBe('2026-07-22'); // the old, wrong answer
  expect(nyDate(duringAfterHours)).toBe('2026-07-21');
});

test('nyDate tracks the exchange clock on both sides of the DST boundary', () => {
  // EDT (UTC-4): 23:30Z is still the same day in New York.
  expect(nyDate(Date.parse('2026-07-21T23:30:00Z'))).toBe('2026-07-21');
  // EST (UTC-5): 03:00Z is still the previous evening in New York.
  expect(nyDate(Date.parse('2026-01-15T03:00:00Z'))).toBe('2026-01-14');
});

test('nyDayStartUtc resolves the offset against the target date, not the current one', () => {
  expect(nyDayStartUtc('2026-07-21')).toBe('2026-07-21 04:00:00'); // EDT, UTC-4
  expect(nyDayStartUtc('2026-01-15')).toBe('2026-01-15 05:00:00'); // EST, UTC-5
});

test('daysBetween counts calendar days across a DST change', () => {
  expect(daysBetween('2026-07-18', '2026-07-22')).toBe(4);
  expect(daysBetween('2026-07-18', '2026-07-10')).toBe(-8);
  expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31); // spans the spring-forward
});
