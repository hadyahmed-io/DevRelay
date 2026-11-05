import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Cpu,
  RefreshCw,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Terminal,
  ShieldCheck,
  PlugZap,
  Sparkles,
  Copy,
  Check,
  Activity,
  Clock,
  KeyRound,
  FileCode2,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { ProviderId, ProviderRecord } from '../types';
import {
  formatDateTime,
  formatRelativeTime,
  ProviderAuthBadge,
  ProviderBadge,
} from '../components/ui/Badges';

interface NormalizedProvider {
  id: ProviderId;
  displayName: string;
  binaryName: string;
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  authStatus: 'authenticated' | 'unauthenticated' | 'not_installed' | 'error';
  authDetails: string;
  healthStatus: 'healthy' | 'auth_required' | 'missing';
  healthLabel: string;
  capabilities: {
    headlessExecution: boolean;
    structuredJsonOutput: boolean;
    mcpSupport: boolean;
    mcpConfigured: boolean;
    sandboxControl: boolean;
    cancellation: boolean;
    availableModels: string[];
  };
  verificationCommand: string;
  verificationOutput: string;
  errorMessage: string | null;
  remediationSteps: string[];
  lastCheckedAt: string | null;
}

function normalizeProvider(raw: ProviderRecord & Record<string, unknown>): NormalizedProvider {
  const id = (raw.id as ProviderId) || 'google-antigravity-cli';
  const isAgy = id === 'google-antigravity-cli';
  const installed = Boolean(raw.installed);
  const authenticated =
    raw.authStatus === 'authenticated' || Boolean(raw.authenticated === true);
  const authStatus: NormalizedProvider['authStatus'] = !installed
    ? 'not_installed'
    : authenticated
    ? 'authenticated'
    : raw.authStatus === 'error'
    ? 'error'
    : 'unauthenticated';

  const healthStatus: NormalizedProvider['healthStatus'] = !installed
    ? 'missing'
    : authenticated
    ? 'healthy'
    : 'auth_required';

  const healthLabel =
    healthStatus === 'healthy'
      ? 'Operational · Ready for Execution'
      : healthStatus === 'auth_required'
      ? 'Action Required · Authentication Missing'
      : 'Offline · Binary Not Detected';

  const rawCaps = (raw.capabilities || {}) as unknown as Record<string, unknown>;
  const rawModels = Array.isArray(rawCaps.availableModels)
    ? (rawCaps.availableModels as string[])
    : Array.isArray(raw.availableModels)
    ? (raw.availableModels as string[])
    : [];

  const mcpServers = Array.isArray(raw.mcpServers) ? (raw.mcpServers as string[]) : [];
  const mcpConfigured =
    typeof rawCaps.mcpConfigured === 'boolean'
      ? rawCaps.mcpConfigured
      : mcpServers.includes('devrelay');

  const rawRemediation = Array.isArray(raw.remediationSteps)
    ? (raw.remediationSteps as string[])
    : [];

  const defaultRemediation = !installed
    ? isAgy
      ? [
          'Install Google Antigravity IDE / CLI on Windows and ensure the `agy` launcher is on PATH.',
          'Run `agy --version` in PowerShell to verify the binary responds.',
          'Click "Refresh Detection" above to re-scan your Windows PATH.',
        ]
      : [
          'Install OpenAI Codex CLI globally via `npm install -g @openai/codex`.',
          'Run `codex --version` in PowerShell to confirm installation.',
          'Authenticate via `codex login` and click "Refresh Detection".',
        ]
    : !authenticated
    ? isAgy
      ? [
          'Open Google Antigravity or run `agy` in Windows Terminal to sign in to your Google account.',
          'Verify headless CLI readiness with `agy chat --help`.',
          'Click "Test Connection" or "Refresh Detection" on this card.',
        ]
      : [
          'Open Windows Terminal or PowerShell and run `codex login` to complete browser authentication.',
          'Alternatively, configure `OPENAI_API_KEY` in your Windows user environment.',
          'Verify login status with `codex login status`, then click "Refresh Detection".',
        ]
    : [];

  const diagnosticsObj =
    raw.diagnostics && typeof raw.diagnostics === 'object'
      ? (raw.diagnostics as Record<string, unknown>)
      : null;

  const verificationOutput =
    typeof raw.verificationOutput === 'string' && raw.verificationOutput.trim().length > 0
      ? raw.verificationOutput
      : diagnosticsObj
      ? JSON.stringify(diagnosticsObj, null, 2)
      : '';

  return {
    id,
    displayName:
      (typeof raw.displayName === 'string' && raw.displayName) ||
      (typeof raw.name === 'string' && raw.name) ||
      (isAgy ? 'Google Antigravity CLI' : 'OpenAI Codex CLI'),
    binaryName:
      (typeof raw.binaryName === 'string' && raw.binaryName) ||
      (typeof raw.executable === 'string' && raw.executable) ||
      (isAgy ? 'agy.cmd' : 'codex.cmd'),
    installed,
    binaryPath:
      (typeof raw.binaryPath === 'string' && raw.binaryPath) ||
      (typeof raw.executablePath === 'string' && raw.executablePath) ||
      null,
    version: typeof raw.version === 'string' ? raw.version : null,
    authStatus,
    authDetails:
      (typeof raw.authDetails === 'string' && raw.authDetails) ||
      (typeof raw.authStatusMessage === 'string' && raw.authStatusMessage) ||
      (installed ? 'CLI detected on Windows.' : 'CLI binary not found on system PATH.'),
    healthStatus,
    healthLabel,
    capabilities: {
      headlessExecution:
        typeof rawCaps.headlessExecution === 'boolean'
          ? rawCaps.headlessExecution
          : Boolean(raw.supportsHeadless ?? true),
      structuredJsonOutput:
        typeof rawCaps.structuredJsonOutput === 'boolean'
          ? rawCaps.structuredJsonOutput
          : Boolean(raw.supportsStructuredOutput ?? true),
      mcpSupport:
        typeof rawCaps.mcpSupport === 'boolean'
          ? rawCaps.mcpSupport
          : Boolean(raw.supportsMcp ?? true),
      mcpConfigured,
      sandboxControl:
        typeof rawCaps.sandboxControl === 'boolean' ? rawCaps.sandboxControl : !isAgy,
      cancellation:
        typeof rawCaps.cancellation === 'boolean' ? rawCaps.cancellation : true,
      availableModels: authenticated ? rawModels : [],
    },
    verificationCommand:
      (typeof raw.verificationCommand === 'string' && raw.verificationCommand) ||
      (isAgy ? 'agy --version && agy chat --help' : 'codex --version && codex login status'),
    verificationOutput,
    errorMessage:
      typeof raw.errorMessage === 'string'
        ? raw.errorMessage
        : !installed
        ? `${isAgy ? 'Google Antigravity CLI' : 'OpenAI Codex CLI'} executable was not found on Windows PATH.`
        : !authenticated
        ? typeof raw.authStatusMessage === 'string'
          ? raw.authStatusMessage
          : 'Authentication required before launching headless tasks.'
        : null,
    remediationSteps: rawRemediation.length > 0 ? rawRemediation : defaultRemediation,
    lastCheckedAt:
      (typeof raw.lastCheckedAt === 'string' && raw.lastCheckedAt) ||
      (typeof raw.lastVerifiedAt === 'string' && raw.lastVerifiedAt) ||
      null,
  };
}

