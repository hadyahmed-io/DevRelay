import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Server,
  PlugZap,
  Play,
  Copy,
  Check,
  ShieldAlert,
  Terminal,
  CheckCircle2,
  XCircle,
  Cpu,
  Wrench,
  Activity,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { ProviderId, ProviderRecord } from '../types';
import { formatRelativeTime, ProviderBadge } from '../components/ui/Badges';

export const RunnerMcpPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const addToast = useAppStore((s) => s.addToast);

  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [copiedStdio, setCopiedStdio] = useState(false);
  const [selectedToolName, setSelectedToolName] = useState('get_active_file_claims');
  const [toolArgsJson, setToolArgsJson] = useState('{\n  "status": "active"\n}');
  const [lastToolOutput, setLastToolOutput] = useState<string | null>(null);

  const { data: runnerData } = useQuery({
    queryKey: ['runner', activeWorkspaceId],
    queryFn: () => api.getRunnerStatus(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
    refetchInterval: 3000,
  });

  const { data: mcpData } = useQuery({
    queryKey: ['mcp', activeWorkspaceId],
    queryFn: () => api.getMcpStatus(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
  });

  const runner = runnerData?.runner;
  const tools = mcpData?.tools ?? [];
  const auditLogs = mcpData?.auditLogs ?? [];
  const providers = (mcpData?.providers ?? []) as (ProviderRecord & Record<string, unknown>)[];

  // Compute actual invocation counts per tool from mcp_audit_logs (never fabricate usage)
  const toolUsageMap = useMemo(() => {
    const map = new Map<string, { count: number; lastUsedAt: string | null }>();
    for (const log of auditLogs) {
      const existing = map.get(log.toolName);
      if (!existing) {
        map.set(log.toolName, { count: 1, lastUsedAt: log.createdAt });
      } else {
        existing.count += 1;
      }
    }
    return map;
  }, [auditLogs]);

  const policyMutation = useMutation({
    mutationFn: (policy: 'ask' | 'cancel_all' | 'keep_running') =>
      api.updateRunnerPolicy(activeWorkspaceId!, policy),
    onSuccess: (res) => {
      queryClient.setQueryData(['runner', activeWorkspaceId], res);
      addToast({
        type: 'success',
        title: 'Runner Shutdown Policy Updated',
        message: `Policy set to "${res.runner.shutdownPolicy}".`,
      });
    },
  });

  const shutdownAllMutation = useMutation({
    mutationFn: () => api.shutdownRunnerExecutions(activeWorkspaceId!),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['runner', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['executions', activeWorkspaceId] });
      addToast({
        type: 'warning',
        title: 'Runner Executions Terminated',
        message: `Cancelled ${res.cancelledCount} active CLI process(es).`,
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
      queryClient.invalidateQueries({ queryKey: ['mcp', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['providers', activeWorkspaceId] });
      addToast({
        type: res.registered ? 'success' : 'warning',
        title: res.registered
          ? `Registered DevRelay MCP with ${providerId}`
          : `MCP Registration Warning (${providerId})`,
        message: res.output || res.configPath,
      });
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'MCP Registration Failed',
        message: err.message,
      });
    },
  });

  const callToolMutation = useMutation({
    mutationFn: () => {
      let parsedArgs: Record<string, unknown> = {};
      if (toolArgsJson.trim()) {
        parsedArgs = JSON.parse(toolArgsJson) as Record<string, unknown>;
      }
      return api.callMcpTool(activeWorkspaceId!, {
        toolName: selectedToolName,
        arguments: parsedArgs,
      });
    },
    onSuccess: (res) => {
      setLastToolOutput(JSON.stringify(res.result, null, 2));
      queryClient.invalidateQueries({ queryKey: ['mcp', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      addToast({
        type: 'success',
        title: `MCP Tool Executed: ${res.toolName}`,
        message: 'Audit log recorded.',
      });
    },
    onError: (err: Error) => {
      setLastToolOutput(JSON.stringify({ error: err.message }, null, 2));
      queryClient.invalidateQueries({ queryKey: ['mcp', activeWorkspaceId] });
      addToast({
        type: 'error',
        title: 'MCP Tool Call Failed',
        message: err.message,
      });
    },
  });

  const handleSelectToolTemplate = (toolName: string) => {
    setSelectedToolName(toolName);
    const tool = tools.find((t) => t.name === toolName);
    if (!tool) return;
    const sample: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(tool.inputSchema?.properties || {})) {
      if (key === 'workspaceId') continue;
      const p = prop as { type?: string };
      sample[key] = p.type === 'number' ? 1800 : p.type === 'array' ? [] : '';
    }
    setToolArgsJson(JSON.stringify(sample, null, 2));
  };

  const copyText = async (text: string, which: 'http' | 'stdio') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'http') {
        setCopiedEndpoint(true);
        setTimeout(() => setCopiedEndpoint(false), 2000);
      } else {
        setCopiedStdio(true);
        setTimeout(() => setCopiedStdio(false), 2000);
      }
    } catch {
      // ignore
    }
  };

  const rawPolicy = (runner?.shutdownPolicy || 'ask') as string;
  const normalizedPolicyValue: 'ask' | 'cancel_all' | 'keep_running' =
    rawPolicy === 'cancel_running' || rawPolicy === 'cancel_all'
      ? 'cancel_all'
      : rawPolicy === 'wait_for_completion' || rawPolicy === 'keep_running'
      ? 'keep_running'
      : 'ask';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Server className="w-4 h-4 text-[#838EEB]" />
            Local Agent Runner & DevRelay MCP Server
          </h1>
          <span className="px-2 py-0.5 rounded bg-midnight-850 border border-slate-800 text-[10px] font-mono text-slate-400">
            PROCESS ENGINE & JSON-RPC BRIDGE
          </span>
        </div>
        <p className="text-xs text-slate-400 mt-1">
          Inspect the Windows child-process runner, configure shutdown behavior, verify provider MCP registrations, and audit real tool invocations.
        </p>
      </div>

      {/* Section 1: Local Agent Runner Status */}
      <div className="dr-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  {runner?.name || 'Windows Local Agent Runner'}
                </h2>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {runner?.status || 'online'}
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Host: {runner?.hostname || (runner as unknown as { host?: string })?.host || 'local'} · Platform: {runner?.platform || 'win32'} (
                {runner?.arch || 'x64'}) · PID: {runner?.pid ?? '—'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2">
              <label htmlFor="runner-close-policy" className="text-xs text-slate-400">
                Desktop Close Policy:
              </label>
              <select
                id="runner-close-policy"
                value={normalizedPolicyValue}
                onChange={(e) =>
                  policyMutation.mutate(
                    e.target.value as 'ask' | 'cancel_all' | 'keep_running'
                  )
                }
                className="dr-input"
              >
                <option value="ask">Ask before closing if agents running</option>
                <option value="cancel_all">Cancel all running agents on close</option>
                <option value="keep_running">Keep background runner alive</option>
              </select>
            </div>

            {(runner?.activeExecutionsCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => shutdownAllMutation.mutate()}
                disabled={shutdownAllMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-xs font-semibold"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Terminate All Running ({runner?.activeExecutionsCount})
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="p-3 rounded-md bg-midnight-950 border border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Active CLI Processes
            </div>
            <div className="text-base font-mono font-semibold text-slate-100 mt-0.5">
              {runner?.activeExecutionsCount ?? 0} / {runner?.maxConcurrentExecutions ?? 4}
            </div>
          </div>
          <div className="p-3 rounded-md bg-midnight-950 border border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Process Spawn Security
            </div>
            <div className="text-xs font-mono font-semibold text-emerald-300 mt-1">
              shell: false (Strict Arg Array)
            </div>
          </div>
          <div className="p-3 rounded-md bg-midnight-950 border border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Tree Termination
            </div>
            <div className="text-xs font-mono font-semibold text-[#9BA4F2] mt-1">
              taskkill /PID /T /F
            </div>
          </div>
          <div className="p-3 rounded-md bg-midnight-950 border border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Last Runner Heartbeat
            </div>
            <div className="text-xs font-mono text-slate-200 mt-1">
              {formatRelativeTime(runner?.lastHeartbeatAt)}
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: DevRelay MCP Server, Transports & Provider Registration Status */}
      <div className="dr-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#5E6AD2]/15 border border-[#5E6AD2]/35 flex items-center justify-center text-[#838EEB]">
              <PlugZap className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-slate-100">
                  DevRelay Model Context Protocol (MCP) Server
                </h2>
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 font-mono text-[11px] text-emerald-300">
                  {mcpData?.status || 'online'}
                </span>
                <span className="px-2 py-0.5 rounded bg-[#5E6AD2]/15 border border-[#5E6AD2]/35 font-mono text-[11px] text-[#9BA4F2]">
                  Protocol {mcpData?.protocolVersion || '2025-03-26'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Exposes {tools.length} structured coordination tools over Streamable HTTP JSON-RPC 2.0 and Stdio transports.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => registerMcpMutation.mutate('google-antigravity-cli')}
              disabled={registerMcpMutation.isPending}
              className="dr-btn-primary"
            >
              <PlugZap className="w-3.5 h-3.5" />
              Register with Antigravity CLI
            </button>
            <button
              type="button"
              onClick={() => registerMcpMutation.mutate('openai-codex-cli')}
              disabled={registerMcpMutation.isPending}
              className="dr-btn-secondary"
            >
              <PlugZap className="w-3.5 h-3.5 text-emerald-400" />
              Register with Codex CLI
            </button>
          </div>
        </div>

        {/* Transport Endpoints & Diagnostics */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-md bg-midnight-950 border border-slate-800/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Transport 1 · Streamable HTTP JSON-RPC 2.0
              </div>
              <div className="text-xs font-mono text-[#9BA4F2] truncate mt-0.5">
                {mcpData?.httpEndpoint || 'http://127.0.0.1:3001/api/mcp'}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                copyText(mcpData?.httpEndpoint || 'http://127.0.0.1:3001/api/mcp', 'http')
              }
              className="p-1.5 rounded bg-midnight-850 hover:bg-midnight-800 border border-slate-700/80 text-slate-200 shrink-0"
              title="Copy HTTP endpoint"
            >
              {copiedEndpoint ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className="p-3.5 rounded-md bg-midnight-950 border border-slate-800/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Transport 2 · Stdio JSON-RPC 2.0 Bridge
              </div>
              <div className="text-xs font-mono text-emerald-300 truncate mt-0.5">
                {mcpData?.stdioCommand || 'npx tsx scripts/mcp-stdio-server.ts'}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                copyText(
                  mcpData?.stdioCommand || 'npx tsx scripts/mcp-stdio-server.ts',
                  'stdio'
                )
              }
              className="p-1.5 rounded bg-midnight-850 hover:bg-midnight-800 border border-slate-700/80 text-slate-200 shrink-0"
              title="Copy Stdio command"
            >
              {copiedStdio ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Provider MCP Registration Diagnostics */}
        {providers.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {providers.map((p) => {
              const mcpServers = Array.isArray(p.mcpServers) ? (p.mcpServers as string[]) : [];
              const isRegistered =
                Boolean(p.capabilities?.mcpConfigured) || mcpServers.includes('devrelay');
              return (
                <div
                  key={p.id}
                  className="p-3 rounded-md bg-midnight-950 border border-slate-800/80 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ProviderBadge providerId={p.id} />
                    <span className="text-slate-300 truncate">
                      {p.displayName || (p.name as string)}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[11px] border shrink-0 ${
                      isRegistered
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                        : 'bg-midnight-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    {isRegistered ? (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        Registered (`devrelay`)
                      </>
                    ) : (
                      'Not Registered'
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 3: Available MCP Tools Catalog (Honest Registration vs Active Usage) */}
      <div className="dr-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#838EEB]" />
              Available MCP Coordination Tools ({tools.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Tools are listed with their actual invocation counts recorded in the workspace MCP audit log. Click any tool to load it into the tester below.
            </p>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Total Recorded Tool Calls: <strong className="text-slate-200">{auditLogs.length}</strong>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {tools.map((tool) => {
            const usage = toolUsageMap.get(tool.name);
            const count = usage?.count ?? 0;
            const isSelected = selectedToolName === tool.name;

            return (
              <button
                key={tool.name}
                type="button"
                onClick={() => handleSelectToolTemplate(tool.name)}
                className={`text-left p-3 rounded-md border transition-colors flex flex-col justify-between gap-2 ${
                  isSelected
                    ? 'bg-[#5E6AD2]/12 border-[#5E6AD2]/45'
                    : 'bg-midnight-950 border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-100 truncate">
                      {tool.name}
                    </span>
                    {count > 0 ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                        <Activity className="w-2.5 h-2.5" />
                        Invoked {count}x
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-midnight-900 text-slate-500 border border-slate-800 shrink-0">
                        Registered · 0 calls
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                    {tool.description}
                  </p>
                </div>
                {usage?.lastUsedAt && (
                  <div className="text-[10px] font-mono text-slate-500">
                    Last invoked {formatRelativeTime(usage.lastUsedAt)}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 4: Interactive Tool Tester & Live Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Interactive MCP Tool Invoker */}
        <div className="lg:col-span-6 dr-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#838EEB]" />
              Interactive MCP Tool Tester ({tools.length} Tools)
            </h3>
          </div>

          <div>
            <label htmlFor="select-mcp-tool" className="block text-xs font-medium text-slate-300 mb-1">
              Select MCP Tool
            </label>
            <select
              id="select-mcp-tool"
              value={selectedToolName}
              onChange={(e) => handleSelectToolTemplate(e.target.value)}
              className="w-full dr-input font-mono py-2"
            >
              {tools.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name} — {t.description}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="mcp-tool-args" className="block text-xs font-medium text-slate-300 mb-1">
              JSON Tool Arguments (workspaceId injected automatically)
            </label>
            <textarea
              id="mcp-tool-args"
              rows={5}
              value={toolArgsJson}
              onChange={(e) => setToolArgsJson(e.target.value)}
              className="w-full dr-input font-mono p-3"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => callToolMutation.mutate()}
              disabled={callToolMutation.isPending}
              className="dr-btn-primary"
            >
              <Play className="w-3.5 h-3.5" />
              {callToolMutation.isPending ? 'Invoking Tool...' : 'Execute MCP Tool'}
            </button>
          </div>

          {lastToolOutput && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                MCP Tool Response Payload
              </div>
              <pre className="p-3 rounded-md bg-midnight-950 border border-slate-800 text-[11px] font-mono text-emerald-300 max-h-60 overflow-y-auto whitespace-pre-wrap">
                {lastToolOutput}
              </pre>
            </div>
          )}
        </div>

        {/* Right: Live MCP Audit Log */}
        <div className="lg:col-span-6 dr-surface p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              MCP Tool Invocation Audit Log ({auditLogs.length})
            </h3>
            <span className="text-[10px] font-mono text-slate-500">PERSISTED IN SQLITE</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70 max-h-[460px]">
            {auditLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No MCP tool invocations logged yet. Execute a tool on the left or run an agent with MCP enabled.
              </div>
            ) : (
              auditLogs.map((log) => {
                const rawLog = log as unknown as Record<string, unknown>;
                const isSuccess =
                  (log.responseStatus || (rawLog.status as string)) === 'success';
                const argsPayload = log.requestPayload || rawLog.arguments || {};
                const summary =
                  log.responseSummary || (rawLog.resultSummary as string) || '';

                return (
                  <div key={log.id} className="py-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#9BA4F2] flex items-center gap-1.5">
                        {isSuccess ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-400" />
                        )}
                        {log.toolName}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {formatRelativeTime(log.createdAt)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 font-mono truncate">
                      Args: {JSON.stringify(argsPayload)}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Result: {summary}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
