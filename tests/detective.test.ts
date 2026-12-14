import { beforeEach, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parsePeers, parseInvestigation, investigate } from '@/lib/detective';
import * as db from '@/lib/db';
import type { MoveData } from '@/lib/yahoo';

test('parsePeers validates shape', () => {
  const raw = '```json\n{"sector_etf":"SMH","sector_name_he":"שבבים","competitors":["AMD","AVGO"]}\n```';
  const p = parsePeers(raw);
  expect(p.sectorEtf).toBe('SMH');
  expect(p.competitors).toEqual(['AMD', 'AVGO']);
});

test('parsePeers drops junk: self-ticker, company names, duplicates', () => {
  const raw = JSON.stringify({
    sector_etf: 'xly',
    sector_name_he: 'צריכה',
    competitors: ['TSLA', 'GM', 'General Motors Company', 'gm', 'RIVN'],
  });
  const p = parsePeers(raw, 'TSLA');
  expect(p.sectorEtf).toBe('XLY');
  expect(p.competitors).toEqual(['GM', 'RIVN']);
});

test('parsePeers rejects missing fields', () => {
  expect(() => parsePeers('{"sector_etf":"SMH"}')).toThrow();
  expect(() => parsePeers('{"sector_etf":"SMH","competitors":["Advanced Micro Devices"]}')).toThrow(/no valid competitors/);
});

test('parseInvestigation reads cause taxonomy; junk cause → unknown', () => {
  const good = JSON.stringify({
    verdict: 'company', confidence: 'high', tldr: 'x',
    cause_type: 'analyst', cause_detail: 'מורגן סטנלי הוריד מחיר יעד ב-16.7',
    story: ['פסקה'], news: [], competitors_note: '',
  });
  const inv = parseInvestigation(good);
  expect(inv.cause).toEqual({ type: 'analyst', detail: 'מורגן סטנלי הוריד מחיר יעד ב-16.7' });

  const junk = JSON.stringify({
    verdict: 'company', confidence: 'high', tldr: 'x',
    cause_type: 'aliens', story: ['פסקה'], news: [], competitors_note: '',
  });
  expect(parseInvestigation(junk).cause.type).toBe('unknown');
});

test('parseInvestigation validates verdict, news urls, tldr and confidence', () => {
  const raw = JSON.stringify({
    verdict: 'sector',
    confidence: 'high',
    tldr: 'כל הסקטור ירד ביחד',
    story: ['פסקה'],
    news: [
      { title: 'כותרת', date: '2026-07-15', source: 'Reuters', url: 'https://x.com/a' },
      { title: 'בלי קישור', date: '2026-07-15', source: 'X', url: '' },
    ],
    competitors_note: 'כולן ירדו',
  });
  const inv = parseInvestigation(raw);
  expect(inv.verdict).toBe('sector');
  expect(inv.confidence).toBe('high');
  expect(inv.tldr).toBe('כל הסקטור ירד ביחד');
  expect(inv.news).toHaveLength(1);
});

test('parseInvestigation reads tight format: single-string story + key_points bullets', () => {
  const raw = JSON.stringify({
    verdict: 'company', confidence: 'high', tldr: 'דוח חזק העיף אותה',
    cause_type: 'earnings', cause_detail: 'דוח Q2 ב-16.7',
    key_points: ['הכנסות +18% מעל התחזית', 'העלו תחזית שנתית', '  ', 'המניה בשיא'],
    story: 'פסקת הרחבה אחת קצרה.',
    news: [], competitors_note: '',
  });
  const inv = parseInvestigation(raw);
  expect(inv.story).toEqual(['פסקת הרחבה אחת קצרה.']);
  expect(inv.keyPoints).toEqual(['הכנסות +18% מעל התחזית', 'העלו תחזית שנתית', 'המניה בשיא']);
});

test('parseInvestigation reads behind_scenes, and old rows without it stay empty', () => {
  const withIt = parseInvestigation(JSON.stringify({
    verdict: 'company', confidence: 'high', tldr: 'דוח חזק',
    behind_scenes: '  החשש היה שהביקוש מתקרר — הדוח הרג את החשש.  ',
    story: 'פסקה.', news: [], competitors_note: '',
  }));
  expect(withIt.behindScenes).toBe('החשש היה שהביקוש מתקרר — הדוח הרג את החשש.');

  const without = parseInvestigation(JSON.stringify({
    verdict: 'company', confidence: 'high', tldr: 'דוח חזק', story: 'פסקה.', news: [], competitors_note: '',
  }));
  expect(without.behindScenes).toBe('');
});

test('parseInvestigation defaults: missing tldr falls back to story, bad confidence → medium', () => {
  const raw = JSON.stringify({
    verdict: 'company',
    confidence: 'certain',
    story: ['המניה עלתה בגלל דוח. עוד פרטים.'],
    news: [],
    competitors_note: '',
  });
  const inv = parseInvestigation(raw);
  expect(inv.confidence).toBe('medium');
  expect(inv.tldr).toBe('המניה עלתה בגלל דוח');
});

