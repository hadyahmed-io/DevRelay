import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppDatabase } from '../db/database';
import { ExecutionPermissions, ProviderId } from '../validation/schemas';
import { newId } from '../utils/crypto';
import { validateWorkspaceDirectory } from '../utils/paths';

export interface ProviderCapabilitiesDTO {
  headlessExecution: boolean;
  structuredJsonOutput: boolean;
  mcpSupport: boolean;
  sandboxControl: boolean;
  cancellation: boolean;
  availableModels: string[];
  mcpConfigured: boolean;
  configWarning: string | null;
}

export interface ProviderStatusDTO {
  id: ProviderId;
  name: string;
  displayName?: string;
  providerType?: string;
  executable: string;
  binaryName?: string;
  installed: boolean;
  executablePath: string | null;
  binaryPath?: string | null;
  version: string | null;
  authenticated: boolean;
  authStatus?: 'authenticated' | 'unauthenticated' | 'error' | 'unknown';
  authStatusMessage: string;
  authDetails?: string;
  supportsHeadless: boolean;
  supportsStructuredOutput: boolean;
  supportsMcp: boolean;
  sandboxModes: string[];
  availableModels: string[];
  mcpServers: Array<{ name: string; type: string; status: string; target: string }>;
  capabilities?: ProviderCapabilitiesDTO;
  verificationCommand?: string | null;
  verificationOutput?: string | null;
  errorMessage?: string | null;
  remediationSteps?: string[];
  diagnostics: Record<string, unknown>;
  lastVerifiedAt: string | null;
  lastCheckedAt?: string | null;
  updatedAt: string;
}

function enrichProviderDto(base: ProviderStatusDTO): ProviderStatusDTO {
  const isAgy = base.id === 'google-antigravity-cli';
  const mcpConfigured = base.mcpServers.some(
    (s) => s.name.toLowerCase() === 'devrelay'
  );
  const configWarning =
    typeof base.diagnostics.configTomlNote === 'string' &&
    base.diagnostics.configTomlNote !== 'OK'
      ? base.diagnostics.configTomlNote
      : null;

  const remediationSteps: string[] = [];
  if (!base.installed) {
    if (isAgy) {
      remediationSteps.push(
        'Ensure Google Antigravity IDE / CLI is installed and %LOCALAPPDATA%\\agy\\bin is in your Windows PATH.'
      );
    } else {
      remediationSteps.push(
        'Install OpenAI Codex CLI via npm (`npm install -g @openai/codex`) or the Microsoft Store OpenAI Codex package.'
      );
    }
  } else if (!base.authenticated) {
    if (isAgy) {
      remediationSteps.push(
        'Open a Windows terminal and run: agy',
        'Complete the interactive Google account sign-in flow.',
        'Verify model access by running: agy models',
        'Click "Test Connection" in DevRelay to re-verify.'
      );
    } else {
      remediationSteps.push(
        'Option A (Interactive Sign-In): Open PowerShell and run: codex login',
        'Option B (API Key): Set OPENAI_API_KEY in your Windows environment: setx OPENAI_API_KEY "sk-..."',
        ...(base.diagnostics.configTomlCorrupted
          ? [
              'Note: ~/.codex/config.toml contains null bytes; DevRelay automatically passes --ignore-user-config during headless execution.',
            ]
          : []),
        'Click "Test Connection" in DevRelay after signing in.'
      );
    }
  }

  const verificationCommand = isAgy
    ? 'agy --version && agy models && agy mcp list'
    : 'codex --version && codex exec --help && codex doctor --json';

  const verificationOutput = [
    `Executable: ${base.executablePath || 'Not found'}`,
    `Version: ${base.version || 'N/A'}`,
    `Authenticated: ${base.authenticated ? 'Yes' : 'No'}`,
    `Status: ${base.authStatusMessage}`,
    ...(base.availableModels.length > 0
      ? [`Models (${base.availableModels.length}): ${base.availableModels.join(', ')}`]
      : []),
    ...(configWarning ? [`Config Diagnostic: ${configWarning}`] : []),
  ].join('\n');

  const errorMessage = !base.installed
    ? `${base.name} executable (${base.executable}) was not found on this Windows machine.`
    : !base.authenticated
      ? base.authStatusMessage
      : null;

  return {
    ...base,
    displayName: base.name,
    providerType: 'cli',
    binaryName: base.executable,
    binaryPath: base.executablePath,
    authStatus: base.installed
      ? base.authenticated
        ? 'authenticated'
        : 'unauthenticated'
      : 'unauthenticated',
    authDetails: base.authStatusMessage,
    capabilities: {
      headlessExecution: base.supportsHeadless,
      structuredJsonOutput: base.supportsStructuredOutput,
      mcpSupport: base.supportsMcp,
      sandboxControl: base.sandboxModes.length > 0,
      cancellation: true,
      availableModels: base.availableModels,
      mcpConfigured,
      configWarning,
    },
    verificationCommand,
    verificationOutput,
    errorMessage,
    remediationSteps,
    lastCheckedAt: base.lastVerifiedAt,
  };
}

