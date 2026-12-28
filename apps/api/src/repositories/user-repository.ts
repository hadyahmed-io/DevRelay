import { AppDatabase } from '../db/database';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  avatar_color: string;
  notification_preferences: string;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface UserDTO {
  id: string;
  email: string;
  name: string;
  avatarColor: string;
  notificationPreferences: Record<string, boolean>;
  createdAt: string;
  updatedAt: string;
}

export function mapUserRow(row: UserRow): UserDTO {
  let prefs = {
    fileConflicts: true,
    handoffs: true,
    agentOffline: true,
    taskBlocked: true,
    mentions: true,
  };
  try {
    prefs = { ...prefs, ...JSON.parse(row.notification_preferences) };
  } catch {
    // fallback to defaults
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarColor: row.avatar_color,
    notificationPreferences: prefs,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class UserRepository {
  constructor(private readonly db: AppDatabase) {}

  public findById(id: string): UserRow | undefined {
    return this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
  }

  public findByEmail(email: string): UserRow | undefined {
    return this.db.get<UserRow>('SELECT * FROM users WHERE LOWER(email) = LOWER(?)', email);
  }

  public createUser(user: UserRow): UserRow {
    this.db.run(
      `INSERT INTO users (id, email, name, password_hash, avatar_color, notification_preferences, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      user.id,
      user.email.toLowerCase(),
      user.name,
      user.password_hash,
      user.avatar_color,
      user.notification_preferences,
      user.created_at,
      user.updated_at
    );
    return user;
  }

  public updateUser(
    id: string,
    updates: { name?: string; avatarColor?: string; notificationPreferences?: string; updatedAt: string }
  ): UserRow | undefined {
    const existing = this.findById(id);
    if (!existing) return undefined;

    const nextName = updates.name ?? existing.name;
    const nextColor = updates.avatarColor ?? existing.avatar_color;
    const nextPrefs = updates.notificationPreferences ?? existing.notification_preferences;

    this.db.run(
      `UPDATE users SET name = ?, avatar_color = ?, notification_preferences = ?, updated_at = ? WHERE id = ?`,
      nextName,
      nextColor,
      nextPrefs,
      updates.updatedAt,
      id
    );
    return this.findById(id);
  }

  public createSession(session: SessionRow): SessionRow {
    this.db.run(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      session.id,
      session.user_id,
      session.token_hash,
      session.expires_at,
      session.ip_address,
      session.user_agent,
      session.created_at
    );
    return session;
  }

  public findActiveSessionByHash(tokenHash: string, nowIso: string): { session: SessionRow; user: UserRow } | undefined {
    const session = this.db.get<SessionRow>(
      'SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?',
      tokenHash,
      nowIso
    );
    if (!session) return undefined;
    const user = this.findById(session.user_id);
    if (!user) return undefined;
    return { session, user };
  }

  public findFirst(): UserRow | undefined {
    return this.db.get<UserRow>('SELECT * FROM users ORDER BY created_at ASC LIMIT 1');
  }

  public updatePassword(id: string, passwordHash: string, nowIso: string): void {
    this.db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', passwordHash, nowIso, id);
  }

  public deleteOtherSessions(userId: string, keepTokenHash: string): void {
    this.db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', userId, keepTokenHash);
  }

  public deleteSessionByHash(tokenHash: string): void {
    this.db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
  }

  public deleteExpiredSessions(nowIso: string): void {
    this.db.run('DELETE FROM sessions WHERE expires_at <= ?', nowIso);
  }
}
