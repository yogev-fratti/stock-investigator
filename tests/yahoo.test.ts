import { expect, test } from 'vitest';
import { fetchMove, fetchIntraday, fetchExtendedHours } from '@/lib/yahoo';

const T0 = 1700000000; // 2023-11-14 UTC

function chartResponse(closes: (number | null)[], volumes: (number | null)[], meta: object = {}) {
  return {
    chart: {
      result: [{
        meta: {
          currency: 'USD',
          symbol: 'TEST',
          longName: 'Test Corp',
          fiftyTwoWeekHigh: 200,
          fiftyTwoWeekLow: 80,
          // default: market closed (session ended long ago)
          currentTradingPeriod: { regular: { start: T0 - 86400, end: T0 - 80000 } },
          ...meta,
        },
        timestamp: closes.map((_, i) => T0 + i * 86400),
        indicators: { quote: [{ close: closes, volume: volumes }] },
      }],
      error: null,
    },
  };
}

const okFetch = (body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

test('computes day move from last two closes + volume vs prior baseline', async () => {
  const closes = [100, 101, 102, 100, 110];
  const vols = [1000, 1000, 1000, 1000, 2000];
  const m = await fetchMove('TEST', 'day', okFetch(chartResponse(closes, vols)));
  expect(m.movePct).toBeCloseTo(10); // 100 -> 110
  expect(m.endPrice).toBe(110);
  expect(m.startPrice).toBe(100);
  expect(m.volumeRatio).toBeCloseTo(2); // 2000 vs avg(4x1000), window excluded from baseline
  expect(m.fiftyTwoWeekHigh).toBe(200);
  expect(m.longName).toBe('Test Corp');
  expect(m.source).toBe('Yahoo Finance');
  expect(m.bars).toHaveLength(5); // full daily series kept for the case chart
  expect(m.bars[4].c).toBe(110);
  expect(m.bars[0].d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(m.technicals).not.toBeNull();
  expect(m.technicals!.pctFrom52wHigh).toBeCloseTo(((110 - 200) / 200) * 100); // -45%
});

test('technicals: RSI is 100 on a pure uptrend, ~0 on a pure downtrend', async () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const mUp = await fetchMove('TEST', 'day', okFetch(chartResponse(up, up.map(() => 1000))));
  expect(mUp.technicals!.rsi14).toBe(100);
  const down = Array.from({ length: 30 }, (_, i) => 200 - i);
  const mDown = await fetchMove('TEST', 'day', okFetch(chartResponse(down, down.map(() => 1000))));
  expect(mDown.technicals!.rsi14).toBe(0);
  expect(mUp.technicals!.sma20).toBeGreaterThan(0);
});

test('window dates come from bar timestamps', async () => {
  const closes = [100, 101, 102, 100, 110];
  const vols = [1000, 1000, 1000, 1000, 2000];
  const m = await fetchMove('TEST', 'day', okFetch(chartResponse(closes, vols)));
  expect(m.windowStart).toBe(new Date((T0 + 3 * 86400) * 1000).toISOString().slice(0, 10));
  expect(m.windowEnd).toBe(new Date((T0 + 4 * 86400) * 1000).toISOString().slice(0, 10));
});

test('week move over 5 trading days; baseline excludes the window', async () => {
  const closes = [100, 100, 100, 100, 100, 100, 100, 100, 100, 120];
  const vols = [1000, 1000, 1000, 1000, 1000, 3000, 3000, 3000, 3000, 3000];
  const m = await fetchMove('TEST', 'week', okFetch(chartResponse(closes, vols)));
  expect(m.movePct).toBeCloseTo(20); // closes[4]=100 -> closes[9]=120
  expect(m.volumeRatio).toBeCloseTo(3); // last-5 avg 3000 vs first-5 avg 1000
});

test('day-range while market is open → honest null volume ratio', async () => {
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const body = chartResponse([100, 101, 102, 100, 110], [1000, 1000, 1000, 1000, 300], {
    currentTradingPeriod: { regular: { start: nowSec - 3600, end: nowSec + 3600 } },
  });
  const m = await fetchMove('TEST', 'day', okFetch(body), now);
  expect(m.marketOpenNow).toBe(true);
  expect(m.volumeRatio).toBeNull(); // partial-day bar would lie
  expect(m.movePct).toBeCloseTo(10); // price move still real (live intraday)
});

test('week-range during open market keeps the ratio (mostly full bars)', async () => {
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const vols = [1000, 1000, 1000, 1000, 1000, 3000, 3000, 3000, 3000, 3000];
  const closes = [100, 100, 100, 100, 100, 100, 100, 100, 100, 120];
  const body = chartResponse(closes, vols, {
    currentTradingPeriod: { regular: { start: nowSec - 3600, end: nowSec + 3600 } },
  });
  const m = await fetchMove('TEST', 'week', okFetch(body), now);
  expect(m.volumeRatio).toBeCloseTo(3);
});

test('skips null closes (holidays)', async () => {
  const m = await fetchMove('TEST', 'day', okFetch(chartResponse([100, null, 105], [1000, null, 1000])));
  expect(m.movePct).toBeCloseTo(5);
});

test('HTTP failure returns nulls + error, never throws', async () => {
  const failFetch = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
  const m = await fetchMove('TEST', 'day', failFetch);
  expect(m.movePct).toBeNull();
  expect(m.error).toBeTruthy();
});

test('network throw returns nulls + error, never throws', async () => {
  const throwFetch = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  const m = await fetchMove('TEST', 'day', throwFetch);
  expect(m.movePct).toBeNull();
  expect(m.error).toContain('offline');
});

test('unknown ticker (no chart result) returns nulls + error', async () => {
  const body = { chart: { result: null, error: { description: 'No data found' } } };
  const m = await fetchMove('ZZZZZZ', 'day', okFetch(body));
  expect(m.movePct).toBeNull();
  expect(m.error).toContain('No data found');
});

// ---------- intraday "when exactly" ----------

function intradayResponse(closes: (number | null)[], opts: { prevClose?: number; gmtoffset?: number } = {}) {
  const start = 1700055000; // arbitrary session start
  return {
    chart: {
      result: [{
        meta: { chartPreviousClose: opts.prevClose ?? 100, gmtoffset: opts.gmtoffset ?? -18000 },
        timestamp: closes.map((_, i) => start + i * 300),
        indicators: { quote: [{ close: closes }] },
      }],
      error: null,
    },
  };
}

test('fetchIntraday pinpoints the sharpest 15-minute move + gap split', async () => {
  // flat 100 → sudden drop to 90 across bars 6-9 → flat
  const closes = [100, 100, 100, 100, 100, 100, 100, 97, 93, 90, 90, 90, 90];
  const it = await fetchIntraday('TEST', okFetch(intradayResponse(closes, { prevClose: 102 })));
  expect(it.sharpMovePct).toBeCloseTo(-10); // 100 -> 90 inside a 3-bar window
  expect(it.sharpStart).toBeTruthy();
  expect(it.sharpEnd).toBeTruthy();
  expect(it.gapPct).toBeCloseTo(((100 - 102) / 102) * 100); // open vs prev close
  expect(it.intradayPct).toBeCloseTo(-10); // open 100 -> last 90
  expect(it.error).toBeUndefined();
});

test('fetchIntraday failure → nulls + error, never throws', async () => {
  const failFetch = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  const it = await fetchIntraday('TEST', failFetch);
  expect(it.sharpMovePct).toBeNull();
  expect(it.error).toContain('offline');
});

test('a rate-limited request is retried once and succeeds on the second attempt', async () => {
  let calls = 0;
  const flaky = (async () => {
    calls++;
    if (calls === 1) return new Response('rate limited', { status: 429 });
    return new Response(JSON.stringify(chartResponse([100, 101, 102, 100, 110], [1000, 1000, 1000, 1000, 2000])), { status: 200 });
  }) as unknown as typeof fetch;
  const m = await fetchMove('NVDA', 'day', flaky);
  expect(calls).toBe(2);
  expect(m.movePct).not.toBeNull();
  expect(m.error).toBeUndefined();
});

test('an unknown ticker (404) is NOT retried and stays an honest failure', async () => {
  let calls = 0;
  const notFound = (async () => {
    calls++;
    return new Response('no', { status: 404 });
  }) as unknown as typeof fetch;
  const m = await fetchMove('NOSUCHTICKER', 'day', notFound);
  expect(calls).toBe(1);
  expect(m.movePct).toBeNull();
  expect(m.error).toBe('HTTP 404');
});

test('transient classification separates Yahoo hiccups from a bad symbol', async () => {
  const { isTransient } = await import('@/lib/yahoo');
  expect(isTransient('HTTP 429')).toBe(true);
  expect(isTransient('HTTP 503')).toBe(true);
  expect(isTransient('fetch failed')).toBe(true);
  expect(isTransient('HTTP 404')).toBe(false);
  expect(isTransient('no chart data')).toBe(false);
  expect(isTransient(undefined)).toBe(false);
});

// 5-min bars around a NY close on 2026-10-21 (EDT, gmtoffset -14400): 16:00 NY = 20:00 UTC
function extChart(points: [string, number][]) {
  const ts = points.map(([iso]) => Date.parse(iso) / 1000);
  const body = { chart: { result: [{ meta: { gmtoffset: -14400 }, timestamp: ts, indicators: { quote: [{ close: points.map(p => p[1]) }] } }] } };
  const urls: string[] = [];
  const fn = (async (url: string) => { urls.push(url); return new Response(JSON.stringify(body), { status: 200 }); }) as unknown as typeof fetch;
  return { fn, urls };
}

test('pre-market move is measured from the official close, labelled pre', async () => {
  const { fn, urls } = extChart([['2026-10-21T19:55:00Z', 772], ['2026-10-22T10:05:00Z', 765.5]]);
  const e = await fetchExtendedHours('SPY', '2026-10-21', 773, fn);
  expect(urls[0]).toContain('includePrePost=true');
  expect(e!.kind).toBe('pre');
  expect(e!.anchorPrice).toBe(773);
  expect(e!.movePct).toBeCloseTo(((765.5 - 773) / 773) * 100);
  expect(e!.asOf).toBe('2026-10-22 06:05');
});

test('after-hours on the same day is labelled post', async () => {
  const { fn } = extChart([['2026-10-21T19:55:00Z', 100], ['2026-10-21T21:30:00Z', 104]]);
  const e = await fetchExtendedHours('NVDA', '2026-10-21', 100, fn);
  expect(e!.kind).toBe('post');
  expect(e!.movePct).toBeCloseTo(4);
});

test('an index reads its futures, anchored at the futures price at the cash close', async () => {
  const { fn, urls } = extChart([['2026-10-21T19:55:00Z', 7799], ['2026-10-22T10:00:00Z', 7715]]);
  const e = await fetchExtendedHours('^GSPC', '2026-10-21', 7757, fn);
  expect(urls[0]).toContain('ES%3DF');
  expect(e!.kind).toBe('futures');
  expect(e!.anchorPrice).toBe(7799);
  expect(e!.movePct).toBeCloseTo(((7715 - 7799) / 7799) * 100);
});

test('no trading since the close, an index without futures, or a failure → null', async () => {
  const { fn } = extChart([['2026-10-21T19:55:00Z', 100]]);
  expect(await fetchExtendedHours('NVDA', '2026-10-21', 100, fn)).toBeNull();
  expect(await fetchExtendedHours('^VIX', '2026-10-21', 18, fn)).toBeNull();
  const bad = (async () => new Response('', { status: 500 })) as unknown as typeof fetch;
  expect(await fetchExtendedHours('NVDA', '2026-10-21', 100, bad)).toBeNull();
});
