import { expect, test } from 'vitest';
import { validateRequest } from '@/lib/validate';

test('accepts valid ticker+range, uppercases; force defaults false', () => {
  expect(validateRequest({ ticker: ' nvda ', range: 'week' })).toEqual({ ticker: 'NVDA', range: 'week', force: false });
  expect(validateRequest({ ticker: 'NVDA', range: 'week', force: true })).toEqual({ ticker: 'NVDA', range: 'week', force: true });
  expect(validateRequest({ ticker: 'NVDA', range: 'week', force: 'yes' })!.force).toBe(false);
});

test('rejects bad range, bad ticker, injection attempts', () => {
  expect(validateRequest({ ticker: 'NVDA', range: 'decade' })).toBeNull();
  expect(validateRequest({ ticker: 'NVDA', range: 'year' })!.range).toBe('year');
  expect(validateRequest({ ticker: 'NVDA', range: 'halfyear' })!.range).toBe('halfyear');
  expect(validateRequest({ ticker: '', range: 'day' })).toBeNull();
  expect(validateRequest({ ticker: 'NV DA; rm', range: 'day' })).toBeNull();
  expect(validateRequest(null)).toBeNull();
  expect(validateRequest({ ticker: 'BRK.B', range: 'day' })).toEqual({ ticker: 'BRK.B', range: 'day', force: false });
});

test('maps index names to Yahoo symbols', () => {
  expect(validateRequest({ ticker: 'spx', range: 'day' })!.ticker).toBe('^GSPC');
  expect(validateRequest({ ticker: 'S&P 500', range: 'day' })!.ticker).toBe('^GSPC');
  expect(validateRequest({ ticker: '^ndx', range: 'day' })!.ticker).toBe('^NDX');
  expect(validateRequest({ ticker: 'VIX', range: 'day' })!.ticker).toBe('^VIX');
  expect(validateRequest({ ticker: '^^SPX', range: 'day' })).toBeNull();
});