export interface ParsedExecutionLine {
  eventType: string;
  displayLine: string;
  structured: Record<string, unknown> | null;
  isError?: boolean;
  finalResultSummary?: string;
}

export interface BuiltExecutionCommand {
  executablePath: string;
  args: string[];
  workingDirectory: string;
  envOverrides?: Record<string, string>;
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/dvr_live_[a-zA-Z0-9_-]+/g, 'dvr_live_[REDACTED]'],
  [/dvr_sess_[a-zA-Z0-9_-]+/g, 'dvr_sess_[REDACTED]'],
  [/dvrs_[a-zA-Z0-9_-]{12,}/g, 'dvrs_[REDACTED]'],
  [/sk-[a-zA-Z0-9_-]{16,}/g, 'sk-[REDACTED]'],
  [/ghp_[a-zA-Z0-9]{20,}/g, 'ghp_[REDACTED]'],
  [/github_pat_[a-zA-Z0-9_]{20,}/g, 'github_pat_[REDACTED]'],
  [/AIza[0-9A-Za-z-_]{25,}/g, 'AIza[REDACTED]'],
  [/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
];

export function redactSensitiveText(input: string): string {
  let out = input;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function runProcessCapture(
  executable: string,
  args: string[],
  options?: {
    cwd?: string;
    timeoutMs?: number;
    env?: NodeJS.ProcessEnv;
  }
): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; error?: string }> {
  return new Promise((resolve) => {
    const timeoutMs = options?.timeoutMs ?? 12000;
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    let child;
    try {
      child = spawn(executable, args, {
        cwd: options?.cwd || process.cwd(),
        env: options?.env || process.env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolve({
        exitCode: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (process.platform === 'win32' && child.pid) {
          spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
            shell: false,
            windowsHide: true,
            stdio: 'ignore',
          });
        } else {
          child.kill('SIGKILL');
        }
      } catch {
        // ignore kill error
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: null,
        stdout: redactSensitiveText(stdout),
        stderr: redactSensitiveText(stderr),
        timedOut,
        error: err.message,
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: code,
        stdout: redactSensitiveText(stdout),
        stderr: redactSensitiveText(stderr),
        timedOut,
      });
    });
  });
}

async function resolveAntigravityBinary(): Promise<string | null> {
  if (process.env.AGY_CLI_PATH && fs.existsSync(process.env.AGY_CLI_PATH)) {
    return path.resolve(process.env.AGY_CLI_PATH);
  }

  if (process.platform === 'win32') {
    const whereRes = await runProcessCapture('where.exe', ['agy.exe'], { timeoutMs: 4000 });
    if (whereRes.exitCode === 0 && whereRes.stdout.trim()) {
      const firstMatch = whereRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0 && fs.existsSync(l));
      if (firstMatch) return path.resolve(firstMatch);
    }

    const candidates = [
      path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'agy', 'bin', 'agy.exe'),
      path.join(os.homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return path.resolve(candidate);
      }
    }
  } else {
    const whichRes = await runProcessCapture('which', ['agy'], { timeoutMs: 4000 });
    if (whichRes.exitCode === 0 && whichRes.stdout.trim()) {
      const firstMatch = whichRes.stdout.trim().split(/\r?\n/)[0];
      if (firstMatch && fs.existsSync(firstMatch)) return path.resolve(firstMatch);
    }
  }

  return null;
}

