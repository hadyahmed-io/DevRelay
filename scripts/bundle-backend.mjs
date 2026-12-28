// Collects everything the installed desktop app needs into build/backend.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build', 'backend');

fs.rmSync(out, { recursive: true, force: true });
await build({
  entryPoints: [path.join(root, 'apps/api/src/server.ts')],
  outfile: path.join(out, 'server.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  legalComments: 'linked',
});
for (const part of ['database/migrations', 'docs/openapi.json', 'apps/web/dist', 'scripts/mcp-stdio-bridge.mjs']) {
  fs.cpSync(path.join(root, part), path.join(out, part), { recursive: true });
}
console.log(`Desktop backend ready in ${path.relative(root, out)}`);
