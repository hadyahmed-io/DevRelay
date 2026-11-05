import { DatabaseSync, SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export class AppDatabase {
  public readonly raw: DatabaseSync;
  private transactionDepth = 0;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    this.raw = new DatabaseSync(dbPath, {
      enableForeignKeyConstraints: true,
    });

    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.raw.exec('PRAGMA busy_timeout = 5000;');
    if (dbPath !== ':memory:') {
      this.raw.exec('PRAGMA journal_mode = WAL;');
      this.raw.exec('PRAGMA synchronous = NORMAL;');
    }
  }

  public exec(sql: string): void {
    this.raw.exec(sql);
  }

  public run(sql: string, ...params: SQLInputValue[]): RunResult {
    const stmt = this.raw.prepare(sql);
    const res = stmt.run(...params);
    return {
      changes: Number(res.changes),
      lastInsertRowid: Number(res.lastInsertRowid),
    };
  }

  public get<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T | undefined {
    const stmt = this.raw.prepare(sql);
    const row = stmt.get(...params);
    if (!row) return undefined;
    return { ...row } as T;
  }

  public all<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T[] {
    const stmt = this.raw.prepare(sql);
    const rows = stmt.all(...params);
    return rows.map((r) => ({ ...r } as T));
  }

  /**
   * Executes a callback inside an atomic transaction.
   * Top-level transactions use BEGIN IMMEDIATE to acquire a write lock immediately
   * and prevent concurrent write races. Nested calls use SAVEPOINT.
   */
  public transaction<T>(fn: () => T): T {
    const depth = this.transactionDepth;
    const savepointName = `sp_${depth}`;
    this.transactionDepth++;

    if (depth === 0) {
      this.raw.exec('BEGIN IMMEDIATE;');
    } else {
      this.raw.exec(`SAVEPOINT ${savepointName};`);
    }

    try {
      const result = fn();
      if (depth === 0) {
        this.raw.exec('COMMIT;');
      } else {
        this.raw.exec(`RELEASE SAVEPOINT ${savepointName};`);
      }
      return result;
    } catch (err) {
      if (depth === 0) {
        try {
          this.raw.exec('ROLLBACK;');
        } catch {
          // Ignore rollback error if transaction already aborted by SQLite
        }
      } else {
        try {
          this.raw.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`);
          this.raw.exec(`RELEASE SAVEPOINT ${savepointName};`);
        } catch {
          // Ignore savepoint rollback error
        }
      }
      throw err;
    } finally {
      this.transactionDepth--;
    }
  }

  public close(): void {
    this.raw.close();
  }
}

let defaultDbInstance: AppDatabase | null = null;

export function getDb(dbPath?: string): AppDatabase {
  if (!defaultDbInstance) {
    const resolvedPath = dbPath || process.env.DATABASE_PATH || path.resolve(process.cwd(), 'database/devrelay.db');
    defaultDbInstance = new AppDatabase(resolvedPath);
  }
  return defaultDbInstance;
}

export function setDb(db: AppDatabase | null): void {
  defaultDbInstance = db;
}
