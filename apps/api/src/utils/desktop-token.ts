import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The desktop window signs in without a password. It proves it is the desktop window by sending a
 * secret kept in the app's own data folder, so other programs and web pages cannot do the same.
 */
export function ensureDesktopToken(): void {
  const dataDir = process.env.DEVRELAY_DATA_DIR;
  if (!dataDir || process.env.DEVRELAY_DESKTOP_TOKEN) return;
  const file = path.join(dataDir, 'desktop-token');
  fs.mkdirSync(dataDir, { recursive: true });
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
  const token = existing.length >= 32 ? existing : crypto.randomBytes(32).toString('hex');
  if (token !== existing) fs.writeFileSync(file, token, { mode: 0o600 });
  process.env.DEVRELAY_DESKTOP_TOKEN = token;
}

export function isDesktopToken(value: unknown): boolean {
  const expected = process.env.DEVRELAY_DESKTOP_TOKEN;
  if (!expected || typeof value !== 'string') return false;
  const a = crypto.createHash('sha256').update(value).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}
