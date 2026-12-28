import { AppDatabase } from '../db/database';
import { mapUserRow, UserDTO, UserRepository, UserRow } from '../repositories/user-repository';
import { mapWorkspaceRow, WorkspaceDTO, WorkspaceRepository } from '../repositories/workspace-repository';
import { AppError } from '../utils/errors';
import {
  generateSessionToken,
  hashPassword,
  hashSha256,
  newId,
  verifyPassword,
} from '../utils/crypto';

const AVATAR_COLORS = ['#B4452F', '#2E6B4F', '#7A5C1E', '#8A3D6B', '#35618E', '#5B5648'];

/** Marks an account that has no password yet; verifyPassword never accepts it. */
const NO_PASSWORD = '!';
const LEGACY_DESKTOP_PASSWORD = 'DevRelayDesktopLocalPassword123!';
const DECOY_HASH = hashPassword(newId());

export function getSessionTtlMs(): number {
  return (Number(process.env.SESSION_TTL_HOURS) || 168) * 3600 * 1000;
}

export interface AuthResult {
  user: UserDTO;
  sessionToken: string;
  workspaces: WorkspaceDTO[];
}

export class AuthService {
  private readonly userRepo: UserRepository;
  private readonly workspaceRepo: WorkspaceRepository;

  constructor(private readonly db: AppDatabase) {
    this.userRepo = new UserRepository(db);
    this.workspaceRepo = new WorkspaceRepository(db);
  }

  public register(
    input: { email: string; name: string; password: string },
    meta?: { ipAddress?: string; userAgent?: string }
  ): AuthResult {
    if (this.userRepo.findByEmail(input.email)) {
      throw new AppError(409, 'CONFLICT', 'An account with this email address already exists.');
    }
    return this.createAccount(
      { email: input.email, name: input.name, passwordHash: hashPassword(input.password) },
      meta
    );
  }

  private createAccount(
    input: { email: string; name: string; passwordHash: string },
    meta?: { ipAddress?: string; userAgent?: string }
  ): AuthResult {
    const nowIso = new Date().toISOString();
    const userId = newId('usr');
    const workspaceId = newId('ws');
    const slugBase =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'workspace';

    return this.db.transaction(() => {
      const user = this.userRepo.createUser({
        id: userId,
        email: input.email.toLowerCase(),
        name: input.name,
        password_hash: input.passwordHash,
        avatar_color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
        notification_preferences: JSON.stringify({
          fileConflicts: true,
          handoffs: true,
          agentOffline: true,
          taskBlocked: true,
          mentions: true,
        }),
        created_at: nowIso,
        updated_at: nowIso,
      });
      this.workspaceRepo.createWorkspace(
        {
          id: workspaceId,
          name: `${input.name}'s Workspace`,
          slug: `${slugBase}-${workspaceId.slice(-6)}`,
          description: '',
          status: 'active',
          heartbeat_timeout_seconds: Number(process.env.DEFAULT_HEARTBEAT_TIMEOUT_SECONDS || 60),
          default_claim_lease_seconds: Number(process.env.DEFAULT_FILE_CLAIM_LEASE_SECONDS || 1800),
          is_demo: 0,
          created_by: userId,
          created_at: nowIso,
          updated_at: nowIso,
        },
        newId('wsm')
      );
      return this.openSession(user, meta);
    });
  }

