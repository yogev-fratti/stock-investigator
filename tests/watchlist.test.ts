import { expect, test } from 'vitest';
import { getWatchlist } from '@/lib/watchlist';

test('empty or missing WATCHLIST gives an empty list', () => {
  expect(getWatchlist(undefined)).toEqual([]);
  expect(getWatchlist('')).toEqual([]);
});

test('WATCHLIST is upper-cased, trimmed, de-duplicated and filtered', () => {
  expect(getWatchlist(' nvda, aapl ,NVDA,, not a ticker!,msft')).toEqual(['NVDA', 'AAPL', 'MSFT']);
});
