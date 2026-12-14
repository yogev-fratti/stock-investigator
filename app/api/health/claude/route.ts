import { execFile } from 'node:child_process';
import { NextResponse } from 'next/server';
import { resolveClaudeBin } from '@/lib/claude_bin';

export const dynamic = 'force-dynamic';

// Functional probe for the one dependency the whole app rests on. Resolving the
// path is not enough — the binary has to actually run as this server's user, so
// this spawns it for real (`--version` returns in well under a second). The
// watchdog polls it; before it existed, a broken CLI showed up only as a failed
// investigation, and only if someone happened to start one.
export async function GET() {
  let bin: string;
  try {
    bin = resolveClaudeBin();
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }

  const result = await new Promise<{ ok: true; version: string } | { ok: false; error: string }>((resolve) => {
    execFile(bin, ['--version'], { timeout: 15_000 }, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, error: `${bin} --version נכשל: ${err.message} ${stderr}`.trim() });
      const version = stdout.trim();
      if (!version) return resolve({ ok: false, error: `${bin} --version לא החזיר כלום` });
      resolve({ ok: true, version });
    });
  });

  return result.ok
    ? NextResponse.json({ ok: true, bin, version: result.version })
    : NextResponse.json({ ok: false, bin, error: result.error }, { status: 503 });
}