test('parseInvestigation rejects bad verdict', () => {
  expect(() => parseInvestigation('{"verdict":"alien","story":["x"],"news":[],"competitors_note":""}')).toThrow(/verdict/);
});

test('parseInvestigation accepts technical verdict (no-news correction)', () => {
  const raw = JSON.stringify({
    verdict: 'technical',
    confidence: 'low',
    tldr: 'תיקון טכני',
    story: ['תיקון אחרי ראלי, בלי חדשות'],
    news: [],
    competitors_note: '',
    no_news_note: 'לא נמצאו חדשות מהותיות',
  });
  const inv = parseInvestigation(raw);
  expect(inv.verdict).toBe('technical');
  expect(inv.confidence).toBe('low');
  expect(inv.noNewsNote).toContain('לא נמצאו');
});

// --- full pipeline with injected deps ---
beforeEach(() => {
  process.env.BALASH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'balash-'));
  db._resetForTests();
});

function move(symbol: string, pct: number | null): MoveData {
  if (pct === null) {
    return {
      symbol, movePct: null, startPrice: null, endPrice: null,
      windowStart: null, windowEnd: null,
      volumeRatio: null, marketOpenNow: false,
      fiftyTwoWeekHigh: null, fiftyTwoWeekLow: null, longName: null, technicals: null,
      currency: null, source: 'Yahoo Finance', fetchedAt: new Date().toISOString(), error: 'down', bars: [],
    };
  }
  return {
    symbol, movePct: pct, startPrice: 100, endPrice: 100 + pct,
    windowStart: '2026-07-10', windowEnd: '2026-07-17',
    volumeRatio: 1.5, marketOpenNow: false,
    fiftyTwoWeekHigh: 200, fiftyTwoWeekLow: 80, longName: `${symbol} Corp`,
    technicals: { rsi14: 55, sma20: 98, sma50: 95, vsSma50Pct: 5, pctFrom52wHigh: -20, pctFrom52wLow: 25 },
    currency: 'USD', source: 'Yahoo Finance', fetchedAt: new Date().toISOString(),
    bars: [{ d: '2026-07-10', c: 100 }, { d: '2026-07-17', c: 100 + pct }],
  };
}

const INV = {
  verdict: 'sector', confidence: 'high', tldr: 'הסקטור ירד', keyPoints: ['נקודה'],
  story: ['פסקה'], news: [], competitorsNote: 'גם AMD ירדה', noNewsNote: 'לא נמצאו חדשות',
};

const noIntraday = async () => ({
  sharpStart: null, sharpEnd: null, sharpMovePct: null, gapPct: null, intradayPct: null, error: 'n/a',
});
const noExt = async () => null;
const noFund = async () => ({ nextEarnings: null, lastEarnings: null, daysToEarnings: null, analystActions: [], error: 'n/a' });

