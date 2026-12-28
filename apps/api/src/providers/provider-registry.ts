import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppDatabase } from '../db/database';
import { ExecutionPermissions, ProviderId } from '../validation/schemas';
import { newId } from '../utils/crypto';
import { toSpawnable } from '../utils/executable';
import { AppError } from '../utils/errors';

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
        'Come back here and press "Check again".'
      );
    } else {
      remediationSteps.push(
        'Option A (Interactive Sign-In): Open PowerShell and run: codex login',
        'Option B (API key): add OPENAI_API_KEY under Windows Settings > System > About > Advanced system settings > Environment Variables, then restart DevRelay.',
        ...(base.diagnostics.configTomlCorrupted
          ? [
              'Note: ~/.codex/config.toml contains null bytes; DevRelay automatically passes --ignore-user-config during headless execution.',
            ]
          : []),
        'Come back here and press "Check again".'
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
  /** What the CLI wanted to do but was not allowed to, such as "command". */
  denied?: string[];
  /** The CLI ran a command or changed a file. */
  worked?: boolean;
}

export interface BuiltExecutionCommand {
  command: string;
  args: string[];
  /** Text for standard input, for CLIs that read the prompt there. */
  stdin?: string;
}

const MAX_WINDOWS_PROMPT_LENGTH = 30_000;
const TEST_TIMEOUT_SECONDS = 60;

export function isReadOnlyRun(permissions: ExecutionPermissions): boolean {
  return permissions.allowFileEdits === false || permissions.mode === 'read-only' || permissions.mode === 'plan';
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

/** Child tools must not inherit DevRelay's own secrets. */
export function buildChildEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of ['SESSION_SECRET', 'DEVRELAY_DESKTOP_TOKEN', 'DATABASE_PATH', 'DEVRELAY_AGENT_API_KEY']) {
    delete env[name];
  }
  return { ...env, ...extra };
}

export function killProcessTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    }).on('error', () => child.kill());
  } else {
    child.kill('SIGTERM');
  }
}

