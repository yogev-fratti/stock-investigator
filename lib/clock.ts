// Everything this app reasons about — which trading day a move happened on, when
// earnings land, whether a case was already opened "today" — is anchored to the
// New York exchange calendar, never to UTC and never to the machine's local time.
//
// The bug this replaces: `new Date().toISOString().slice(0, 10)` was used as
// "today". Between 20:00 and 00:00 New York time (normal trading + after-hours),
// UTC has already rolled over to the next date, so the investigator was told to
// look for news on a day that had not happened yet on the exchange.

const NY = 'America/New_York';

// en-CA formats as YYYY-MM-DD, which is exactly the shape the rest of the code
// compares lexicographically against Yahoo's date strings.
const nyDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit',
});

// Calendar date on the New York exchange for a given instant. Default: now.
export function nyDate(ms: number = Date.now()): string {
  return nyDateFormat.format(new Date(ms));
}

// UTC instant of New York midnight that opens the given NY calendar date.
// Used to translate an NY day into the UTC range that SQLite's datetime('now')
// timestamps are stored in.
export function nyDayStartUtc(nyDay: string): string {
  const guess = Date.parse(`${nyDay}T00:00:00Z`);
  // Offset differs across DST, so resolve it against the target date itself.
  const offsetMin = nyOffsetMinutes(guess);
  return new Date(guess + offsetMin * 60000).toISOString().replace('T', ' ').slice(0, 19);
}

// Minutes to ADD to an NY wall-clock time to get UTC (300 in EST, 240 in EDT).
function nyOffsetMinutes(ms: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: NY, hour12: false, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return Math.round((ms - asUtc) / 60000);
}

// Number of whole days between two YYYY-MM-DD calendar dates. Both are treated
// as plain calendar dates, so DST never shifts the count.
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}
