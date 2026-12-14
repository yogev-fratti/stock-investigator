import { spawn } from 'node:child_process';
import { resolveClaudeBin } from './claude_bin';

// Args added to every claude call: kill all MCP servers (each investigation
// used to boot Gmail/Calendar/etc. — pure startup latency for this task).
// Model: CLAUDE_MODEL from .env.local, otherwise the CLI's `opus` alias.
export const MODEL = process.env.CLAUDE_MODEL || 'opus';
export const BASE_ARGS = ['--model', MODEL, '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}'];

// Retryable failures: parse/stdin races and plain exit 1 (load flake).
// `exited 1\b` deliberately does NOT match "exited 143" (SIGTERM on timeout —
// retrying a 10-minute timeout doubles the hang) or "exited 127" (binary missing).
export const RETRYABLE = /no JSON object|failed to parse|stdin|exited 1\b/i;

// Distinct message for a user cancellation: deliberately not matched by
// RETRYABLE, so a cancelled call is never silently restarted.
export const ABORTED = 'החקירה בוטלה על ידך';

// Logged-out CLI: not retryable (a retry fails the same way), so it gets its own
// Hebrew message telling the user the one thing that fixes it.
export const AUTH_FAILURE = /not logged in|please run \/login|failed to authenticate|oauth session expired|invalid api key/i;
export const NOT_LOGGED_IN = 'claude במחשב התנתק. פתח טרמינל, הקלד claude והתחבר מחדש, ואז נסה שוב';

// Proven `claude -p` wrapper.
// stdin is written only after the 'spawn' event (avoids the empty-stdin race).
// `signal` lets a cancelled investigation actually kill the child process
// instead of leaving it running for a result that will be discarded.
export function runClaudeOnce<T>(prompt: string, payload: string, parse: (raw: string) => T, extraArgs: string[] = [], signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error(ABORTED));
    // Resolved to an absolute path, not left to PATH: the desktop launcher's PATH
    // does not include ~/.local/bin, which is what turned every investigation into
    // `spawn claude ENOENT`. A genuinely missing CLI rejects with a readable reason.
    let bin: string;
    try {
      bin = resolveClaudeBin();
    } catch (e) {
      return reject(e instanceof Error ? e : new Error(String(e)));
    }
    const child = spawn(bin, ['-p', prompt, ...BASE_ARGS, ...extraArgs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 10 * 60 * 1000,
    });
    const onAbort = () => {
      child.kill('SIGTERM');
      reject(new Error(ABORTED));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => signal?.removeEventListener('abort', onAbort);
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { done(); reject(e); });
    child.on('close', (code) => {
      done();
      // Already rejected via onAbort — settling again is a no-op, but skip the
      // misleading "exited 143" message either way.
      if (signal?.aborted) return;
      if (code !== 0) {
        // `claude -p` prints auth failures to stdout, not stderr — without `out`
        // the UI showed a bare "claude exited 1:" (15/10, expired OAuth).
        const detail = (err.trim() || out.trim()).slice(0, 500);
        if (AUTH_FAILURE.test(detail)) return reject(new Error(NOT_LOGGED_IN));
        return reject(new Error(`claude exited ${code}: ${detail}`));
      }
      try {
        resolve(parse(out));
      } catch (e) {
        reject(new Error(`failed to parse: ${e}. output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.on('error', () => { /* EPIPE when claude exits early; close handler reports the real failure */ });
    child.on('spawn', () => {
      child.stdin.write(payload);
      child.stdin.end();
    });
  });
}

export function runClaudeWithRetry<T>(prompt: string, payload: string, parse: (raw: string) => T, extraArgs: string[] = [], signal?: AbortSignal): Promise<T> {
  return runClaudeOnce(prompt, payload, parse, extraArgs, signal).catch((e) => {
    const message = e instanceof Error ? e.message : String(e);
    // A cancelled run must never be retried — that would spawn the very process
    // the user just asked to stop.
    if (!signal?.aborted && RETRYABLE.test(message)) {
      return runClaudeOnce(prompt, payload, parse, extraArgs, signal);
    }
    throw e;
  });
}

// Strips ```json fences (if present) and slices out the outermost {...} object.
export function extractJsonObject(raw: string): string {
  const stripped = raw.replace(/```json\s*/g, '').replace(/```/g, '').trim();
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('no JSON object in output');
  return stripped.slice(start, end + 1);
}

// Repairs the *encoding* of a JSON object emitted by an LLM — never its content.
// Two defects sink real investigations (case 39, GOOGL 31/07: two consecutive
// parse failures burned the retry and the run was lost):
//   1. an unescaped `"` inside a Hebrew sentence (quoting a headline),
//   2. a raw newline / control char inside a string value.
// A quote is treated as the string's closing quote only when the next non-space
// character is JSON structure (, } ] :) or the end of input; anything else means
// the model was quoting inside its own sentence, so the quote gets escaped and
// the sentence survives intact. Trailing commas are dropped in the same pass.
// No value is ever added, removed, or reworded — this only makes the model's
// actual text parseable.
export function repairJson(s: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!inString) {
      if (c === '"') { inString = true; out += c; continue; }
      // trailing comma: a comma whose next non-space char closes the container
      if (c === ',') {
        let j = i + 1;
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === '}' || s[j] === ']') continue;
      }
      out += c;
      continue;
    }
    // inside a string
    if (c === '\\') { out += c + (s[i + 1] ?? ''); i++; continue; }
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && /[ \t\r\n]/.test(s[j])) j++;
      const next = s[j];
      if (j >= s.length || next === ',' || next === '}' || next === ']' || next === ':') {
        inString = false;
        out += c;
      } else {
        out += '\\"'; // interior quote the model forgot to escape
      }
      continue;
    }
    const code = c.charCodeAt(0);
    if (code < 0x20) {
      out += c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t'
        : '\\u' + code.toString(16).padStart(4, '0');
      continue;
    }
    out += c;
  }
  return out;
}

// Extract → parse, falling back to the repaired text only when the raw text will
// not parse. Valid output takes the untouched path, so the repair can never
// alter a well-formed response.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same `any` JSON.parse returns; callers do their own narrowing
export function parseJsonObject(raw: string): any {
  const extracted = extractJsonObject(raw);
  try {
    return JSON.parse(extracted);
  } catch (e) {
    try {
      return JSON.parse(repairJson(extracted));
    } catch {
      throw e; // report the original, more meaningful error
    }
  }
}

// Research call may search AND open articles — titles-from-snippets alone are shallow.
export const WEBSEARCH_ARGS = ['--allowedTools', 'WebSearch', 'WebFetch'];
