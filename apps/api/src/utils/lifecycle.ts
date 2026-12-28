type ShutdownHandler = (options: { waitForRuns: boolean }) => void;

let handler: ShutdownHandler | null = null;

export function onShutdownRequest(next: ShutdownHandler): void {
  handler = next;
}

export function requestShutdown(options: { waitForRuns: boolean }): boolean {
  if (!handler) return false;
  const run = handler;
  setImmediate(() => run(options));
  return true;
}
