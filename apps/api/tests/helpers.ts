import http from 'node:http';
import path from 'node:path';
import { AppDatabase, setDb } from '../src/db/database';
import { runMigrations } from '../src/db/migrator';
import { createApp } from '../src/app';

export const FAKE_CLI = path.resolve(__dirname, 'fixtures', 'fake-cli.mjs');
export const DESKTOP_TOKEN = 'test-desktop-token-0123456789abcdef';

export interface Reply {
  status: number;
  // Tests read many different answers, so the body is left open.
  body: any;
  headers: Headers;
}

export interface TestApi {
  db: AppDatabase;
  baseUrl: string;
  call(method: string, url: string, options?: { token?: string; body?: unknown; headers?: Record<string, string> }): Promise<Reply>;
  /** Registers a person and returns their token and workspace. */
  person(name?: string): Promise<{ token: string; userId: string; workspaceId: string; email: string }>;
  close(): Promise<void>;
}

export async function startApi(): Promise<TestApi> {
  const db = new AppDatabase(':memory:');
  runMigrations(db);
  setDb(db);
  const server = await new Promise<http.Server>((resolve) => {
    const started = createApp().listen(0, '127.0.0.1', () => resolve(started));
  });
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;
  process.env.PORT = String(port);
  let people = 0;

  const call: TestApi['call'] = async (method, url, options = {}) => {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  };

  return {
    db,
    baseUrl,
    call,
    async person(name = 'Sam') {
      people += 1;
      const email = `person${people}@example.test`;
      const res = await call('POST', '/api/auth/register', { body: { name, email, password: 'a-long-password-1' } });
      if (res.status !== 201) throw new Error(JSON.stringify(res.body));
      return { token: res.body.sessionToken, userId: res.body.user.id, workspaceId: res.body.workspaces[0].id, email };
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      setDb(null);
      db.close();
      delete process.env.PORT;
    },
  };
}
