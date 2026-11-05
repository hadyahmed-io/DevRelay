import fs from 'node:fs';
import path from 'node:path';
import { AppDatabase } from './database';

export interface MigrationRecord {
  id: number;
  name: string;
  applied_at: string;
}

export function resolveMigrationsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'database/migrations'),
    path.resolve(process.cwd(), '../../database/migrations'),
    path.resolve(__dirname, '../../../../database/migrations'),
    path.resolve(__dirname, '../../../database/migrations'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(`Could not locate database/migrations directory from ${process.cwd()}`);
}

export function runMigrations(db: AppDatabase, customMigrationsDir?: string): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL
    );
  `);

  const migrationsDir = customMigrationsDir || resolveMigrationsDir();
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const appliedRows = db.all<MigrationRecord>('SELECT id, name, applied_at FROM schema_migrations ORDER BY id ASC');
  const appliedSet = new Set(appliedRows.map((r) => r.name));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }

    const sqlPath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(sqlPath, 'utf-8');
    const now = new Date().toISOString();

    db.transaction(() => {
      db.exec(sql);
      db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', file, now);
    });

    newlyApplied.push(file);
  }

  return newlyApplied;
}
