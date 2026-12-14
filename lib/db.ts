import Database from 'better-sqlite3';
import { dbPath } from './paths';
import { nyDate, nyDayStartUtc } from './clock';
import { isRunning } from './running';

export type Range = 'day' | 'week' | 'month' | 'halfyear' | 'year';
export type Verdict = 'company' | 'sector' | 'macro' | 'technical';

export interface Explanation {
  id: number;
  ticker: string;
  range: Range;
  asked_at: string;
  status: 'pending' | 'ready' | 'error';
  stage: string | null;
  price_move_pct: number | null;
  verdict: Verdict | null;
  summary_json: string | null;
  sources_json: string | null;
  error_message: string | null;
  follow_ups_json: string | null;
}

export interface FollowUp { q: string; a: string; asked_at: string; }

// Earnings prep card: a two-phase object. "prep" (before the report) is a
// watchlist of what to look for; "grade" (after) scores what actually landed.
export type EarningsStatus = 'prepping' | 'prepped' | 'grading' | 'graded' | 'error';

export interface EarningsCard {
  id: number;
  ticker: string;
  earnings_date: string | null;   // YYYY-MM-DD, the report date at prep time
  created_at: string;
  updated_at: string;             // bumped on every phase transition; drives the stuck-sweep
  status: EarningsStatus;
  stage: string | null;
  prep_json: string | null;       // the "what to watch" card
  result_json: string | null;     // the "how it landed" grade
  error_message: string | null;
}

let handle: Database.Database | null = null;

function db(): Database.Database {
  if (!handle) {
    handle = new Database(dbPath());
    handle.pragma('journal_mode = WAL');
    handle.exec(`
      CREATE TABLE IF NOT EXISTS explanations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticker TEXT NOT NULL,
        range TEXT NOT NULL,
        asked_at TEXT NOT NULL DEFAULT (datetime('now')),
        status TEXT NOT NULL DEFAULT 'pending',
        stage TEXT,
        price_move_pct REAL,
        verdict TEXT,
        summary_json TEXT,
        sources_json TEXT,
        error_message TEXT
      );
    `);
    // migration for rows created before follow-up chat existed
    const cols = (handle.prepare(`PRAGMA table_info(explanations)`).all() as { name: string }[]).map(c => c.name);
    if (!cols.includes('follow_ups_json')) {
      handle.exec(`ALTER TABLE explanations ADD COLUMN follow_ups_json TEXT`);
    }
    handle.exec(`
      CREATE TABLE IF NOT EXISTS earnings_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticker TEXT NOT NULL,
        earnings_date TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        status TEXT NOT NULL DEFAULT 'prepping',
        stage TEXT,
        prep_json TEXT,
        result_json TEXT,
        error_message TEXT
      );
    `);
    // updated_at added after launch — grading can start long after creation, so
    // the stuck-sweep must key off the current phase's start, not created_at.
    const eCols = (handle.prepare(`PRAGMA table_info(earnings_cards)`).all() as { name: string }[]).map(c => c.name);
    if (!eCols.includes('updated_at')) {
      handle.exec(`ALTER TABLE earnings_cards ADD COLUMN updated_at TEXT`);
      handle.exec(`UPDATE earnings_cards SET updated_at = created_at WHERE updated_at IS NULL`);
    }
  }
  return handle;
}

// Tests point BALASH_DATA_DIR at a fresh temp dir per test; this drops the
// cached handle so the next call re-opens there.
export function _resetForTests(): void {
  handle?.close();
  handle = null;
}

// Test-only escape hatch for fixtures that need raw SQL (e.g. aging a row).
export function _rawDb(): Database.Database {
  return db();
}

export function createExplanation(ticker: string, range: Range): number {
  const r = db().prepare('INSERT INTO explanations (ticker, range) VALUES (?, ?)')
    .run(ticker.toUpperCase().trim(), range);
  return Number(r.lastInsertRowid);
}

export function updateStage(id: number, stage: string): void {
  db().prepare('UPDATE explanations SET stage = ? WHERE id = ?').run(stage, id);
}

// finish/fail only apply to rows still pending: a case the user cancelled
// (or the stuck-sweep already failed) is never overwritten by a late pipeline.
export function finishExplanation(id: number, priceMovePct: number | null, verdict: Verdict, summaryJson: string, sourcesJson: string): void {
  db().prepare(`UPDATE explanations SET status='ready', stage=NULL, price_move_pct=?, verdict=?, summary_json=?, sources_json=? WHERE id=? AND status='pending'`)
    .run(priceMovePct, verdict, summaryJson, sourcesJson, id);
}

