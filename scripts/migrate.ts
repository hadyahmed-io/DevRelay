import path from 'node:path';
import dotenv from 'dotenv';
import { AppDatabase } from '../apps/api/src/db/database';
import { runMigrations } from '../apps/api/src/db/migrator';

dotenv.config();

const dbPath = process.env.DATABASE_PATH || path.resolve(process.cwd(), 'database/devrelay.db');

console.log(`[DevRelay] Running database migrations on ${dbPath}...`);
const db = new AppDatabase(dbPath);
try {
  const applied = runMigrations(db);
  if (applied.length === 0) {
    console.log('[DevRelay] Database schema is already up to date.');
  } else {
    console.log(`[DevRelay] Applied ${applied.length} migration(s): ${applied.join(', ')}`);
  }
} finally {
  db.close();
}
