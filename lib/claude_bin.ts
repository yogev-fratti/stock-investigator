import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Why this file exists (17/08/2026): every investigation died with
// `spawn claude ENOENT`. The binary was installed and fine — the *server* could
// not see it. The desktop launcher starts the server from an AppleScript
// `do shell script`, whose PATH is /usr/bin:/bin:/usr/sbin:/sbin plus whatever
// the launcher prepends; ~/.local/bin (where the native installer puts the CLI)
// was not in it, so a bare 'claude' spawn resolved to nothing.
//
// Resolving off PATH alone is therefore not safe for this app: the process
// environment depends on who started it, and the two parents that matter
// (Terminal, desktop launcher) disagree. So: try PATH, then the places the CLI
// actually installs itself, and fail with a sentence that says what to do.

// Searched in order, after $PATH. Absolute so they hold no matter the parent.
export const FALLBACK_DIRS = [
  path.join(os.homedir(), '.local', 'bin'), // native installer (current install)
  path.join(os.homedir(), '.claude', 'local'), // older local install
  '/opt/homebrew/bin',
  '/usr/local/bin',
];

export const MISSING_CLAUDE = 'ה-CLI של claude לא נמצא מהשרת הזה';

let cached: string | null = null;

function isExecutableFile(p: string): boolean {
  try {
    // Both calls follow symlinks — ~/.local/bin/claude is a symlink into versions/.
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function searchDirs(dirs: string[], name: string): string | null {
  for (const dir of dirs) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

function pathDirs(): string[] {
  return (process.env.PATH ?? '').split(path.delimiter);
}

/**
 * Absolute path to the claude CLI, or throws with an actionable Hebrew message.
 * CLAUDE_BIN wins when set (tests point it at a fixture); otherwise the result
 * is cached, since the filesystem does not move under a running server.
 */
export function resolveClaudeBin(): string {
  const override = process.env.CLAUDE_BIN;
  if (override) {
    if (!override.includes(path.sep)) {
      // A bare name is an explicit "look it up" — same search, different name.
      const found = searchDirs([...pathDirs(), ...FALLBACK_DIRS], override);
      if (found) return found;
      throw new Error(`${MISSING_CLAUDE}: CLAUDE_BIN=${override} לא נמצא ב-PATH`);
    }
    if (isExecutableFile(override)) return override;
    throw new Error(`${MISSING_CLAUDE}: CLAUDE_BIN=${override} אינו קובץ הרצה`);
  }

  if (cached) return cached;
  const found = searchDirs([...pathDirs(), ...FALLBACK_DIRS], 'claude');
  if (!found) {
    throw new Error(
      `${MISSING_CLAUDE} — חיפשנו ב-PATH ובנתיבים ${FALLBACK_DIRS.join(', ')}. ` +
        'תיקון: הגדר CLAUDE_BIN לנתיב המלא של ה-CLI ב-.env.local, או התקן מחדש את ה-CLI.',
    );
  }
  cached = found;
  return found;
}

/** Boot-time log line, so server.log answers "why did every investigation fail". */
export function reportClaudeBin(): void {
  try {
    console.log(`[preflight] claude CLI: ${resolveClaudeBin()}`);
  } catch (e) {
    console.error(`[preflight] ${e instanceof Error ? e.message : e}`);
  }
}