export function failExplanation(id: number, message: string): void {
  db().prepare(`UPDATE explanations SET status='error', stage=NULL, error_message=? WHERE id=? AND status='pending'`)
    .run(message, id);
}

// A pending row can only be "live" while the process that created it runs.
// After a server restart the promise is gone — anything pending for longer
// than the hard claude timeout window is dead and gets an honest error.
//
// Two guards keep this from killing a *live* investigation: (1) the window is
// wider than the true worst case — two claude calls at a 10-min timeout each,
// plus retries and Yahoo latency, can legitimately run ~40 min; (2) a row that
// is still in this process's `running` registry is never swept, however long it
// takes, because its result is still coming.
export function sweepStuckPending(maxAgeMinutes = 45): number {
  const stuck = db().prepare(
    `SELECT id FROM explanations WHERE status='pending' AND asked_at < datetime('now', ?)`
  ).all(`-${maxAgeMinutes} minutes`) as { id: number }[];
  const dead = stuck.filter((row) => !isRunning(row.id));
  if (dead.length === 0) return 0;
  const stmt = db().prepare(
    `UPDATE explanations SET status='error', stage=NULL,
       error_message='החקירה נקטעה באמצע (כנראה השרת הופעל מחדש) — פתח תיק חדש'
     WHERE id=? AND status='pending'`
  );
  let changes = 0;
  for (const row of dead) changes += stmt.run(row.id).changes;
  return changes;
}

// Same-day duplicate guard: an open or closed case for this ticker+range from
// today. Error rows are excluded — a retry should really retry.
// "Today" is the New York trading day, not the UTC day: asked_at is stored via
// datetime('now') (UTC), so the NY day is translated into its UTC bounds here.
// Comparing date(asked_at) to date('now') used to split a single trading evening
// across two "days" once UTC rolled over at 20:00 ET.
export function findTodayCase(ticker: string, range: Range, nowMs: number = Date.now()): Explanation | null {
  const from = nyDayStartUtc(nyDate(nowMs));
  const to = nyDayStartUtc(nyDate(nowMs + 86400000));
  const rows = db().prepare(
    `SELECT * FROM explanations
     WHERE ticker = ? AND range = ? AND status IN ('pending','ready')
       AND asked_at >= ? AND asked_at < ?
     ORDER BY id DESC LIMIT 5`
  ).all(ticker.toUpperCase().trim(), range, from, to) as Explanation[];
  // A 'ready' case is reusable. A 'pending' one is only live while its promise
  // still runs in this process — after a restart the promise is gone, so a stale
  // pending row must not be handed back (the user would watch a spinner that can
  // never resolve until the 45-min sweep). Skip it and let a fresh case start.
  // A 'day' case goes stale fast: the price keeps moving through pre-market,
  // the session and after-hours, so only a case from the last hour is reused.
  const fresh = (r: Explanation) =>
    range !== 'day' || Date.parse(r.asked_at.replace(' ', 'T') + 'Z') > nowMs - DAY_CASE_TTL_MS;
  return rows.find((r) => (r.status === 'ready' || isRunning(r.id)) && fresh(r)) ?? null;
}

const DAY_CASE_TTL_MS = 60 * 60 * 1000;

export function getExplanation(id: number): Explanation | null {
  return (db().prepare('SELECT * FROM explanations WHERE id = ?').get(id) as Explanation | undefined) ?? null;
}

export function listExplanations(): Explanation[] {
  return db().prepare('SELECT * FROM explanations ORDER BY id DESC').all() as Explanation[];
}

export function appendFollowUp(id: number, q: string, a: string): FollowUp[] {
  const row = getExplanation(id);
  if (!row) throw new Error(`no case ${id}`);
  const list: FollowUp[] = row.follow_ups_json ? JSON.parse(row.follow_ups_json) : [];
  list.push({ q, a, asked_at: new Date().toISOString() });
  db().prepare('UPDATE explanations SET follow_ups_json = ? WHERE id = ?').run(JSON.stringify(list), id);
  return list;
}

export function deleteExplanation(id: number): void {
  db().prepare('DELETE FROM explanations WHERE id = ?').run(id);
}