  public login(
    input: { email: string; password: string },
    meta?: { ipAddress?: string; userAgent?: string }
  ): AuthResult {
    const user = this.userRepo.findByEmail(input.email);
    // Do the same work for unknown addresses, so timing does not reveal which emails exist.
    const matches = verifyPassword(input.password, user?.password_hash ?? DECOY_HASH);
    if (!user || !matches) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid email address or password.');
    }
    return this.openSession(user, meta);
  }

  public validateSession(rawToken: string): { user: UserDTO; workspaces: WorkspaceDTO[] } {
    if (!rawToken) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication session required.');
    }
    const tokenHash = hashSha256(rawToken);
    const nowIso = new Date().toISOString();
    const found = this.userRepo.findActiveSessionByHash(tokenHash, nowIso);
    if (!found) {
      throw new AppError(401, 'UNAUTHORIZED', 'Session is invalid or has expired.');
    }
    const workspaces = this.workspaceRepo.listForUser(found.user.id).map(mapWorkspaceRow);
    return {
      user: mapUserRow(found.user),
      workspaces,
    };
  }

  public logout(rawToken: string): void {
    if (!rawToken) return;
    const tokenHash = hashSha256(rawToken);
    this.userRepo.deleteSessionByHash(tokenHash);
  }

  public updateProfile(
    userId: string,
    updates: {
      name?: string;
      avatarColor?: string;
      notificationPreferences?: Record<string, boolean>;
    }
  ): UserDTO {
    const existing = this.userRepo.findById(userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'User account not found.');
    }

    let mergedPrefsString: string | undefined;
    if (updates.notificationPreferences) {
      let currentPrefs = {};
      try {
        currentPrefs = JSON.parse(existing.notification_preferences);
      } catch {
        currentPrefs = {};
      }
      mergedPrefsString = JSON.stringify({ ...currentPrefs, ...updates.notificationPreferences });
    }

    const updated = this.userRepo.updateUser(userId, {
      name: updates.name,
      avatarColor: updates.avatarColor,
      notificationPreferences: mergedPrefsString,
      updatedAt: new Date().toISOString(),
    });

    return mapUserRow(updated!);
  }

  /** Signs the desktop window in as this computer's first account, creating it on first use. */
  public bootstrapLocalDesktopSession(meta?: { ipAddress?: string; userAgent?: string }): AuthResult {
    const firstUser = this.userRepo.findFirst();
    if (!firstUser) {
      return this.createAccount(
        { email: 'developer@devrelay.local', name: 'Desktop Developer', passwordHash: NO_PASSWORD },
        meta
      );
    }
    // Earlier versions gave this account the same published password on every computer.
    if (verifyPassword(LEGACY_DESKTOP_PASSWORD, firstUser.password_hash)) {
      this.userRepo.updatePassword(firstUser.id, NO_PASSWORD, new Date().toISOString());
    }
    return this.openSession(firstUser, meta);
  }

  public changePassword(
    userId: string,
    currentSessionToken: string,
    input: { currentPassword?: string; newPassword: string }
  ): void {
    const user = this.userRepo.findById(userId);
    if (!user) throw new AppError(404, 'NOT_FOUND', 'User account not found.');
    const hasPassword = user.password_hash !== NO_PASSWORD;
    if (hasPassword && !verifyPassword(input.currentPassword ?? '', user.password_hash)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'The current password is not correct.');
    }
    this.db.transaction(() => {
      this.userRepo.updatePassword(userId, hashPassword(input.newPassword), new Date().toISOString());
      this.userRepo.deleteOtherSessions(userId, hashSha256(currentSessionToken));
    });
  }

  public removeExpiredSessions(): void {
    this.userRepo.deleteExpiredSessions(new Date().toISOString());
  }

  private openSession(user: UserRow, meta?: { ipAddress?: string; userAgent?: string }): AuthResult {
    const { rawToken, tokenHash } = generateSessionToken();
    this.userRepo.createSession({
      id: newId('ses'),
      user_id: user.id,
      token_hash: tokenHash,
      expires_at: new Date(Date.now() + getSessionTtlMs()).toISOString(),
      ip_address: meta?.ipAddress ?? null,
      user_agent: meta?.userAgent ?? null,
      created_at: new Date().toISOString(),
    });
    return {
      user: mapUserRow(user),
      sessionToken: rawToken,
      workspaces: this.workspaceRepo.listForUser(user.id).map(mapWorkspaceRow),
    };
  }
}
