import dotenv from 'dotenv';
import { createApp } from './app';
import { getDb } from './db/database';
import { runMigrations } from './db/migrator';
import { AgentService } from './services/agent-service';
import { FileClaimService } from './services/file-claim-service';
import { LocalAgentRunner } from './runner/local-runner';
import { ProviderRegistryService } from './providers/provider-registry';
import { logger } from './utils/logger';

dotenv.config();

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '127.0.0.1';
const SWEEP_INTERVAL_MS = Number(process.env.STALE_AGENT_CHECK_INTERVAL_MS || 10000);

const db = getDb();
const appliedMigrations = runMigrations(db);
if (appliedMigrations.length > 0) {
  logger.info(`Applied ${appliedMigrations.length} database migration(s)`, {
    migrations: appliedMigrations,
  });
}

// Recover any orphaned running executions and detect local providers on startup
const startupRunner = new LocalAgentRunner(db);
const recoveredCount = startupRunner.recoverOrphanedExecutions();
if (recoveredCount > 0) {
  logger.info(`Recovered ${recoveredCount} orphaned agent execution(s) on startup`);
}

const providerRegistry = new ProviderRegistryService(db);
providerRegistry.detectAndVerifyAll().catch((err) => {
  logger.warn('Initial provider verification failed', {
    error: err instanceof Error ? err.message : String(err),
  });
});

const app = createApp();

const sweepTimer = setInterval(() => {
  try {
    const agentService = new AgentService(getDb());
    const fileClaimService = new FileClaimService(getDb());
    agentService.sweepStaleAgents();
    fileClaimService.sweepExpiredClaims();
  } catch (err) {
    logger.error('Error during background coordination sweep', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}, SWEEP_INTERVAL_MS);
sweepTimer.unref?.();

const server = app.listen(PORT, HOST, () => {
  logger.info(`DevRelay API Server & Local Runner listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  clearInterval(sweepTimer);
  try {
    const runner = new LocalAgentRunner(getDb());
    runner.shutdownAllExecutions();
  } catch {
    // Ignore errors during shutdown
  }
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