async function resolveCodexBinary(): Promise<string | null> {
  if (process.env.CODEX_CLI_PATH && fs.existsSync(process.env.CODEX_CLI_PATH)) {
    return path.resolve(process.env.CODEX_CLI_PATH);
  }

  if (process.platform === 'win32') {
    const whereRes = await runProcessCapture('where.exe', ['codex.exe', 'codex.cmd'], { timeoutMs: 4000 });
    if (whereRes.exitCode === 0 && whereRes.stdout.trim()) {
      const lines = whereRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.endsWith('\\app\\Codex.exe') && fs.existsSync(l));
      if (lines[0]) return path.resolve(lines[0]);
    }

    // Check npm global bin first
    const npmCodex = path.join(process.env.APPDATA || '', 'npm', 'codex.cmd');
    if (fs.existsSync(npmCodex)) {
      return path.resolve(npmCodex);
    }

    // Check Windows Store AppxPackage OpenAI.Codex bundled CLI binary
    const psRes = await runProcessCapture(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(Get-AppxPackage *Codex* | Select-Object -First 1).InstallLocation',
      ],
      { timeoutMs: 5000 }
    );
    if (psRes.exitCode === 0 && psRes.stdout.trim()) {
      const installLoc = psRes.stdout.trim().split(/\r?\n/)[0].trim();
      const cliCandidate = path.join(installLoc, 'app', 'resources', 'codex.exe');
      if (fs.existsSync(cliCandidate)) {
        return path.resolve(cliCandidate);
      }
    }
  } else {
    const whichRes = await runProcessCapture('which', ['codex'], { timeoutMs: 4000 });
    if (whichRes.exitCode === 0 && whichRes.stdout.trim()) {
      const firstMatch = whichRes.stdout.trim().split(/\r?\n/)[0];
      if (firstMatch && fs.existsSync(firstMatch)) return path.resolve(firstMatch);
    }
  }

  return null;
}

function hasCorruptedCodexConfigToml(): { corrupted: boolean; details?: string } {
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const configPath = path.join(codexHome, 'config.toml');
  if (!fs.existsSync(configPath)) {
    return { corrupted: false };
  }
  try {
    const buf = fs.readFileSync(configPath);
    if (buf.includes(0)) {
      return {
        corrupted: true,
        details: `~/.codex/config.toml contains null bytes (${buf.length} bytes). DevRelay automatically passes --ignore-user-config during codex exec so the corrupted config file does not block execution.`,
      };
    }
    return { corrupted: false };
  } catch {
    return { corrupted: false };
  }
}

export class ProviderRegistryService {
  constructor(private readonly db: AppDatabase) {}

  public async detectAndVerifyProvider(providerId: ProviderId): Promise<ProviderStatusDTO> {
    if (providerId === 'google-antigravity-cli') {
      return this.verifyAntigravity();
    }
    return this.verifyCodex();
  }

  public async detectAndVerifyAll(): Promise<ProviderStatusDTO[]> {
    const [agy, codex] = await Promise.all([
      this.verifyAntigravity(),
      this.verifyCodex(),
    ]);
    return [agy, codex];
  }

