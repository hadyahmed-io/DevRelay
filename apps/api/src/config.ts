import fs from 'node:fs';
import path from 'node:path';

export const APP_VERSION = '2.1.3';

export function getPort(): number {
  return Number(process.env.PORT || 3001);
}

export function getHost(): string {
  return process.env.HOST || '127.0.0.1';
}

/** Address other programs on this computer use to reach the API. */
export function getLocalBaseUrl(): string {
  const host = getHost();
  const reachable = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return `http://${reachable.includes(':') ? `[${reachable}]` : reachable}:${getPort()}`;
}

export function getDatabasePath(): string {
  return path.resolve(process.env.DATABASE_PATH || path.join('database', 'devrelay.db'));
}

/** Folder that holds database/migrations, docs and scripts, wherever the server was started from. */
export function findProjectFile(...segments: string[]): string | undefined {
  const bases = [
    process.env.DEVRELAY_RESOURCES,
    // The installed app is one bundled file with these folders beside it.
    __dirname,
    path.resolve(__dirname, '../../..'),
    path.resolve(__dirname, '../../../..'),
    process.cwd(),
  ].filter((base): base is string => Boolean(base));
  return bases.map((base) => path.join(base, ...segments)).find((file) => fs.existsSync(file));
}
