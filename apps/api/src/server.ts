import dotenv from 'dotenv';
import { createApp } from './app';
import { getDb } from './db/database';
import { runMigrations } from './db/migrator';
import { AgentService } from './services/agent-service';
import { AuthService } from './services/auth-service';
import { FileClaimService } from './services/file-claim-service';
import { LocalAgentRunner } from './runner/local-runner';
import { ProviderRegistryService } from './providers/provider-registry';
import { eventBroker } from './events/event-broker';
import { onShutdownRequest } from './utils/lifecycle';
import { ensureDesktopToken } from './utils/desktop-token';
import { getDatabasePath, getHost, getPort } from './config';
import { logger } from './utils/logger';

dotenv.config();

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const db = getDb(getDatabasePath());
const migrations = runMigrations(db);
if (migrations.length > 0) logger.info(`Applied ${migrations.length} database migration(s)`, { migrations });
ensureDesktopToken();

const runner = new LocalAgentRunner(db);

const server = createApp().listen(getPort(), getHost(), () => {
  logger.info(`DevRelay is listening on http://${getHost()}:${getPort()}`);

  // Only once the port is ours: a second copy must not touch the first one's runs.
  const recovered = runner.recoverOrphanedExecutions();
  if (recovered > 0) logger.info(`Closed ${recovered} run(s) left over from an earlier session`);
  new ProviderRegistryService(db).detectAndVerifyAll().catch((err) => {
    logger.warn('Checking the installed CLIs failed', { error: errorText(err) });
  });
});

server.on('error', (err: NodeJS.ErrnoException) => {
  logger.error(
    err.code === 'EADDRINUSE'
      ? `Port ${getPort()} is already in use. Close the other program or set PORT.`
      : `The server could not start: ${err.message}`
  );
  db.close();
  process.exit(1);
});

const sweepTimer = setInterval(
  () => {
    try {
      new AgentService(db).sweepStaleAgents();
      new FileClaimService(db).sweepExpiredClaims();
      new AuthService(db).removeExpiredSessions();
    } catch (err) {
      logger.error('Background check failed', { error: errorText(err) });
    }
  },
  Math.max(1000, Number(process.env.STALE_AGENT_CHECK_INTERVAL_MS) || 10_000)
);
sweepTimer.unref();

let closing = false;
async function shutdown(options: { waitForRuns: boolean }): Promise<void> {
  if (closing) return;
  closing = true;
  try {
    if (options.waitForRuns) await runner.waitForAllExecutions();
    else await runner.shutdownAllExecutions();
  } catch (err) {
    logger.error('Could not close every run', { error: errorText(err) });
  }
  clearInterval(sweepTimer);
  eventBroker.closeAll();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 2000).unref();
}

onShutdownRequest((options) => void shutdown(options));
const onSignal = (): void => {
  void shutdown({ waitForRuns: runner.getRunnerStatus().shutdownPolicy === 'wait_for_completion' });
};
process.on('SIGINT', onSignal);
process.on('SIGTERM', onSignal);

// The desktop window holds this pipe open. When it closes, the window is gone.
if (process.env.DEVRELAY_STOP_WITH_STDIN === '1') {
  process.stdin.on('end', () => void shutdown({ waitForRuns: false })).resume();
}
