import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Terminal,
  Play,
  Square,
  Copy,
  Check,
  Search,
  PauseCircle,
  PlayCircle,
  FolderOpen,
  FileCode2,
  Cpu,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Layers,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import {
  ExecutionStatusBadge,
  formatDateTime,
  formatDuration,
  formatRelativeTime,
  ProviderBadge,
} from '../components/ui/Badges';

export const ExecutionsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);
  const addToast = useAppStore((s) => s.addToast);

  const [statusFilter, setStatusFilter] = useState<string>('');
  const [streamFilter, setStreamFilter] = useState<
    'all' | 'process' | 'stdout' | 'stderr' | 'structured' | 'system'
  >('all');
  const [logSearch, setLogSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'terminal' | 'files' | 'context'>('terminal');
  const [, setTick] = useState(0);

  const terminalBottomRef = useRef<HTMLDivElement | null>(null);

  const { data: executionsData, isLoading } = useQuery({
    queryKey: ['executions', activeWorkspaceId, statusFilter],
    queryFn: () =>
      api.listExecutions(activeWorkspaceId!, {
        status: statusFilter || undefined,
        limit: 60,
      }),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
    refetchInterval: 2500,
  });

  const executions = executionsData?.executions ?? [];
  const requestedExecId = searchParams.get('executionId');
  const selectedExecutionId =
    executions.find((e) => e.id === requestedExecId)?.id ?? executions[0]?.id ?? null;

  const { data: executionDetail } = useQuery({
    queryKey: ['execution', activeWorkspaceId, selectedExecutionId],
    queryFn: () => api.getExecution(activeWorkspaceId!, selectedExecutionId!),
    enabled:
      Boolean(activeWorkspaceId && selectedExecutionId) &&
      activeWorkspaceId !== 'ws_desktop_offline',
    refetchInterval: (query) => {
      const status = query.state.data?.execution?.status;
      return status && ['queued', 'starting', 'running'].includes(status) ? 1000 : false;
    },
  });

  const selectedExecution =
    executionDetail?.execution ??
    executions.find((e) => e.id === selectedExecutionId) ??
    null;
  const events = executionDetail?.events ?? [];

  const isRunning = Boolean(
    selectedExecution && ['queued', 'starting', 'running'].includes(selectedExecution.status)
  );

  // Live timer tick while an execution is running
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => setTick((t) => t + 1), 500);
    return () => clearInterval(timer);
  }, [isRunning]);

  // Auto-scroll terminal log when new events arrive
  useEffect(() => {
    if (autoScroll && activeTab === 'terminal') {
      terminalBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [events.length, autoScroll, activeTab]);

  const cancelMutation = useMutation({
    mutationFn: (executionId: string) => api.cancelExecution(activeWorkspaceId!, executionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['executions', activeWorkspaceId] });
      queryClient.invalidateQueries({
        queryKey: ['execution', activeWorkspaceId, selectedExecutionId],
      });
      addToast({
        type: 'warning',
        title: 'Execution Cancelled',
        message: 'Terminated CLI process tree via taskkill /PID /T /F.',
      });
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'Cancel Failed',
        message: err.message,
      });
    },
  });

  const normalizedEvents = useMemo(() => {
    return events.map((ev) => {
      const raw = ev as unknown as Record<string, unknown>;
      const content =
        typeof ev.content === 'string'
          ? ev.content
          : typeof raw.line === 'string'
          ? raw.line
          : '';
      const isSystem = ev.stream === 'system' || raw.source === 'system';
      return {
        ...ev,
        content,
        origin: isSystem ? ('system' as const) : ('process' as const),
      };
    });
  }, [events]);

  const processEventCount = useMemo(
    () => normalizedEvents.filter((e) => e.origin === 'process').length,
    [normalizedEvents]
  );
  const systemEventCount = useMemo(
    () => normalizedEvents.filter((e) => e.origin === 'system').length,
    [normalizedEvents]
  );
  const stderrEventCount = useMemo(
    () => normalizedEvents.filter((e) => e.stream === 'stderr').length,
    [normalizedEvents]
  );

  const filteredEvents = useMemo(() => {
    return normalizedEvents.filter((ev) => {
      if (streamFilter === 'process' && ev.origin !== 'process') return false;
      if (
        streamFilter !== 'all' &&
        streamFilter !== 'process' &&
        ev.stream !== streamFilter
      ) {
        return false;
      }
      if (logSearch.trim()) {
        const q = logSearch.toLowerCase();
        return (
          ev.content.toLowerCase().includes(q) ||
          (ev.eventType || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [normalizedEvents, streamFilter, logSearch]);

  const handleCopyLogs = async () => {
    const text = filteredEvents
      .map(
        (e) =>
          `[${new Date(e.createdAt).toLocaleTimeString()}] [${
            e.origin === 'system' ? 'DEVRELAY-SYSTEM' : `PROCESS-${e.stream.toUpperCase()}`
          }] ${e.content}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const filesModified = Array.isArray(selectedExecution?.filesModified)
    ? selectedExecution.filesModified
    : [];
  const cmdArgs = Array.isArray(selectedExecution?.args) ? selectedExecution.args : [];
  const execPerms = (selectedExecution?.permissions || {}) as {
    mode?: string;
    model?: string;
    sandbox?: boolean;
    timeoutSeconds?: number;
  };
  const outputSummary =
    selectedExecution?.outputSummary ||
    ((selectedExecution as unknown as Record<string, unknown>)?.resultSummary as string) ||
    '';
  const promptSnapshot =
    selectedExecution?.promptSnapshot ||
    ((selectedExecution as unknown as Record<string, unknown>)?.promptContext as string) ||
    '';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#838EEB]" />
              Execution Monitor & Process Stream
            </h1>
            <span className="px-2 py-0.5 rounded bg-midnight-850 border border-slate-800 text-[10px] font-mono text-slate-400">
              REAL CHILD-PROCESS TELEMETRY
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Monitor live CLI executions, inspect separated process stdout/stderr vs. DevRelay lifecycle events, and verify workspace file modifications.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <select
            aria-label="Filter executions by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="dr-input"
          >
            <option value="">All Statuses</option>
            <option value="running">Running</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
            <option value="timed_out">Timed Out</option>
          </select>

          <button
            type="button"
            onClick={() => openQuickRunModal()}
            className="dr-btn-primary"
          >
            <Play className="w-3.5 h-3.5" />
            Launch Agent Execution
          </button>
        </div>
      </div>

      {/* Split Pane Monitor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[650px]">
        {/* Left Sidebar: Execution History List */}
        <div className="lg:col-span-4 dr-surface flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between bg-midnight-950/40">
            <span className="text-xs font-semibold text-slate-200">
              Execution History ({executions.length})
            </span>
            <button
              type="button"
              onClick={() =>
                queryClient.invalidateQueries({ queryKey: ['executions', activeWorkspaceId] })
              }
              className="p-1 rounded hover:bg-midnight-800 text-slate-400 hover:text-slate-200"
              title="Refresh executions"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70 max-h-[610px]">
            {isLoading ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Loading execution history...
              </div>
            ) : executions.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <Terminal className="w-8 h-8 text-slate-600 mx-auto" />
                <div className="text-xs font-medium text-slate-300">
                  No agent executions recorded yet
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Launch Google Antigravity CLI or OpenAI Codex CLI on any task or project to stream live process output.
                </p>
                <button
                  type="button"
                  onClick={() => openQuickRunModal()}
                  className="dr-btn-primary"
                >
                  <Play className="w-3.5 h-3.5" />
                  Launch First Execution
                </button>
              </div>
            ) : (
              executions.map((exec) => {
                const isSelected = exec.id === selectedExecutionId;
                const summaryText =
                  exec.taskTitle ||
                  exec.outputSummary ||
                  ((exec as unknown as Record<string, unknown>).resultSummary as string) ||
                  'Ad-hoc CLI Execution';

                return (
                  <button
                    key={exec.id}
                    type="button"
                    onClick={() => setSearchParams({ executionId: exec.id })}
                    className={`w-full text-left p-3.5 transition-colors ${
                      isSelected
                        ? 'bg-[#5E6AD2]/12 border-l-2 border-l-[#5E6AD2]'
                        : 'hover:bg-midnight-850/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <ExecutionStatusBadge status={exec.status} />
                      <span className="text-[11px] font-mono text-slate-400">
                        {formatDuration(exec.durationMs, exec.startedAt)}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-slate-100 line-clamp-1">
                      {summaryText}
                    </div>

                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <ProviderBadge providerId={exec.providerId} />
                      {exec.projectName && (
                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-midnight-950 border border-slate-800 text-slate-400 truncate max-w-[130px]">
                          {exec.projectName}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between mt-2 text-[10px] font-mono text-slate-500">
                      <span>
                        {exec.pid ? `PID ${exec.pid}` : 'No PID'} ·{' '}
                        {exec.exitCode !== null ? `Exit ${exec.exitCode}` : exec.status}
                      </span>
                      <span>{formatRelativeTime(exec.createdAt)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Main Console & Details */}
        <div className="lg:col-span-8 dr-surface flex flex-col overflow-hidden">
          {!selectedExecution ? (
            <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
              <Terminal className="w-10 h-10 text-slate-600 mb-3" />
              <div className="text-sm font-semibold text-slate-200">
                Select an execution to inspect live process logs
              </div>
              <p className="text-xs text-slate-400 mt-1 max-w-md leading-relaxed">
                Every process spawned by the DevRelay Local Agent Runner streams raw stdout, stderr, and structured JSON telemetry here alongside separated lifecycle events.
              </p>
            </div>
          ) : (
            <>
              {/* Execution Metadata Header */}
              <div className="p-4 border-b border-slate-800/80 bg-midnight-950/50 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <ExecutionStatusBadge status={selectedExecution.status} />
                      <ProviderBadge providerId={selectedExecution.providerId} />
                      {execPerms.mode && (
                        <span className="px-2 py-0.5 rounded bg-midnight-900 border border-slate-800 text-[11px] font-mono text-slate-300">
                          Mode: {execPerms.mode}
                        </span>
                      )}
                      {execPerms.model && (
                        <span className="px-2 py-0.5 rounded bg-midnight-900 border border-slate-800 text-[11px] font-mono text-[#9BA4F2]">
                          Model: {execPerms.model}
                        </span>
                      )}
                      {selectedExecution.agentName && (
                        <span className="px-2 py-0.5 rounded bg-midnight-900 border border-slate-800 text-[11px] text-slate-300">
                          Agent: {selectedExecution.agentName}
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-500">
                        {selectedExecution.id}
                      </span>
                    </div>
                    <h2 className="text-sm font-semibold text-slate-100 mt-2">
                      {selectedExecution.taskTitle || 'Direct Provider Prompt Execution'}
                    </h2>
                    <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                      {selectedExecution.projectName && (
                        <span>
                          Project: <strong className="text-slate-200">{selectedExecution.projectName}</strong>
                        </span>
                      )}
                      {selectedExecution.startedAt && (
                        <>
                          <span>·</span>
                          <span>Started: {formatDateTime(selectedExecution.startedAt)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isRunning && (
                      <button
                        type="button"
                        onClick={() => cancelMutation.mutate(selectedExecution.id)}
                        disabled={cancelMutation.isPending}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-xs font-semibold transition-colors"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        {cancelMutation.isPending ? 'Stopping...' : 'Stop Execution'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        api.openInExplorer(selectedExecution.workingDirectory).catch(() => {})
                      }
                      className="dr-btn-secondary"
                      title="Open working directory in Windows Explorer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#838EEB]" />
                      Open Folder
                    </button>
                  </div>
                </div>

                {/* Telemetry Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                  <div className="px-3 py-2 rounded-md bg-midnight-900 border border-slate-800/90">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Cpu className="w-3 h-3 text-[#838EEB]" /> Process PID / Exit
                    </div>
                    <div className="text-xs font-mono font-semibold text-slate-100 mt-0.5">
                      PID: {selectedExecution.pid ?? '—'} · Exit:{' '}
                      {selectedExecution.exitCode !== null ? selectedExecution.exitCode : 'Running'}
                    </div>
                  </div>

                  <div className="px-3 py-2 rounded-md bg-midnight-900 border border-slate-800/90">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-sky-400" /> Elapsed Duration
                    </div>
                    <div className="text-xs font-mono font-semibold text-slate-100 mt-0.5">
                      {formatDuration(selectedExecution.durationMs, selectedExecution.startedAt)}
                    </div>
                  </div>

                  <div className="px-3 py-2 rounded-md bg-midnight-900 border border-slate-800/90">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <FileCode2 className="w-3 h-3 text-emerald-400" /> Verified Modified Files
                    </div>
                    <div className="text-xs font-mono font-semibold text-slate-100 mt-0.5">
                      {filesModified.length} file(s) changed on disk
                    </div>
                  </div>

                  <div className="px-3 py-2 rounded-md bg-midnight-900 border border-slate-800/90">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Layers className="w-3 h-3 text-violet-400" /> Working Directory
                    </div>
                    <div
                      className="text-xs font-mono text-slate-200 mt-0.5 truncate"
                      title={selectedExecution.workingDirectory}
                    >
                      {selectedExecution.workingDirectory}
                    </div>
                  </div>
                </div>

                {selectedExecution.errorMessage && (
                  <div className="p-2.5 rounded-md bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-200">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div className="font-mono text-[11px] break-all">
                      {selectedExecution.errorMessage}
                    </div>
                  </div>
                )}
              </div>

              {/* Sub-Navigation Tabs & Terminal Controls */}
              <div className="px-4 py-2 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-midnight-900">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('terminal')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === 'terminal'
                        ? 'bg-[#5E6AD2]/20 text-slate-100 border border-[#5E6AD2]/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Terminal Stream ({normalizedEvents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('files')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === 'files'
                        ? 'bg-[#5E6AD2]/20 text-slate-100 border border-[#5E6AD2]/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Modified Files & Summary ({filesModified.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('context')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      activeTab === 'context'
                        ? 'bg-[#5E6AD2]/20 text-slate-100 border border-[#5E6AD2]/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Command & Injected Context
                  </button>
                </div>

                {activeTab === 'terminal' && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={logSearch}
                        onChange={(e) => setLogSearch(e.target.value)}
                        placeholder="Search stream..."
                        className="bg-midnight-950 border border-slate-800 rounded-md pl-7 pr-2.5 py-1 text-xs text-slate-200 w-36 focus:outline-none focus:border-[#5E6AD2]"
                      />
                    </div>

                    <select
                      aria-label="Filter log stream"
                      value={streamFilter}
                      onChange={(e) =>
                        setStreamFilter(
                          e.target.value as
                            | 'all'
                            | 'process'
                            | 'stdout'
                            | 'stderr'
                            | 'structured'
                            | 'system'
                        )
                      }
                      className="bg-midnight-950 border border-slate-800 rounded-md px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="all">All Events ({normalizedEvents.length})</option>
                      <option value="process">Process Output Only ({processEventCount})</option>
                      <option value="stdout">Process stdout</option>
                      <option value="stderr">Process stderr ({stderrEventCount})</option>
                      <option value="structured">Structured JSON</option>
                      <option value="system">DevRelay Lifecycle ({systemEventCount})</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => setAutoScroll((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs border ${
                        autoScroll
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          : 'bg-midnight-850 text-slate-400 border-slate-800'
                      }`}
                      title="Toggle auto-scroll"
                    >
                      {autoScroll ? (
                        <PlayCircle className="w-3.5 h-3.5" />
                      ) : (
                        <PauseCircle className="w-3.5 h-3.5" />
                      )}
                      <span>Auto-scroll</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyLogs}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-midnight-850 hover:bg-midnight-800 text-slate-200 text-xs border border-slate-700/80"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Stream Origin Legend Bar (Phase 3 Requirement: Distinguish Process Output vs App Lifecycle Events) */}
              {activeTab === 'terminal' && (
                <div className="px-4 py-1.5 border-b border-slate-800/70 bg-midnight-950/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-3">
                    <span className="text-slate-400 flex items-center gap-1">
                      <SlidersHorizontal className="w-3 h-3 text-slate-500" />
                      Stream Source Legend:
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-mono text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      PROCESS · STDOUT/JSON ({processEventCount})
                    </span>
                    <span className="inline-flex items-center gap-1 text-rose-300 font-mono text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                      PROCESS · STDERR ({stderrEventCount})
                    </span>
                    <span className="inline-flex items-center gap-1 text-amber-300 font-mono text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                      DEVRELAY · LIFECYCLE ({systemEventCount})
                    </span>
                  </div>
                </div>
              )}

              {/* Tab Content */}
              {activeTab === 'terminal' && (
                <div className="terminal-viewport flex-1 bg-[#090B10] p-4 font-mono text-xs overflow-y-auto max-h-[450px] space-y-1.5">
                  {filteredEvents.length === 0 ? (
                    <div className="text-slate-500 py-8 text-center">
                      {isRunning
                        ? 'Waiting for child-process stdout/stderr stream frames...'
                        : 'No log lines match the current filter.'}
                    </div>
                  ) : (
                    filteredEvents.map((ev) => {
                      const isSystem = ev.origin === 'system';
                      const badgeColor = isSystem
                        ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                        : ev.stream === 'stderr'
                        ? 'text-rose-300 bg-rose-500/15 border-rose-500/35'
                        : ev.stream === 'structured'
                        ? 'text-[#9BA4F2] bg-[#5E6AD2]/15 border-[#5E6AD2]/35'
                        : 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25';

                      const badgeLabel = isSystem
                        ? 'DEVRELAY · SYSTEM'
                        : ev.stream === 'structured'
                        ? `PROCESS · ${ev.eventType || 'JSON'}`
                        : `PROCESS · ${ev.stream.toUpperCase()}`;

                      return (
                        <div
                          key={ev.id}
                          className={`flex items-start gap-2.5 leading-relaxed px-2 py-1 rounded ${
                            isSystem
                              ? 'bg-amber-500/[0.03] border-l-2 border-l-amber-500/40'
                              : 'hover:bg-white/[0.02]'
                          }`}
                        >
                          <span className="text-[10px] text-slate-500 shrink-0 select-none pt-0.5">
                            {new Date(ev.createdAt).toLocaleTimeString()}
                          </span>
                          <span
                            className={`px-1.5 py-0 rounded text-[10px] border shrink-0 uppercase ${badgeColor}`}
                          >
                            {badgeLabel}
                          </span>
                          <span
                            className={`whitespace-pre-wrap break-all ${
                              isSystem ? 'text-slate-300 italic' : 'text-slate-100'
                            }`}
                          >
                            {ev.content}
                          </span>
                        </div>
                      );
                    })
                  )}
                  <div ref={terminalBottomRef} />
                </div>
              )}

              {activeTab === 'files' && (
                <div className="flex-1 p-5 overflow-y-auto space-y-4">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                      Execution Result Summary
                    </h3>
                    <div className="p-3.5 rounded-md bg-midnight-950 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed font-mono">
                      {outputSummary || 'No output summary captured yet.'}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                      Verified Workspace Files Modified on Disk ({filesModified.length})
                    </h3>
                    {filesModified.length === 0 ? (
                      <div className="p-4 rounded-md bg-midnight-950 border border-slate-800 text-xs text-slate-400">
                        No file modifications detected in the working directory during this execution.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {filesModified.map((filePath) => (
                          <div
                            key={filePath}
                            className="flex items-center justify-between px-3 py-2 rounded-md bg-midnight-950 border border-slate-800 text-xs font-mono text-emerald-300"
                          >
                            <span className="flex items-center gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              {filePath}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              Verified via fs snapshot diff
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'context' && (
                <div className="flex-1 p-5 overflow-y-auto space-y-4">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Spawned CLI Command (shell: false)
                    </h3>
                    <pre className="p-3 rounded-md bg-midnight-950 border border-slate-800 text-xs font-mono text-[#9BA4F2] overflow-x-auto">
                      {selectedExecution.command} {cmdArgs.join(' ')}
                    </pre>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Full Injected Prompt & Multi-Agent Coordination Context
                    </h3>
                    <pre className="p-3.5 rounded-md bg-midnight-950 border border-slate-800 text-xs font-mono text-slate-300 whitespace-pre-wrap max-h-80 overflow-y-auto">
                      {promptSnapshot}
                    </pre>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
