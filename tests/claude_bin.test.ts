import { afterEach, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FALLBACK_DIRS, MISSING_CLAUDE, resolveClaudeBin } from '@/lib/claude_bin';

const savedBin = process.env.CLAUDE_BIN;
const savedPath = process.env.PATH;

afterEach(() => {
  if (savedBin === undefined) delete process.env.CLAUDE_BIN;
  else process.env.CLAUDE_BIN = savedBin;
  process.env.PATH = savedPath;
});

function fakeClaude(name = 'claude'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'balash-bin-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, '#!/bin/sh\necho 9.9.9\n', { mode: 0o755 });
  return file;
}

// The bug of 17/08/2026: the desktop launcher's PATH has no ~/.local/bin, so a
// bare 'claude' spawn threw ENOENT and every investigation failed at step one.
test('resolves the CLI even when PATH is the launcher-style minimal PATH', () => {
  delete process.env.CLAUDE_BIN;
  process.env.PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
  const bin = resolveClaudeBin();
  expect(path.isAbsolute(bin)).toBe(true);
  expect(fs.statSync(bin).isFile()).toBe(true);
});

test('an absolute CLAUDE_BIN is used as-is', () => {
  const file = fakeClaude();
  process.env.CLAUDE_BIN = file;
  expect(resolveClaudeBin()).toBe(file);
});

test('a non-executable CLAUDE_BIN fails loudly instead of spawning ENOENT', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'balash-bin-'));
  const file = path.join(dir, 'claude');
  fs.writeFileSync(file, 'not executable', { mode: 0o644 });
  process.env.CLAUDE_BIN = file;
  expect(() => resolveClaudeBin()).toThrow(MISSING_CLAUDE);
});

test('a bare CLAUDE_BIN name is looked up on PATH', () => {
  const file = fakeClaude('claude-test-bin');
  process.env.CLAUDE_BIN = 'claude-test-bin';
  process.env.PATH = path.dirname(file);
  expect(resolveClaudeBin()).toBe(file);
});

test('a missing bare CLAUDE_BIN reports the name, not a raw ENOENT', () => {
  process.env.CLAUDE_BIN = 'definitely-not-installed-cli';
  process.env.PATH = '/nonexistent';
  expect(() => resolveClaudeBin()).toThrow(/definitely-not-installed-cli/);
});

test('the install locations searched after PATH are absolute', () => {
  expect(FALLBACK_DIRS.length).toBeGreaterThan(0);
  for (const dir of FALLBACK_DIRS) expect(path.isAbsolute(dir)).toBe(true);
});