export function runProcessCapture(
  executable: string,
  args: string[],
  options?: {
    cwd?: string;
    timeoutMs?: number;
    env?: NodeJS.ProcessEnv;
    stdin?: string;
  }
): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; error?: string }> {
  return new Promise((resolve) => {
    const timeoutMs = options?.timeoutMs ?? 12000;
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    let child: ChildProcess;
    try {
      const program = toSpawnable(executable);
      child = spawn(program.command, [...program.prefixArgs, ...args], {
        cwd: options?.cwd || process.cwd(),
        env: options?.env || buildChildEnv(),
        shell: false,
        windowsHide: true,
        stdio: [options?.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(options?.stdin);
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
      killProcessTree(child);
    }, timeoutMs);

    // setEncoding keeps characters that are split across two chunks intact.
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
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

let desktopFolder: Promise<string | null> | undefined;

/** The Desktop the person sees. OneDrive often moves it, and tools then write to an old, unseen folder. */
export function findDesktopFolder(): Promise<string | null> {
  desktopFolder ??= (async () => {
    if (process.platform !== 'win32') return null;
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
    const { stdout } = await runProcessCapture('reg.exe', ['query', key, '/v', 'Desktop'], { timeoutMs: 4000 });
    const value = /REG_(?:EXPAND_)?SZ\s+(.+)/.exec(stdout)?.[1]?.trim();
    const folder = value?.replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole);
    return folder && fs.existsSync(folder) ? folder : null;
  })();
  return desktopFolder;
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
    this.db.run(
      `DELETE FROM provider_verification_history WHERE provider_id = ? AND id NOT IN (
        SELECT id FROM provider_verification_history WHERE provider_id = ? ORDER BY verified_at DESC LIMIT 50
      )`,
      dto.id,
      dto.id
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
    const supportsHeadless = /(^|\s)--print\b/m.test(helpText);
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
      availableModels: [],
      mcpServers: [],
      diagnostics: {
        checkedAt: nowIso,
        versionExitCode: versionRes.exitCode,
        supportsAutoReview: execHelp.includes('--approvals-reviewer'),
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

  /** Finds the installed CLI. Throws when it is missing or was last seen signed out. */
  public async requireExecutable(providerId: ProviderId): Promise<string> {
    const file =
      providerId === 'google-antigravity-cli' ? await resolveAntigravityBinary() : await resolveCodexBinary();
    const name = providerId === 'google-antigravity-cli' ? 'Google Antigravity CLI' : 'OpenAI Codex CLI';
    if (!file) {
      throw new AppError(400, 'PROVIDER_NOT_INSTALLED', `${name} is not installed on this computer.`);
    }
    const known = this.getCachedProviders().find((provider) => provider.id === providerId);
    if (known?.installed && !known.authenticated) {
      throw new AppError(
        409,
        'PROVIDER_NOT_READY',
        `${name} is not signed in. Sign in, then press "Check again" on the Tools page.`
      );
    }
    return file;
  }

  public buildExecutionCommand(options: {
    providerId: ProviderId;
    executable: string;
    workingDirectory: string;
    prompt: string;
    permissions: ExecutionPermissions;
  }): BuiltExecutionCommand {
    const { permissions, prompt, workingDirectory } = options;
    if (permissions.model && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$/.test(permissions.model)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'That model name is not valid.');
    }
    const readOnly = isReadOnlyRun(permissions);
    const program = toSpawnable(options.executable);

    if (options.providerId === 'google-antigravity-cli') {
      // This CLI only takes the prompt as an argument, and Windows limits a command line to 32,767 characters.
      if (process.platform === 'win32' && prompt.length > MAX_WINDOWS_PROMPT_LENGTH) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `The task text is too long for the Antigravity CLI on Windows (${prompt.length} characters, limit ${MAX_WINDOWS_PROMPT_LENGTH}). Shorten the description or instructions.`
        );
      }
      const args = [
        '-p',
        prompt,
        '--output-format',
        'stream-json',
        '--mode',
        readOnly ? 'plan' : permissions.mode === 'auto' ? 'auto' : 'accept-edits',
        '--add-dir',
        workingDirectory,
        '--print-timeout',
        `${permissions.timeoutSeconds}s`,
      ];
      if (permissions.sandbox) args.push('--sandbox');
      if (permissions.model) args.push('--model', permissions.model);
      if (permissions.effort) args.push('--effort', permissions.effort);
      return { command: program.command, args: [...program.prefixArgs, ...args] };
    }

    const args = ['exec', '--json', '--skip-git-repo-check'];
    if (hasCorruptedCodexConfigToml().corrupted) args.push('--ignore-user-config');
    args.push('--cd', workingDirectory, '--sandbox', readOnly ? 'read-only' : 'workspace-write');
    // Nobody can answer a question during a run, and on Windows Codex asks before every change.
    // Its own reviewer answers instead, and the sandbox stays on.
    if (!readOnly && this.codexHasReviewer()) args.push('--approvals-reviewer', 'auto-review');
    if (permissions.model) args.push('-m', permissions.model);
    // "-" makes Codex read the prompt from standard input, which has no length limit.
    args.push('-');
    return { command: program.command, args: [...program.prefixArgs, ...args], stdin: prompt };
  }

  /** Versions that were checked and lack the option would refuse to start with it. */
  private codexHasReviewer(): boolean {
    const codex = this.getCachedProviders().find((provider) => provider.id === 'openai-codex-cli');
    return codex?.diagnostics.supportsAutoReview !== false;
  }

  /** Asks the CLI for a one-word reply, read-only and in an empty folder. */
  public async testReply(
    providerId: ProviderId
  ): Promise<{ ok: boolean; reply: string; durationMs: number; error: string | null }> {
    const executable = await this.requireExecutable(providerId);
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'devrelay-check-'));
    const started = Date.now();
    try {
      const built = this.buildExecutionCommand({
        providerId,
        executable,
        workingDirectory: folder,
        prompt: 'Reply with only the word READY. Do not use any tools.',
        permissions: {
          mode: 'plan',
          sandbox: true,
          allowFileEdits: false,
          autoClaimFiles: false,
          timeoutSeconds: TEST_TIMEOUT_SECONDS,
        },
      });
      const result = await runProcessCapture(built.command, built.args, {
        cwd: folder,
        timeoutMs: (TEST_TIMEOUT_SECONDS + 5) * 1000,
        stdin: built.stdin,
      });
      let reply = '';
      let error = '';
      for (const line of result.stdout.split(/\r?\n/)) {
        const parsed = this.parseOutputLine(providerId, 'stdout', line);
        if (parsed.finalResultSummary) reply = parsed.finalResultSummary;
        if (parsed.isError) error = parsed.displayLine;
      }
      const ok = result.exitCode === 0 && !result.timedOut && Boolean(reply);
      return {
        ok,
        reply: reply.slice(0, 500),
        durationMs: Date.now() - started,
        error: ok
          ? null
          : result.timedOut
            ? `No reply within ${TEST_TIMEOUT_SECONDS} seconds.`
            : error || result.error || result.stderr.trim().split(/\r?\n/).pop() || 'The CLI finished without a reply.',
      };
    } finally {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    }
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
              displayLine: `Session started with ${String(initObj.model || 'the default model')}`,
              structured: parsed,
            };
          }
          if (ev === 'step_update' && parsed.step_update && typeof parsed.step_update === 'object') {
            const step = parsed.step_update as Record<string, unknown>;
            const stepType = String(step.step_type || 'step');
            const info = step.tool_info as { parameters?: Record<string, unknown> } | undefined;
            const target = Object.values(info?.parameters ?? {}).find((value) => typeof value === 'string' && value.trim());
            const tool = typeof step.tool_name === 'string' ? step.tool_name.replace(/_/g, ' ') : '';
            return {
              eventType: `agy.step.${stepType}`,
              // One line when a tool starts. The reply arrives here in fragments, and whole in the result.
              displayLine: tool && step.state === 'ACTIVE' ? `${tool}${target ? `: ${String(target).trim().slice(0, 300)}` : ''}` : '',
              structured: parsed,
            };
          }
          if (ev === 'result' && parsed.result && typeof parsed.result === 'object') {
            const resObj = parsed.result as Record<string, unknown>;
            const responseText = String(resObj.response || '').trim();
            const denied = Array.isArray(resObj.denied_actions)
              ? resObj.denied_actions.map((item) => String((item as Record<string, unknown> | null)?.action || 'action'))
              : [];
            return {
              eventType: 'agy.result',
              displayLine: responseText || (denied.length > 0 ? `Not allowed: ${denied.join(', ')}` : 'Finished without a reply'),
              structured: parsed,
              finalResultSummary: responseText,
              denied,
              // This CLI ends the turn without a reply when something it needs is refused.
              worked: Boolean(responseText),
            };
          }
        }

        if (providerId === 'openai-codex-cli') {
          const type = String(parsed.type || 'json');
          if (type === 'thread.started') {
            return {
              eventType: 'codex.thread.started',
              displayLine: 'Session started',
              structured: parsed,
            };
          }
          if (type === 'turn.started') {
            return {
              eventType: 'codex.turn.started',
              displayLine: 'Working on the task',
              structured: parsed,
            };
          }
          if (type === 'item.started' || type === 'item.updated' || type === 'turn.completed') {
            return { eventType: `codex.${type}`, displayLine: '', structured: parsed };
          }
          if (type === 'item.completed' && parsed.item && typeof parsed.item === 'object') {
            const item = parsed.item as Record<string, unknown>;
            const itemType = String(item.type || 'item');
            const text = String(item.text || item.message || item.command || '').trim();
            const isAction = itemType === 'command_execution' || itemType === 'file_change';
            // A command that ran and failed has an exit code. One that was refused has none.
            const refused = isAction && (item.status === 'declined' || (item.status === 'failed' && typeof item.exit_code !== 'number'));
            return {
              eventType: `codex.item.${itemType}`,
              // A tool_call only wraps the command that is already listed on its own line.
              displayLine: itemType === 'tool_call' ? '' : `${refused ? 'Refused: ' : ''}${text || itemType.replace(/_/g, ' ')}`,
              structured: parsed,
              isError: itemType === 'error',
              finalResultSummary: itemType === 'agent_message' ? text : undefined,
              denied: refused ? [itemType === 'file_change' ? 'file change' : 'command'] : [],
              worked: isAction && item.status === 'completed',
            };
          }
          if (type === 'turn.failed' || type === 'error') {
            const errObj = (parsed.error as Record<string, unknown> | undefined) || parsed;
            const msg = String(errObj.message || parsed.message || cleanLine);
            return {
              eventType: `codex.${type}`,
              displayLine: msg,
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
