import crypto from 'node:crypto';

export function newId(prefix?: string): string {
  const uuid = crypto.randomUUID();
  return prefix ? `${prefix}_${uuid.replace(/-/g, '').slice(0, 16)}` : uuid;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derivedKey}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  const expectedBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);

  if (expectedBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(expectedBuffer, derivedBuffer);
}

export function hashSha256(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function verifySha256(raw: string, expectedHexHash: string): boolean {
  const computedHex = hashSha256(raw);
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(expectedHexHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = `dvrs_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashSha256(rawToken);
  return { rawToken, tokenHash };
}

export interface GeneratedAgentKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function generateAgentApiKey(): GeneratedAgentKey {
  const secretPart = crypto.randomBytes(24).toString('hex');
  const rawKey = `dvr_live_${secretPart}`;
  const keyPrefix = rawKey.slice(0, 15);
  const keyHash = hashSha256(rawKey);
  return { rawKey, keyPrefix, keyHash };
}
