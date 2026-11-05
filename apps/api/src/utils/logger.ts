const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'apikey',
  'api_key',
  'rawkey',
  'raw_key',
  'keyhash',
  'key_hash',
  'token',
  'tokenhash',
  'token_hash',
  'sessiontoken',
  'session_token',
  'authorization',
  'cookie',
  'set-cookie',
  'secret',
  'x-agent-api-key',
]);

const SECRET_PATTERNS = [
  /dvr_[a-zA-Z0-9_-]{12,}/g,
  /dvrs_[a-zA-Z0-9_-]{12,}/g,
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /github_pat_[a-zA-Z0-9_]{20,}/g,
  /AIza[0-9A-Za-z-_]{25,}/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export function redactString(input: string): string {
  let result = input;
  for (const pattern of SECRET_PATTERNS) {
    result = result.replace(pattern, '[REDACTED_SECRET]');
  }
  return result;
}

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return redactString(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1));
  }

  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        output[k] = '[REDACTED]';
      } else {
        output[k] = redactObject(v, depth + 1);
      }
    }
    return output;
  }

  return value;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = {
      level: 'info',
      timestamp: new Date().toISOString(),
      message: redactString(message),
      ...(meta ? { meta: redactObject(meta) } : {}),
    };
    console.log(JSON.stringify(entry));
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = {
      level: 'warn',
      timestamp: new Date().toISOString(),
      message: redactString(message),
      ...(meta ? { meta: redactObject(meta) } : {}),
    };
    console.warn(JSON.stringify(entry));
  },
  error(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = {
      level: 'error',
      timestamp: new Date().toISOString(),
      message: redactString(message),
      ...(meta ? { meta: redactObject(meta) } : {}),
    };
    console.error(JSON.stringify(entry));
  },
};
