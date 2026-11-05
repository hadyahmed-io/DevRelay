import readline from 'node:readline';
import { getDb } from '../apps/api/src/db/database';
import { runMigrations } from '../apps/api/src/db/migrator';
import { DevRelayMcpServer } from '../apps/api/src/mcp/mcp-server';

const db = getDb();
runMigrations(db);
const mcpServer = new DevRelayMcpServer(db);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed);
    const actor = mcpServer.resolveActorFromHeaders({
      'x-agent-api-key': process.env.DEVRELAY_AGENT_API_KEY,
    });
    const res = mcpServer.handleJsonRpcRequest(req, actor);
    process.stdout.write(`${JSON.stringify(res)}\n`);
  } catch (err) {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: err instanceof Error ? err.message : 'Parse error',
        },
      })}\n`
    );
  }
});
