import { expect, test } from 'vitest';
import { extractJsonObject, parseJsonObject, RETRYABLE, BASE_ARGS } from '@/lib/claude_cli';

test('retry heuristic: plain exit 1 retries, timeout (143) and missing binary (127) do not', () => {
  expect(RETRYABLE.test('claude exited 1: overloaded')).toBe(true);
  expect(RETRYABLE.test('claude exited 143: ')).toBe(false);
  expect(RETRYABLE.test('claude exited 127: not found')).toBe(false);
  expect(RETRYABLE.test('failed to parse: x')).toBe(true);
});

test('every claude call strips MCP servers', () => {
  expect(BASE_ARGS).toContain('--strict-mcp-config');
  expect(BASE_ARGS.join(' ')).toContain('"mcpServers":{}');
});

test('extracts fenced JSON', () => {
  const raw = 'Here:\n```json\n{"verdict":"sector","story":["א"]}\n```\ndone';
  expect(JSON.parse(extractJsonObject(raw)).verdict).toBe('sector');
});

test('extracts bare outermost object with nested braces', () => {
  const raw = 'noise {"a":{"b":1},"c":[{"d":2}]} trailing';
  expect(JSON.parse(extractJsonObject(raw)).c[0].d).toBe(2);
});

test('throws when no JSON present', () => {
  expect(() => extractJsonObject('אין כאן כלום')).toThrow(/no JSON object/);
});

// Regression: case 39 (GOOGL, 31/07) died on an unescaped quote inside the
// Hebrew tldr — twice in a row, so the retry burned and the run was lost.
test('repairs an unescaped quote inside a Hebrew string, keeping the text intact', () => {
  const raw = '{"tldr": "גוגל קפצה אחרי ש"Gemini Robotics 2" הוצג", "verdict": "company"}';
  const o = parseJsonObject(raw);
  expect(o.verdict).toBe('company');
  expect(o.tldr).toBe('גוגל קפצה אחרי ש"Gemini Robotics 2" הוצג');
});

test('repairs a raw newline inside a string value', () => {
  const o = parseJsonObject('{"story": "שורה ראשונה\nשורה שנייה"}');
  expect(o.story).toBe('שורה ראשונה\nשורה שנייה');
});

test('repairs trailing commas in objects and arrays', () => {
  const o = parseJsonObject('{"news": [{"url": "https://x.com"},], "verdict": "sector",}');
  expect(o.verdict).toBe('sector');
  expect(o.news[0].url).toBe('https://x.com');
});

test('a comma inside a string is never mistaken for a trailing comma', () => {
  const o = parseJsonObject('{"a": "שלום, עולם", "b": "x,"}');
  expect(o.a).toBe('שלום, עולם');
  expect(o.b).toBe('x,');
});

test('valid JSON takes the untouched path — repair can never rewrite a good response', () => {
  const raw = '{"tldr": "הוא אמר \\"שלום\\" ואז הלך", "n": 1.5, "esc": "a\\\\"}';
  expect(parseJsonObject(raw)).toEqual(JSON.parse(raw));
});

test('unrepairable output still throws the original parse error', () => {
  expect(() => parseJsonObject('{"a": @@@}')).toThrow(SyntaxError);
  expect(() => parseJsonObject('no braces here')).toThrow(/no JSON object/);
});

test('an aborted call kills the child process instead of leaving it running', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { runClaudeWithRetry, ABORTED } = await import('@/lib/claude_cli');

  const pidFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'balash-pid-')), 'pid');
  process.env.SLOW_CLAUDE_PIDFILE = pidFile;
  process.env.CLAUDE_BIN = path.resolve('tests/fixtures/slow-claude.sh');

  const controller = new AbortController();
  const call = runClaudeWithRetry('p', 'payload', (r) => r, [], controller.signal);

  // Wait for the child to actually be up before cancelling.
  for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 20));
  const pid = Number(fs.readFileSync(pidFile, 'utf8').trim().replace('PID:', ''));
  expect(pid).toBeGreaterThan(0);

  controller.abort();
  await expect(call).rejects.toThrow(ABORTED);

  // process.kill(pid, 0) throws ESRCH once the process is gone.
  let alive = true;
  for (let i = 0; i < 100; i++) {
    try { process.kill(pid, 0); await new Promise((r) => setTimeout(r, 20)); } catch { alive = false; break; }
  }
  expect(alive).toBe(false);
});

test('a cancelled call is never retried, even when the failure looks retryable', async () => {
  const { runClaudeWithRetry, ABORTED } = await import('@/lib/claude_cli');
  const controller = new AbortController();
  controller.abort();
  // Already aborted before spawn: rejects immediately, and no process is started.
  await expect(runClaudeWithRetry('p', 'x', (r) => r, [], controller.signal)).rejects.toThrow(ABORTED);
});