  public getVerificationHistory(providerId?: ProviderId, limit = 20) {
    const rows = providerId
      ? this.db.all<{
          id: string;
          provider_id: ProviderId;
          installed: number;
          authenticated: number;
          version: string | null;
          executable_path: string | null;
          summary: string;
          diagnostics_json: string;
          verified_at: string;
        }>(
          `SELECT * FROM provider_verification_history WHERE provider_id = ? ORDER BY verified_at DESC LIMIT ?`,
          providerId,
          limit
        )
      : this.db.all<{
          id: string;
          provider_id: ProviderId;
          installed: number;
          authenticated: number;
          version: string | null;
          executable_path: string | null;
          summary: string;
          diagnostics_json: string;
          verified_at: string;
        }>(
          `SELECT * FROM provider_verification_history ORDER BY verified_at DESC LIMIT ?`,
          limit
        );

    return rows.map((r) => ({
      id: r.id,
      providerId: r.provider_id,
      installed: Boolean(r.installed),
      authenticated: Boolean(r.authenticated),
      version: r.version,
      executablePath: r.executable_path,
      summary: r.summary,
      diagnostics: JSON.parse(r.diagnostics_json || '{}'),
      verifiedAt: r.verified_at,
    }));
  }

  public getCachedProviders(): ProviderStatusDTO[] {
    const rows = this.db.all<{
      id: ProviderId;
      name: string;
      executable: string;
      installed: number;
      executable_path: string | null;
      version: string | null;
      authenticated: number;
      auth_status_message: string;
      supports_headless: number;
      supports_structured_output: number;
      supports_mcp: number;
      sandbox_modes_json: string;
      diagnostics_json: string;
      last_verified_at: string | null;
      updated_at: string;
    }>(`SELECT * FROM providers ORDER BY id ASC`);

    return rows.map((r) => {
      let sandboxModes: string[] = [];
      let diagnostics: Record<string, unknown> = {};
      try {
        sandboxModes = JSON.parse(r.sandbox_modes_json);
      } catch {
        sandboxModes = [];
      }
      try {
        diagnostics = JSON.parse(r.diagnostics_json);
      } catch {
        diagnostics = {};
      }
      return enrichProviderDto({
        id: r.id,
        name: r.name,
        executable: r.executable,
        installed: Boolean(r.installed),
        executablePath: r.executable_path,
        version: r.version,
        authenticated: Boolean(r.authenticated),
        authStatusMessage: r.auth_status_message,
        supportsHeadless: Boolean(r.supports_headless),
        supportsStructuredOutput: Boolean(r.supports_structured_output),
        supportsMcp: Boolean(r.supports_mcp),
        sandboxModes,
        availableModels: Array.isArray(diagnostics.availableModels)
          ? (diagnostics.availableModels as string[])
          : [],
        mcpServers: Array.isArray(diagnostics.mcpServers)
          ? (diagnostics.mcpServers as Array<{ name: string; type: string; status: string; target: string }>)
          : [],
        diagnostics,
        lastVerifiedAt: r.last_verified_at,
        updatedAt: r.updated_at,
      });
    });
  }