export function listByTicker(ticker: string): Explanation[] {
  return db().prepare('SELECT * FROM explanations WHERE ticker = ? ORDER BY id DESC')
    .all(ticker.toUpperCase().trim()) as Explanation[];
}

// ── Earnings prep cards ────────────────────────────────────────────────────

export function createEarningsCard(ticker: string, earningsDate: string | null): number {
  const r = db().prepare('INSERT INTO earnings_cards (ticker, earnings_date) VALUES (?, ?)')
    .run(ticker.toUpperCase().trim(), earningsDate);
  return Number(r.lastInsertRowid);
}

export function updateEarningsStage(id: number, stage: string): void {
  db().prepare(`UPDATE earnings_cards SET stage = ?, updated_at = datetime('now') WHERE id = ?`).run(stage, id);
}

// prep only lands on a card still prepping — a card the user deleted or that the
// stuck-sweep already failed is never overwritten by a late pipeline.
export function finishPrep(id: number, earningsDate: string | null, prepJson: string): void {
  db().prepare(`UPDATE earnings_cards SET status='prepped', stage=NULL, earnings_date=COALESCE(?, earnings_date), prep_json=?, updated_at=datetime('now') WHERE id=? AND status='prepping'`)
    .run(earningsDate, prepJson, id);
}

// Moves a prepped card into grading. Returns true only if it actually flipped —
// guards against double-grading or grading a card that isn't ready yet. Bumps
// updated_at so the stuck-sweep measures from the grade start, not creation.
export function startGrade(id: number): boolean {
  const r = db().prepare(`UPDATE earnings_cards SET status='grading', stage='grade-start', error_message=NULL, updated_at=datetime('now') WHERE id=? AND status IN ('prepped','graded','error')`)
    .run(id);
  return r.changes > 0;
}

export function finishGrade(id: number, resultJson: string): void {
  db().prepare(`UPDATE earnings_cards SET status='graded', stage=NULL, result_json=?, updated_at=datetime('now') WHERE id=? AND status='grading'`)
    .run(resultJson, id);
}

// A failure is scoped to whichever phase was live — a prep flake must not wipe an
// already-good grade, and a grade flake must not wipe the prep card.
export function failEarnings(id: number, message: string): void {
  db().prepare(`UPDATE earnings_cards SET status='error', stage=NULL, error_message=?, updated_at=datetime('now') WHERE id=? AND status IN ('prepping','grading')`)
    .run(message, id);
}

// Same as sweepStuckPending for investigations: a card stuck prepping/grading
// past the hard claude timeout window is dead (server restart) and gets an
// honest error so the UI stops spinning forever. Keys off updated_at — the
// current phase's start — so re-grading an old card isn't swept the instant it
// begins.
export function sweepStuckEarnings(maxAgeMinutes = 25): number {
  const r = db().prepare(
    `UPDATE earnings_cards SET status='error', stage=NULL, updated_at=datetime('now'),
       error_message='ההכנה נקטעה באמצע (כנראה השרת הופעל מחדש) — פתח כרטיס חדש'
     WHERE status IN ('prepping','grading') AND updated_at < datetime('now', ?)`
  ).run(`-${maxAgeMinutes} minutes`);
  return r.changes;
}

// Reuse an open/prepped card for the same ticker if its earnings date hasn't
// passed yet — a prep costs minutes of claude + WebSearch, no point redoing it.
export function findActiveCard(ticker: string, todayIso: string): EarningsCard | null {
  return (db().prepare(
    `SELECT * FROM earnings_cards
     WHERE ticker = ? AND status IN ('prepping','prepped','grading','graded')
       AND (earnings_date IS NULL OR earnings_date >= ?)
     ORDER BY id DESC LIMIT 1`
  ).get(ticker.toUpperCase().trim(), todayIso) as EarningsCard | undefined) ?? null;
}

export function getEarningsCard(id: number): EarningsCard | null {
  return (db().prepare('SELECT * FROM earnings_cards WHERE id = ?').get(id) as EarningsCard | undefined) ?? null;
}

export function listEarningsCards(): EarningsCard[] {
  return db().prepare('SELECT * FROM earnings_cards ORDER BY id DESC').all() as EarningsCard[];
}

export function deleteEarningsCard(id: number): void {
  db().prepare('DELETE FROM earnings_cards WHERE id = ?').run(id);
}
