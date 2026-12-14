// Runs once per server process, before the first request. The whole app is a
// wrapper around `claude -p`, so the one thing worth proving at boot is that the
// CLI is reachable from *this* process — the failure mode is otherwise invisible
// until an investigation dies mid-run. Imported lazily and only under the node
// runtime, since the resolver touches the filesystem.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { reportClaudeBin } = await import('./lib/claude_bin');
    reportClaudeBin();
  }
}