  private persistProviderStatus(dto: ProviderStatusDTO): void {
    this.db.run(
      `INSERT INTO providers (
        id, name, executable, installed, executable_path, version,
        authenticated, auth_status_message, supports_headless,
        supports_structured_output, supports_mcp, sandbox_modes_json,
        diagnostics_json, last_verified_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        executable = excluded.executable,
        installed = excluded.installed,
        executable_path = excluded.executable_path,
        version = excluded.version,
        authenticated = excluded.authenticated,
        auth_status_message = excluded.auth_status_message,
        supports_headless = excluded.supports_headless,
        supports_structured_output = excluded.supports_structured_output,
        supports_mcp = excluded.supports_mcp,
        sandbox_modes_json = excluded.sandbox_modes_json,
        diagnostics_json = excluded.diagnostics_json,
        last_verified_at = excluded.last_verified_at,
        updated_at = excluded.updated_at`,
      dto.id,
      dto.name,
      dto.executable,
      dto.installed ? 1 : 0,
      dto.executablePath,
      dto.version,
      dto.authenticated ? 1 : 0,
      dto.authStatusMessage,
      dto.supportsHeadless ? 1 : 0,
      dto.supportsStructuredOutput ? 1 : 0,
      dto.supportsMcp ? 1 : 0,
      JSON.stringify(dto.sandboxModes),
      JSON.stringify({
        ...dto.diagnostics,
        availableModels: dto.availableModels,
        mcpServers: dto.mcpServers,
      }),
      dto.lastVerifiedAt,
      dto.updatedAt
    );

    this.db.run(
      `INSERT INTO provider_verification_history (
        id, provider_id, installed, authenticated, version, executable_path,
        summary, diagnostics_json, verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId('pvh'),
      dto.id,
      dto.installed ? 1 : 0,
      dto.authenticated ? 1 : 0,
      dto.version,
      dto.executablePath,
      dto.authStatusMessage,
      JSON.stringify(dto.diagnostics),
      dto.updatedAt
    );
  }

  private async verifyAntigravity(): Promise<ProviderStatusDTO> {
    const nowIso = new Date().toISOString();
    const exePath = await resolveAntigravityBinary();

    if (!exePath) {
      const dto: ProviderStatusDTO = {
        id: 'google-antigravity-cli',
        name: 'Google Antigravity CLI',
        executable: 'agy',
        installed: false,
        executablePath: null,
        version: null,
        authenticated: false,
        authStatusMessage: 'Antigravity CLI (agy) was not found in PATH or %LOCALAPPDATA%\\agy\\bin.',
        supportsHeadless: false,
        supportsStructuredOutput: false,
        supportsMcp: false,
        sandboxModes: [],
        availableModels: [],
        mcpServers: [],
        diagnostics: { checkedAt: nowIso },
        lastVerifiedAt: nowIso,
        updatedAt: nowIso,
      };
      const enriched = enrichProviderDto(dto);
      this.persistProviderStatus(enriched);
      return enriched;
    }

    const [versionRes, helpRes, modelsRes, mcpRes] = await Promise.all([
      runProcessCapture(exePath, ['--version'], { timeoutMs: 6000 }),
      runProcessCapture(exePath, ['--help'], { timeoutMs: 6000 }),
      runProcessCapture(exePath, ['models'], { timeoutMs: 12000 }),
      runProcessCapture(exePath, ['mcp', 'list'], { timeoutMs: 6000 }),
    ]);

    const version = versionRes.exitCode === 0 ? versionRes.stdout.trim().split(/\r?\n/)[0] : null;
    const helpText = `${helpRes.stdout}\n${helpRes.stderr}`;
    const supportsHeadless = helpText.includes('--print') || helpText.includes('-p');
    const supportsStructuredOutput = helpText.includes('stream-json');
    const supportsMcp = helpText.includes('mcp');

    const availableModels: string[] = [];
    if (modelsRes.exitCode === 0 && modelsRes.stdout.trim()) {
      for (const line of modelsRes.stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('Fetching')) continue;
        const modelId = trimmed.split(/\s+/)[0];
        if (modelId) availableModels.push(modelId);
      }
    }

    const mcpServers: Array<{ name: string; type: string; status: string; target: string }> = [];
    if (mcpRes.exitCode === 0 && mcpRes.stdout.trim()) {
      const lines = mcpRes.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines.slice(1)) {
        const parts = line.split(/\s{2,}/);
        if (parts.length >= 4) {
          mcpServers.push({
            name: parts[0],
            type: parts[1],
            status: parts[2],
            target: parts.slice(3).join(' '),
          });
        }
      }
    }

    const authenticated = modelsRes.exitCode === 0 && availableModels.length > 0;
    const authStatusMessage = authenticated
      ? `Authenticated (${availableModels.length} models available via agy models)`
      : modelsRes.stderr.trim() || modelsRes.stdout.trim() || 'Not authenticated. Run `agy` in a terminal to sign in.';

    const dto: ProviderStatusDTO = {
      id: 'google-antigravity-cli',
      name: 'Google Antigravity CLI',
      executable: 'agy',
      installed: Boolean(version),
      executablePath: exePath,
      version,
      authenticated,
      authStatusMessage,
      supportsHeadless,
      supportsStructuredOutput,
      supportsMcp,
      sandboxModes: ['accept-edits', 'auto', 'plan', 'sandbox'],
      availableModels,
      mcpServers,
      diagnostics: {
        checkedAt: nowIso,
        versionExitCode: versionRes.exitCode,
        modelsExitCode: modelsRes.exitCode,
        headlessFlag: '-p "<prompt>" --output-format stream-json --mode accept-edits',
        mcpSubcommand: 'agy mcp add|remove|list|enable|disable',
        settingsFileExists: fs.existsSync(
          path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json')
        ),
      },
      lastVerifiedAt: nowIso,
      updatedAt: nowIso,
    };

    const enriched = enrichProviderDto(dto);
    this.persistProviderStatus(enriched);
    return enriched;
  }

  private async verifyCodex(): Promise<ProviderStatusDTO> {
    const nowIso = new Date().toISOString();
    const exePath = await resolveCodexBinary();

    if (!exePath) {
      const dto: ProviderStatusDTO = {
        id: 'openai-codex-cli',
        name: 'OpenAI Codex CLI',
        executable: 'codex',
        installed: false,
        executablePath: null,
        version: null,
        authenticated: false,
        authStatusMessage: 'OpenAI Codex CLI (codex) was not found in PATH or WindowsApps.',
        supportsHeadless: false,
        supportsStructuredOutput: false,
        supportsMcp: false,
        sandboxModes: [],
        availableModels: [],
        mcpServers: [],
        diagnostics: { checkedAt: nowIso },
        lastVerifiedAt: nowIso,
        updatedAt: nowIso,
      };
      const enriched = enrichProviderDto(dto);
      this.persistProviderStatus(enriched);
      return enriched;
    }

    const [versionRes, execHelpRes, doctorRes] = await Promise.all([
      runProcessCapture(exePath, ['--version'], { timeoutMs: 6000 }),
      runProcessCapture(exePath, ['exec', '--help'], { timeoutMs: 6000 }),
      runProcessCapture(exePath, ['doctor', '--json'], { timeoutMs: 12000 }),
    ]);

    const rawVersion = versionRes.exitCode === 0 ? versionRes.stdout.trim().split(/\r?\n/)[0] : null;
    const version = rawVersion ? rawVersion.replace(/^codex-cli\s+/i, '') : null;
    const execHelp = `${execHelpRes.stdout}\n${execHelpRes.stderr}`;
    const supportsHeadless = execHelp.includes('--cd') && execHelp.includes('--sandbox');
    const supportsStructuredOutput = execHelp.includes('--json');

    const configCorrosion = hasCorruptedCodexConfigToml();
    const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    const authJsonExists = fs.existsSync(path.join(codexHome, 'auth.json'));
    const hasOpenAiEnvKey = Boolean(
      process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 10
    );

    let doctorParsed: Record<string, unknown> | null = null;
    try {
      const jsonStart = doctorRes.stdout.indexOf('{');
      if (jsonStart >= 0) {
        doctorParsed = JSON.parse(doctorRes.stdout.slice(jsonStart));
      }
    } catch {
      doctorParsed = null;
    }

    let loginStatusRes = { exitCode: null as number | null, stdout: '', stderr: '' };
    if (!configCorrosion.corrupted) {
      loginStatusRes = await runProcessCapture(exePath, ['login', 'status'], { timeoutMs: 5000 });
    }

    const loggedInViaStatus =
      loginStatusRes.exitCode === 0 &&
      !loginStatusRes.stdout.toLowerCase().includes('not logged in') &&
      !loginStatusRes.stderr.toLowerCase().includes('not logged in');

    const authenticated = Boolean(authJsonExists || hasOpenAiEnvKey || loggedInViaStatus);

    let authStatusMessage = '';
    if (authenticated) {
      authStatusMessage = hasOpenAiEnvKey
        ? 'Authenticated via OPENAI_API_KEY environment variable.'
        : 'Authenticated via Codex login session.';
    } else if (configCorrosion.corrupted) {
      authStatusMessage = `Not authenticated (auth.json missing and OPENAI_API_KEY not set). Note: ~/.codex/config.toml contains corrupted null bytes; DevRelay automatically passes --ignore-user-config during execution.`;
    } else {
      authStatusMessage =
        loginStatusRes.stdout.trim() ||
        loginStatusRes.stderr.trim() ||
        'Not authenticated. Run `codex login` or set OPENAI_API_KEY.';
    }

    const dto: ProviderStatusDTO = {
      id: 'openai-codex-cli',
      name: 'OpenAI Codex CLI',
      executable: 'codex',
      installed: Boolean(version),
      executablePath: exePath,
      version,
      authenticated,
      authStatusMessage,
      supportsHeadless,
      supportsStructuredOutput,
      supportsMcp: true,
      sandboxModes: ['workspace-write', 'read-only'],
      availableModels: authenticated ? ['o3', 'o4-mini', 'gpt-5-codex', 'codex-mini-latest'] : [],
      mcpServers: [],
      diagnostics: {
        checkedAt: nowIso,
        versionExitCode: versionRes.exitCode,
        authJsonExists,
        hasOpenAiEnvKey,
        configTomlCorrupted: configCorrosion.corrupted,
        configTomlNote: configCorrosion.details ?? 'OK',
        headlessFlag:
          'codex exec --json --skip-git-repo-check --cd "<workspace>" --sandbox workspace-write "<prompt>"',
        mcpSubcommand: 'codex mcp add <name> --url <url>',
        doctorOverallStatus: doctorParsed?.overallStatus ?? 'unknown',
      },
      lastVerifiedAt: nowIso,
      updatedAt: nowIso,
    };

    const enriched = enrichProviderDto(dto);
    this.persistProviderStatus(enriched);
    return enriched;
  }

  public async buildExecutionCommand(options: {
    providerId: ProviderId;
    workingDirectory: string;
    prompt: string;
    permissions: ExecutionPermissions;
  }): Promise<BuiltExecutionCommand> {
    const canonicalDir = validateWorkspaceDirectory(options.workingDirectory);

    if (options.permissions.model && !/^[a-zA-Z0-9._:-]{1,100}$/.test(options.permissions.model)) {
      throw new Error('Invalid model identifier specified.');
    }

    if (options.providerId === 'google-antigravity-cli') {
      const exePath = await resolveAntigravityBinary();
      if (!exePath) {
        throw new Error('Google Antigravity CLI (agy) is not installed on this machine.');
      }

      const mode =
        options.permissions.allowFileEdits === false || options.permissions.mode === 'read-only'
          ? 'plan'
          : options.permissions.mode === 'auto' || options.permissions.mode === 'plan'
            ? options.permissions.mode
            : 'accept-edits';

      const args: string[] = [
        '-p',
        options.prompt,
        '--output-format',
        'stream-json',
        '--mode',
        mode,
        '--add-dir',
        canonicalDir,
        '--print-timeout',
        `${options.permissions.timeoutSeconds || 300}s`,
      ];

      if (options.permissions.sandbox) {
        args.push('--sandbox');
      }
      if (options.permissions.model) {
        args.push('--model', options.permissions.model);
      }
      if (options.permissions.effort) {
        args.push('--effort', options.permissions.effort);
      }

      return {
        executablePath: exePath,
        args,
        workingDirectory: canonicalDir,
      };
    }

    // openai-codex-cli
    const exePath = await resolveCodexBinary();
    if (!exePath) {
      throw new Error('OpenAI Codex CLI (codex) is not installed on this machine.');
    }

    const sandboxMode =
      options.permissions.allowFileEdits === false || options.permissions.mode === 'read-only'
        ? 'read-only'
        : 'workspace-write';

    const args: string[] = ['exec', '--json', '--skip-git-repo-check'];
    if (hasCorruptedCodexConfigToml().corrupted) {
      args.push('--ignore-user-config');
    }
    args.push('--cd', canonicalDir, '--sandbox', sandboxMode);

    if (options.permissions.model) {
      args.push('-m', options.permissions.model);
    }

    args.push(options.prompt);

    return {
      executablePath: exePath,
      args,
      workingDirectory: canonicalDir,
    };
  }

  public parseOutputLine(
    providerId: ProviderId,
    stream: 'stdout' | 'stderr',
    rawLine: string
  ): ParsedExecutionLine {
    const cleanLine = redactSensitiveText(rawLine.trim());
    if (!cleanLine) {
      return {
        eventType: `${stream}.empty`,
        displayLine: '',
        structured: null,
      };
    }

    if (cleanLine.startsWith('{') && cleanLine.endsWith('}')) {
      try {
        const parsed = JSON.parse(cleanLine) as Record<string, unknown>;

        if (providerId === 'google-antigravity-cli') {
          const ev = String(parsed.event || 'json');
          if (ev === 'init' && parsed.init && typeof parsed.init === 'object') {
            const initObj = parsed.init as Record<string, unknown>;
            return {
              eventType: 'agy.init',
              displayLine: `[Antigravity Init] Conversation ${String(initObj.conversation_id || '')} | Model: ${String(initObj.model || 'default')} | CWD: ${String(initObj.cwd || '')}`,
              structured: parsed,
            };
          }
          if (ev === 'step_update' && parsed.step_update && typeof parsed.step_update === 'object') {
            const step = parsed.step_update as Record<string, unknown>;
            const stepType = String(step.step_type || 'step');
            const state = String(step.state || '');
            const textDelta = typeof step.text_delta === 'string' ? step.text_delta.trim() : '';
            const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
            const toolNames = toolCalls
              .map((tc) => (tc && typeof tc === 'object' ? String((tc as Record<string, unknown>).name || '') : ''))
              .filter(Boolean);
            const summaryParts = [`[Step #${step.step_index ?? 0} ${stepType} ${state}]`];
            if (toolNames.length > 0) {
              summaryParts.push(`Tools: ${toolNames.join(', ')}`);
            }
            if (textDelta) {
              summaryParts.push(textDelta);
            }
            return {
              eventType: `agy.step.${stepType}`,
              displayLine: summaryParts.join(' '),
              structured: parsed,
            };
          }
          if (ev === 'result' && parsed.result && typeof parsed.result === 'object') {
            const resObj = parsed.result as Record<string, unknown>;
            const responseText = String(resObj.response || '').trim();
            const status = String(resObj.status || 'DONE');
            return {
              eventType: 'agy.result',
              displayLine: `[Antigravity Result (${status})] ${responseText}`,
              structured: parsed,
              finalResultSummary: responseText,
            };
          }
        }

        if (providerId === 'openai-codex-cli') {
          const type = String(parsed.type || 'json');
          if (type === 'thread.started') {
            return {
              eventType: 'codex.thread.started',
              displayLine: `[Codex Thread Started] thread_id=${String(parsed.thread_id || '')}`,
              structured: parsed,
            };
          }
          if (type === 'turn.started') {
            return {
              eventType: 'codex.turn.started',
              displayLine: `[Codex Turn Started] Processing prompt...`,
              structured: parsed,
            };
          }
          if (type === 'item.completed' && parsed.item && typeof parsed.item === 'object') {
            const item = parsed.item as Record<string, unknown>;
            const itemType = String(item.type || 'item');
            const text = String(item.text || item.message || '').trim();
            return {
              eventType: `codex.item.${itemType}`,
              displayLine: `[Codex ${itemType}] ${text}`,
              structured: parsed,
              isError: itemType === 'error',
              finalResultSummary: itemType === 'agent_message' ? text : undefined,
            };
          }
          if (type === 'turn.failed' || type === 'error') {
            const errObj = (parsed.error as Record<string, unknown> | undefined) || parsed;
            const msg = String(errObj.message || parsed.message || cleanLine);
            return {
              eventType: `codex.${type}`,
              displayLine: `[Codex Error] ${msg}`,
              structured: parsed,
              isError: true,
            };
          }
        }

        return {
          eventType: 'structured.json',
          displayLine: cleanLine,
          structured: parsed,
        };
      } catch {
        // Fall through to plain line
      }
    }

    return {
      eventType: stream === 'stderr' ? 'stderr.line' : 'stdout.line',
      displayLine: cleanLine,
      structured: null,
      isError: stream === 'stderr' && /error|failed|unauthorized|exception/i.test(cleanLine),
    };
  }
}
