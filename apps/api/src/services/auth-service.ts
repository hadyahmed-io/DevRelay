import { AppDatabase } from '../db/database';
import { mapUserRow, UserDTO, UserRepository } from '../repositories/user-repository';
import { mapWorkspaceRow, WorkspaceDTO, WorkspaceRepository } from '../repositories/workspace-repository';
import { AppError } from '../utils/errors';
import {
  generateSessionToken,
  hashPassword,
  hashSha256,
  newId,
  verifyPassword,
} from '../utils/crypto';

const AVATAR_COLORS = ['#6366f1', '#3b82f6', '#8b5cf6', '#10b981', '#06b6d4', '#f59e0b'];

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
  ): { user: UserDTO; sessionToken: string; workspaces: WorkspaceDTO[] } {
    const existing = this.userRepo.findByEmail(input.email);
    if (existing) {
      throw new AppError(409, 'CONFLICT', 'An account with this email address already exists.');
    }

    const nowIso = new Date().toISOString();
    const userId = newId('usr');
    const passwordHash = hashPassword(input.password);
    const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const { rawToken, tokenHash } = generateSessionToken();
    const ttlHours = Number(process.env.SESSION_TTL_HOURS || 168);
    const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();

    const defaultWorkspaceId = newId('ws');
    const slugBase = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'workspace';
    const slug = `${slugBase}-${defaultWorkspaceId.slice(-6)}`;

    const userRow = this.db.transaction(() => {
      const createdUser = this.userRepo.createUser({
        id: userId,
        email: input.email.toLowerCase(),
        name: input.name,
        password_hash: passwordHash,
        avatar_color: avatarColor,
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
          id: defaultWorkspaceId,
          name: `${input.name}'s Workspace`,
          slug,
          description: 'Primary engineering coordination workspace',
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

      this.userRepo.createSession({
        id: newId('ses'),
        user_id: userId,
        token_hash: tokenHash,
        expires_at: expiresAt,
        ip_address: meta?.ipAddress ?? null,
        user_agent: meta?.userAgent ?? null,
        created_at: nowIso,
      });

      return createdUser;
    });

    const workspaces = this.workspaceRepo.listForUser(userId).map(mapWorkspaceRow);
    return {
      user: mapUserRow(userRow),
      sessionToken: rawToken,
      workspaces,
    };
  }

  public login(
    input: { email: string; password: string },
    meta?: { ipAddress?: string; userAgent?: string }
  ): { user: UserDTO; sessionToken: string; workspaces: WorkspaceDTO[] } {
    const userRow = this.userRepo.findByEmail(input.email);
    if (!userRow || !verifyPassword(input.password, userRow.password_hash)) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid email address or password.');
    }

    const nowIso = new Date().toISOString();
    const { rawToken, tokenHash } = generateSessionToken();
    const ttlHours = Number(process.env.SESSION_TTL_HOURS || 168);
    const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();

    this.userRepo.createSession({
      id: newId('ses'),
      user_id: userRow.id,
      token_hash: tokenHash,
      expires_at: expiresAt,
      ip_address: meta?.ipAddress ?? null,
      user_agent: meta?.userAgent ?? null,
      created_at: nowIso,
    });

    const workspaces = this.workspaceRepo.listForUser(userRow.id).map(mapWorkspaceRow);
    return {
      user: mapUserRow(userRow),
      sessionToken: rawToken,
      workspaces,
    };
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

  public bootstrapLocalDesktopSession(meta?: {
    ipAddress?: string;
    userAgent?: string;
  }): { user: UserDTO; sessionToken: string; workspaces: WorkspaceDTO[] } {
    const existingUser = this.db.get<{ id: string; email: string }>(
      `SELECT id, email FROM users ORDER BY created_at ASC LIMIT 1`
    );

    let sessionResult: { user: UserDTO; sessionToken: string; workspaces: WorkspaceDTO[] };

    if (existingUser) {
      const userRow = this.userRepo.findById(existingUser.id)!;
      const nowIso = new Date().toISOString();
      const { rawToken, tokenHash } = generateSessionToken();
      const ttlHours = Number(process.env.SESSION_TTL_HOURS || 168);
      const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();

      this.userRepo.createSession({
        id: newId('ses'),
        user_id: userRow.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
        ip_address: meta?.ipAddress ?? null,
        user_agent: meta?.userAgent ?? null,
        created_at: nowIso,
      });

      const workspaces = this.workspaceRepo.listForUser(userRow.id).map(mapWorkspaceRow);
      sessionResult = {
        user: mapUserRow(userRow),
        sessionToken: rawToken,
        workspaces,
      };
    } else {
      sessionResult = this.register(
        {
          email: 'developer@devrelay.local',
          name: 'Desktop Developer',
          password: 'DevRelayDesktopLocalPassword123!',
        },
        meta
      );
    }

    // Ensure the primary workspace has at least one real project & provider-linked agents for instant desktop use
    const primaryWs = sessionResult.workspaces[0];
    if (primaryWs) {
      this.ensureDefaultDesktopWorkspaceResources(primaryWs.id, sessionResult.user.id);
    }

    return sessionResult;
  }

  private ensureDefaultDesktopWorkspaceResources(workspaceId: string, userId: string): void {
    const projectCountRow = this.db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM projects WHERE workspace_id = ?`,
      workspaceId
    );
    if (projectCountRow && projectCountRow.count > 0) {
      // Backfill workspace_path on existing projects if missing
      this.db.run(
        `UPDATE projects SET workspace_path = ? WHERE workspace_id = ? AND (workspace_path IS NULL OR workspace_path = '')`,
        process.cwd(),
        workspaceId
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const projId = newId('prj');
    const agyAgentId = newId('agt');
    const codexAgentId = newId('agt');
    const task1Id = newId('tsk');
    const task2Id = newId('tsk');

    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO projects (
          id, workspace_id, name, description, workspace_path, repository_url,
          default_branch, tech_tags, status, is_demo, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?, ?)`,
        projId,
        workspaceId,
        'DevRelay Core Workspace',
        'Local engineering workspace connected to real CLI coding agents (Google Antigravity & OpenAI Codex).',
        process.cwd(),
        null,
        'main',
        JSON.stringify(['TypeScript', 'React 19', 'Tauri 2', 'SQLite', 'MCP']),
        userId,
        nowIso,
        nowIso
      );

      this.db.run(
        `INSERT INTO agents (
          id, workspace_id, project_id, display_name, agent_type, provider_id,
          role_description, capabilities, status, current_task_id, last_heartbeat_at,
          connection_info, is_demo, registered_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Idle', NULL, NULL, ?, 0, ?, ?)`,
        agyAgentId,
        workspaceId,
        projId,
        'Antigravity Architect',
        'google-antigravity-cli',
        'google-antigravity-cli',
        'Full-stack architecture, TypeScript/React implementation, and automated testing via Google Antigravity CLI.',
        JSON.stringify(['typescript', 'react', 'architecture', 'testing', 'mcp']),
        JSON.stringify({ providerId: 'google-antigravity-cli', mode: 'local-runner' }),
        nowIso,
        nowIso
      );

      this.db.run(
        `INSERT INTO agents (
          id, workspace_id, project_id, display_name, agent_type, provider_id,
          role_description, capabilities, status, current_task_id, last_heartbeat_at,
          connection_info, is_demo, registered_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Idle', NULL, NULL, ?, 0, ?, ?)`,
        codexAgentId,
        workspaceId,
        projId,
        'Codex Backend Engineer',
        'openai-codex-cli',
        'openai-codex-cli',
        'Backend API development, database schema review, and code security verification via OpenAI Codex CLI.',
        JSON.stringify(['backend-api', 'sqlite', 'security-review', 'codex-exec']),
        JSON.stringify({ providerId: 'openai-codex-cli', mode: 'local-runner' }),
        nowIso,
        nowIso
      );

      this.db.run(
        `INSERT INTO tasks (
          id, workspace_id, project_id, title, description, priority, status,
          assigned_agent_id, allow_shared_assignment, acceptance_criteria,
          relevant_files, instructions, labels, due_date, archived, is_demo,
          created_by_user_id, created_by_agent_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'High', 'Ready', ?, 0, ?, ?, ?, ?, NULL, 0, 0, ?, NULL, ?, ?)`,
        task1Id,
        workspaceId,
        projId,
        'Generate workspace architecture audit report in docs/WORKSPACE_AUDIT.md',
        'Inspect the project structure and generate a concise markdown audit report summarizing the provider layer, runner lifecycle, and MCP tools.',
        agyAgentId,
        JSON.stringify([
          'Create or update docs/WORKSPACE_AUDIT.md with real findings from the workspace',
          'Summarize the provider adapters and MCP tools available in DevRelay',
        ]),
        JSON.stringify(['docs/WORKSPACE_AUDIT.md']),
        'Inspect package.json and apps/api/src, then write a concise, accurate summary to docs/WORKSPACE_AUDIT.md.',
        JSON.stringify(['documentation', 'architecture', 'antigravity']),
        userId,
        nowIso,
        nowIso
      );

      this.db.run(
        `INSERT INTO tasks (
          id, workspace_id, project_id, title, description, priority, status,
          assigned_agent_id, allow_shared_assignment, acceptance_criteria,
          relevant_files, instructions, labels, due_date, archived, is_demo,
          created_by_user_id, created_by_agent_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'Medium', 'Ready', ?, 0, ?, ?, ?, ?, NULL, 0, 0, ?, NULL, ?, ?)`,
        task2Id,
        workspaceId,
        projId,
        'Verify SQLite foreign-key constraints and migration idempotency',
        'Review database migrations 001 through 003 and verify that foreign key cascades and indexes are properly defined.',
        codexAgentId,
        JSON.stringify([
          'Inspect database/migrations/*.sql',
          'Confirm all tables enforce foreign key constraints',
        ]),
        JSON.stringify(['database/migrations/001_initial_schema.sql', 'database/migrations/003_desktop_runner_and_executions.sql']),
        'Review the SQL migration files and report any missing indexes or foreign-key constraints.',
        JSON.stringify(['database', 'verification', 'codex']),
        userId,
        nowIso,
        nowIso
      );
    });
  }
}
