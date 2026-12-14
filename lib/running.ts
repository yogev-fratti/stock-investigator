// Registry of in-flight investigations, so cancelling a case can actually stop
// the work instead of only relabelling the row.
//
// Before this existed, POST /cancel marked the row failed and returned — but the
// `claude -p` child process kept running to completion (up to the 10-minute
// timeout), burning subscription time and WebSearch calls on a result nobody
// would ever read.
//
// Everything lives in one Next.js server process, so a module-level Map is
// shared between the route that starts an investigation and the route that
// cancels it. A restart clears it, which is correct: the children died too, and
// sweepStuckPending() closes the rows they left behind.

const running = new Map<number, AbortController>();

// Registers an investigation and returns the signal its subprocesses honour.
export function startRun(id: number): AbortSignal {
  abortRun(id); // defensive: a forced re-run must not leave the old one alive
  const controller = new AbortController();
  running.set(id, controller);
  return controller.signal;
}

// Always call this when the pipeline settles, success or failure, so the map
// doesn't grow for the life of the process.
export function endRun(id: number): void {
  running.delete(id);
}

// Returns true if there was a live run to stop.
export function abortRun(id: number): boolean {
  const controller = running.get(id);
  if (!controller) return false;
  controller.abort();
  running.delete(id);
  return true;
}

export function isRunning(id: number): boolean {
  return running.has(id);
}