export const ProvidersPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const addToast = useAppStore((s) => s.addToast);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);

  const [testPrompt, setTestPrompt] = useState(
    'Reply with ONLY the word PONG and do not call any tools.'
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const {
    data: providersData,
    isLoading,
    isError,
    error: queryError,
    refetch,
  } = useQuery({
    queryKey: ['providers', activeWorkspaceId],
    queryFn: () => api.listProviders(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
  });

  const rawProviders = Array.isArray(providersData?.providers) ? providersData.providers : [];
  const providers: NormalizedProvider[] = rawProviders.map((p) =>
    normalizeProvider(p as ProviderRecord & Record<string, unknown>)
  );

  const installedCount = providers.filter((p) => p.installed).length;
  const authenticatedCount = providers.filter((p) => p.authStatus === 'authenticated').length;
  const mcpConfiguredCount = providers.filter((p) => p.capabilities.mcpConfigured).length;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const verifyAllMutation = useMutation({
    mutationFn: () => api.verifyAllProviders(activeWorkspaceId!),
    onSuccess: (res) => {
      queryClient.setQueryData(['providers', activeWorkspaceId], res);
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      addToast({
        type: 'success',
        title: 'Provider Detection Refreshed',
        message: 'Probed Windows PATH, CLI versions, and authentication status.',
      });
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'Provider Refresh Failed',
        message: err.message,
      });
    },
  });

  const verifySingleMutation = useMutation({
    mutationFn: (providerId: ProviderId) => api.verifyProvider(activeWorkspaceId!, providerId),
    onSuccess: (res) => {
      const normalized = normalizeProvider(
        res.provider as ProviderRecord & Record<string, unknown>
      );
      queryClient.invalidateQueries({ queryKey: ['providers', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      addToast({
        type: normalized.authStatus === 'authenticated' ? 'success' : 'warning',
        title: `${normalized.displayName} Connection Tested`,
        message: normalized.authDetails,
      });
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'Provider Check Failed',
        message: err.message,
      });
    },
  });

  const testExecutionMutation = useMutation({
    mutationFn: (providerId: ProviderId) =>
      api.testProviderExecution(activeWorkspaceId!, providerId, {
        prompt: testPrompt,
        timeoutSeconds: 60,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['executions', activeWorkspaceId] });
      addToast({
        type: 'info',
        title: 'Diagnostic Execution Launched',
        message: `Streaming live CLI output for ${res.execution.providerId}...`,
      });
      navigate(`/executions?executionId=${res.execution.id}`);
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'Diagnostic Execution Failed',
        message: err.message,
      });
    },
  });

  const registerMcpMutation = useMutation({
    mutationFn: (providerId: ProviderId) =>
      api.registerMcpWithProvider(activeWorkspaceId!, {
        providerId,
        transport: 'http',
      }),
    onSuccess: (res, providerId) => {
      queryClient.invalidateQueries({ queryKey: ['providers', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['mcp', activeWorkspaceId] });
      if (res.registered) {
        addToast({
          type: 'success',
          title: 'DevRelay MCP Server Registered',
          message: res.output || `Registered with ${providerId} (${res.configPath}).`,
        });
      } else {
        addToast({
          type: 'warning',
          title: 'MCP Registration Warning',
          message: res.output || res.configPath,
        });
      }
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'MCP Registration Failed',
        message: err.message,
      });
    },
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#838EEB]" />
              AI Coding Agent Providers
            </h1>
            <span className="px-2 py-0.5 rounded bg-midnight-850 border border-slate-800 text-[10px] font-mono text-slate-400">
              WINDOWS CLI ADAPTERS
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Inspect real CLI installation paths, installed versions, authentication health, and MCP bridge registration for Google Antigravity CLI and OpenAI Codex CLI.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => verifyAllMutation.mutate()}
            disabled={verifyAllMutation.isPending}
            className="dr-btn-primary"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${verifyAllMutation.isPending ? 'animate-spin' : ''}`}
            />
            {verifyAllMutation.isPending ? 'Verifying Providers...' : 'Re-Verify All Providers'}
          </button>
        </div>
      </div>

      {/* Fleet Readiness Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Supported CLI Providers
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-lg font-mono font-semibold text-slate-100">
              {providers.length || 2}
            </span>
            <span className="text-[11px] font-mono text-slate-400">agy · codex</span>
          </div>
        </div>

        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Binaries Detected on PATH
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-lg font-mono font-semibold text-emerald-400">
              {installedCount} / {providers.length || 2}
            </span>
            <span className="text-[11px] font-mono text-slate-400">Windows x64</span>
          </div>
        </div>

        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Authenticated & Operational
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span
              className={`text-lg font-mono font-semibold ${
                authenticatedCount === providers.length && providers.length > 0
                  ? 'text-emerald-400'
                  : 'text-amber-300'
              }`}
            >
              {authenticatedCount} / {providers.length || 2}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {authenticatedCount < (providers.length || 2) ? 'Auth needed' : 'All ready'}
            </span>
          </div>
        </div>

        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            DevRelay MCP Registered
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-lg font-mono font-semibold text-[#838EEB]">
              {mcpConfiguredCount} / {providers.length || 2}
            </span>
            <span className="text-[11px] font-mono text-slate-400">Streamable HTTP</span>
          </div>
        </div>
      </div>

      {/* Diagnostic Prompt Bar */}
      <div className="dr-surface p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex-1">
          <label
            htmlFor="diagnostic-prompt-input"
            className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
          >
            Live Diagnostic Execution Prompt
          </label>
          <input
            id="diagnostic-prompt-input"
            type="text"
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            className="w-full dr-input font-mono"
          />
        </div>
        <div className="text-[11px] text-slate-400 max-w-xs leading-relaxed">
          Dispatched when clicking <strong className="text-slate-200">Test Live Execution</strong> to verify real child-process spawning and stdout capture.
        </div>
      </div>

      {/* Error State if Backend Failed */}
      {isError && (
        <div
          role="alert"
          className="dr-surface border-rose-500/35 p-5 flex items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xs font-semibold text-slate-100">
                Could Not Load Provider Status from Local Backend
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {queryError instanceof Error
                  ? queryError.message
                  : 'Ensure the local DevRelay API server is running on 127.0.0.1:3001.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={() => refetch()} className="dr-btn-secondary shrink-0">
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Provider Cards Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {[0, 1].map((idx) => (
            <div key={idx} className="dr-surface p-5 space-y-4 animate-pulse">
              <div className="h-5 w-48 bg-midnight-800 rounded" />
              <div className="h-24 bg-midnight-950 rounded-md border border-slate-800/80" />
              <div className="h-10 bg-midnight-800 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {providers.map((provider) => {
            const isReady = provider.installed && provider.authStatus === 'authenticated';
            const models = provider.capabilities.availableModels;
            const loginCmd =
              provider.id === 'openai-codex-cli' ? 'codex login' : 'agy chat --help';

            return (
              <div
                key={provider.id}
                data-testid={`provider-card-${provider.id}`}
                className="dr-surface overflow-hidden flex flex-col justify-between"
              >
                <div className="p-5 space-y-4">
                  {/* Top Header Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <ProviderBadge providerId={provider.id} />
                        <ProviderAuthBadge
                          installed={provider.installed}
                          authStatus={
                            provider.authStatus === 'not_installed'
                              ? 'unknown'
                              : provider.authStatus
                          }
                        />
                        {provider.version && (
                          <span className="px-2 py-0.5 rounded bg-midnight-950 border border-slate-800 font-mono text-[11px] text-slate-200">
                            v{provider.version}
                          </span>
                        )}
                      </div>
                      <h2 className="text-base font-semibold text-slate-100 mt-2">
                        {provider.displayName}
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        {provider.authDetails}
                      </p>
                    </div>

                    {/* Connection / Health Badge */}
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                          provider.healthStatus === 'healthy'
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : provider.healthStatus === 'auth_required'
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                        }`}
                      >
                        <Activity className="w-3 h-3" />
                        {provider.healthStatus === 'healthy'
                          ? 'Connected & Healthy'
                          : provider.healthStatus === 'auth_required'
                          ? 'Auth Required'
                          : 'Not Installed'}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Verified {formatRelativeTime(provider.lastCheckedAt)}
                      </span>
                    </div>
                  </div>

                  {/* Structured Telemetry Table */}
                  <div className="dr-subpanel p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-400 flex items-center gap-1.5 shrink-0">
                        <FileCode2 className="w-3.5 h-3.5 text-slate-500" />
                        Detected Executable Path
                      </span>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="font-mono text-[11px] text-slate-200 truncate max-w-[290px]"
                          title={provider.binaryPath || 'Not found on PATH'}
                        >
                          {provider.binaryPath || 'Not found on Windows PATH'}
                        </span>
                        {provider.binaryPath && (
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(`path-${provider.id}`, provider.binaryPath!)
                            }
                            className="p-1 rounded hover:bg-midnight-800 text-slate-400 hover:text-slate-200 border border-transparent hover:border-slate-700"
                            title="Copy executable path"
                          >
                            {copiedKey === `path-${provider.id}` ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800/60">
                      <span className="text-slate-400">Installation Status</span>
                      <span className="font-mono text-[11px]">
                        {provider.installed ? (
                          <span className="text-emerald-300 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            Installed ({provider.binaryName})
                          </span>
                        ) : (
                          <span className="text-rose-300 inline-flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5 text-rose-400" />
                            Missing ({provider.binaryName})
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800/60">
                      <span className="text-slate-400">Installed Version</span>
                      <span className="font-mono text-[11px] text-slate-200">
                        {provider.version ? `v${provider.version}` : '—'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800/60">
                      <span className="text-slate-400">Authentication Status</span>
                      <span className="font-mono text-[11px]">
                        {provider.authStatus === 'authenticated' ? (
                          <span className="text-emerald-300 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            Authenticated
                          </span>
                        ) : provider.authStatus === 'not_installed' ? (
                          <span className="text-slate-500">N/A (Binary Missing)</span>
                        ) : (
                          <span className="text-amber-300 inline-flex items-center gap-1">
                            <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                            Login Required
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800/60">
                      <span className="text-slate-400">DevRelay MCP Registration</span>
                      <span className="font-mono text-[11px]">
                        {provider.capabilities.mcpConfigured ? (
                          <span className="text-emerald-300 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            Registered (`devrelay`)
                          </span>
                        ) : (
                          <span className="text-slate-400">Not registered</span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800/60">
                      <span className="text-slate-400">Last Verification Time</span>
                      <span className="font-mono text-[11px] text-slate-300">
                        {provider.lastCheckedAt
                          ? `${formatDateTime(provider.lastCheckedAt)} (${formatRelativeTime(
                              provider.lastCheckedAt
                            )})`
                          : 'Never'}
                      </span>
                    </div>
                  </div>

                  {/* Adapter Capabilities */}
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                      Supported Adapter Capabilities
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        {
                          label: 'Headless Execution',
                          ok: provider.capabilities.headlessExecution,
                        },
                        {
                          label: 'Structured JSON Stream',
                          ok: provider.capabilities.structuredJsonOutput,
                        },
                        { label: 'MCP Tool Bridge', ok: provider.capabilities.mcpSupport },
                        { label: 'Sandbox Control', ok: provider.capabilities.sandboxControl },
                        { label: 'Tree Cancellation', ok: provider.capabilities.cancellation },
                      ].map((cap) => (
                        <span
                          key={cap.label}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border ${
                            cap.ok
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                              : 'bg-midnight-850 text-slate-500 border-slate-800'
                          }`}
                        >
                          {cap.ok ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          {cap.label}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Verified Authenticated Models */}
                  {models.length > 0 && (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-[#838EEB]" />
                        Verified Authenticated Models ({models.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {models.slice(0, 8).map((m) => (
                          <span
                            key={m}
                            className="px-2 py-0.5 rounded bg-midnight-950 border border-slate-800 font-mono text-[10px] text-[#9BA4F2]"
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Setup & Authentication Remediation Panel when unauthenticated or missing */}
                  {(!provider.installed || provider.authStatus !== 'authenticated') && (
                    <div className="p-3.5 rounded-md bg-amber-500/10 border border-amber-500/30 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 text-xs font-medium text-amber-200">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-semibold">
                              {provider.installed
                                ? 'Authentication Setup Required'
                                : 'CLI Installation Required'}
                            </div>
                            <p className="text-amber-200/85 text-[11px] font-normal mt-0.5">
                              {provider.errorMessage}
                            </p>
                          </div>
                        </div>

                        {provider.installed && (
                          <button
                            type="button"
                            onClick={() => handleCopy(`cmd-${provider.id}`, loginCmd)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-mono text-amber-100 shrink-0"
                            title="Copy login command"
                          >
                            {copiedKey === `cmd-${provider.id}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-300" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> `{loginCmd}`
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {provider.remediationSteps.length > 0 && (
                        <div className="pl-6 space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                            Setup Instructions:
                          </div>
                          <ol className="list-decimal space-y-1 text-[11px] text-slate-200">
                            {provider.remediationSteps.map((step, idx) => (
                              <li key={idx} className="leading-relaxed">
                                {step}
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Raw CLI Verification Output */}
                  {provider.verificationOutput && (
                    <details className="group">
                      <summary className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer select-none flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5 text-[#838EEB]" />
                        <span>Inspect CLI Verification Output ({provider.verificationCommand})</span>
                      </summary>
                      <pre className="mt-2 p-3 rounded-md bg-midnight-950 border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-40 whitespace-pre-wrap">
                        {provider.verificationOutput}
                      </pre>
                    </details>
                  )}
                </div>

                {/* Action Footer */}
                <div className="px-5 py-3 border-t border-slate-800/80 bg-midnight-950/60 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => verifySingleMutation.mutate(provider.id)}
                      disabled={verifySingleMutation.isPending}
                      className="dr-btn-secondary"
                      title="Re-detect binary path, version, and authentication state"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[#838EEB] ${
                          verifySingleMutation.isPending ? 'animate-spin' : ''
                        }`}
                      />
                      Refresh Detection
                    </button>

                    <button
                      type="button"
                      onClick={() => verifySingleMutation.mutate(provider.id)}
                      disabled={verifySingleMutation.isPending}
                      className="dr-btn-secondary"
                      title="Verify CLI connection and authentication status"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      Test Connection
                    </button>

                    <button
                      type="button"
                      onClick={() => registerMcpMutation.mutate(provider.id)}
                      disabled={!provider.installed || registerMcpMutation.isPending}
                      className="dr-btn-secondary"
                      title="Register DevRelay MCP server with this CLI"
                    >
                      <PlugZap className="w-3.5 h-3.5 text-[#838EEB]" />
                      Register MCP
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => testExecutionMutation.mutate(provider.id)}
                      disabled={!provider.installed || testExecutionMutation.isPending}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        isReady
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                          : 'bg-midnight-850 hover:bg-midnight-800 text-slate-300 border border-slate-700/80'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Test Live Execution
                    </button>

                    <button
                      type="button"
                      onClick={() => openQuickRunModal({ providerId: provider.id })}
                      className="dr-btn-primary"
                    >
                      Run on Task
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