test('investigate passes calendar anchor + residual to the research call', async () => {
  const id = db.createExplanation('NVDA', 'week');
  let researchPayload = '';
  await investigate(id, 'NVDA', 'week', {
    fetchMove: async (s) => move(s, s === 'NVDA' ? -8 : -6),
    fetchFundamentals: noFund,
    fetchExtendedHours: noExt,
    runClaude: (async (prompt: string, payload: string) => {
      if (prompt.includes('sector_etf')) return { sectorEtf: 'SMH', sectorNameHe: 'שבבים', competitors: ['AMD'] };
      researchPayload = payload;
      return INV;
    }) as never,
  });
  const p = JSON.parse(researchPayload);
  expect(p.window_start).toBe('2026-07-10');
  expect(p.window_end).toBe('2026-07-17');
  expect(p.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(p.move_vs_spy_pct).toBeCloseTo(-8 - -6);
  expect(p.company_name).toBe('NVDA Corp');
  // bar series must NOT bloat the prompt — but must survive into the saved case
  expect(p.numbers.ticker.bars).toBeUndefined();
  const summary = JSON.parse(db.getExplanation(id)!.summary_json!);
  expect(summary.numbers.ticker.bars.length).toBeGreaterThan(0);
});

test('investigate happy path saves ready row with contract JSON', async () => {
  const id = db.createExplanation('NVDA', 'week');
  await investigate(id, 'NVDA', 'week', {
    fetchMove: async (s) => move(s, s === 'NVDA' ? -8 : -6),
    fetchFundamentals: noFund,
    fetchExtendedHours: noExt,
    runClaude: (async (prompt: string) =>
      prompt.includes('sector_etf')
        ? { sectorEtf: 'SMH', sectorNameHe: 'שבבים', competitors: ['AMD'] }
        : INV
    ) as never,
  });
  const row = db.getExplanation(id)!;
  expect(row.status).toBe('ready');
  expect(row.verdict).toBe('sector');
  expect(row.price_move_pct).toBeCloseTo(-8);
  const summary = JSON.parse(row.summary_json!);
  expect(summary.numbers.ticker.symbol).toBe('NVDA');
  expect(summary.investigation.tldr).toBe('הסקטור ירד');
  expect(summary.portfolio).toBeUndefined();
});

test('day-range investigation carries the sharpest-15min moment into the research payload', async () => {
  const id = db.createExplanation('NVDA', 'day');
  let researchPayload = '';
  await investigate(id, 'NVDA', 'day', {
    fetchMove: async (s) => move(s, -4),
    fetchIntraday: async () => ({
      sharpStart: '10:30', sharpEnd: '10:45', sharpMovePct: -2.6, gapPct: -0.5, intradayPct: -3.4,
    }),
    fetchFundamentals: noFund,
    fetchExtendedHours: noExt,
    runClaude: (async (prompt: string, payload: string) => {
      if (prompt.includes('sector_etf')) return { sectorEtf: 'SMH', sectorNameHe: 'שבבים', competitors: ['AMD'] };
      researchPayload = payload;
      return { ...INV };
    }) as never,
  });
  const p = JSON.parse(researchPayload);
  expect(p.intraday.sharpest_15min.from).toBe('10:30');
  expect(p.intraday.sharpest_15min.move_pct).toBeCloseTo(-2.6);
  expect(p.intraday.overnight_gap_pct).toBeCloseTo(-0.5);
  const summary = JSON.parse(db.getExplanation(id)!.summary_json!);
  expect(summary.intraday.sharpStart).toBe('10:30');
});

test('ticker fetch failure → row fails honestly, no throw', async () => {
  const id = db.createExplanation('XXXX', 'day');
  await investigate(id, 'XXXX', 'day', {
    fetchMove: async (s) => move(s, null),
    fetchIntraday: noIntraday,
    fetchFundamentals: noFund,
    fetchExtendedHours: noExt,
    runClaude: (async () => { throw new Error('should not be called'); }) as never,
  });
  const row = db.getExplanation(id)!;
  expect(row.status).toBe('error');
  expect(row.error_message).toContain('נתון לא זמין');
});

test('claude research failure → row fails, not stuck pending', async () => {
  const id = db.createExplanation('NVDA', 'day');
  await investigate(id, 'NVDA', 'day', {
    fetchMove: async (s) => move(s, -3),
    fetchIntraday: noIntraday,
    fetchFundamentals: noFund,
    fetchExtendedHours: noExt,
    runClaude: (async (prompt: string) => {
      if (prompt.includes('sector_etf')) return { sectorEtf: 'SMH', sectorNameHe: 'שבבים', competitors: ['AMD'] };
      throw new Error('claude exited 1: overloaded');
    }) as never,
  });
  const row = db.getExplanation(id)!;
  expect(row.status).toBe('error');
  expect(row.error_message).toContain('exited 1');
});

test('market closed → pre-market + S&P futures reach the research payload and the saved case', async () => {
  const id = db.createExplanation('NVDA', 'day');
  let researchPayload = '';
  const calls: string[] = [];
  await investigate(id, 'NVDA', 'day', {
    fetchMove: async (s) => move(s, 1.2),
    fetchIntraday: noIntraday,
    fetchFundamentals: noFund,
    fetchExtendedHours: async (s) => {
      calls.push(s);
      return s === '^GSPC'
        ? { kind: 'futures', sourceSymbol: 'ES=F', price: 7715, anchorPrice: 7799, movePct: -1.07, asOf: '2026-07-18 06:00' }
        : { kind: 'pre', sourceSymbol: 'NVDA', price: 98, anchorPrice: 101.2, movePct: -3.16, asOf: '2026-07-18 06:10' };
    },
    runClaude: (async (prompt: string, payload: string) => {
      if (prompt.includes('sector_etf')) return { sectorEtf: 'SMH', sectorNameHe: 'שבבים', competitors: ['AMD'] };
      researchPayload = payload;
      return { ...INV };
    }) as never,
  });
  expect(calls).toEqual(['NVDA', '^GSPC']);
  const p = JSON.parse(researchPayload);
  expect(p.extended_hours.session).toBe('פרי־מרקט');
  expect(p.extended_hours.move_pct_since_last_close).toBeCloseTo(-3.16);
  expect(p.market_extended_hours.symbol).toBe('ES=F');
  const summary = JSON.parse(db.getExplanation(id)!.summary_json!);
  expect(summary.extended.kind).toBe('pre');
  expect(summary.marketExtended.sourceSymbol).toBe('ES=F');
});

test('market open → no extended-hours fetch at all', async () => {
  const id = db.createExplanation('NVDA', 'day');
  let called = false;
  await investigate(id, 'NVDA', 'day', {
    fetchMove: async (s) => ({ ...move(s, 1.2), marketOpenNow: true }),
    fetchIntraday: noIntraday,
    fetchFundamentals: noFund,
    fetchExtendedHours: async () => { called = true; return null; },
    runClaude: (async (prompt: string) =>
      prompt.includes('sector_etf') ? { sectorEtf: 'SMH', sectorNameHe: 'שבבים', competitors: ['AMD'] } : INV
    ) as never,
  });
  expect(called).toBe(false);
  expect(db.getExplanation(id)!.status).toBe('ready');
});
