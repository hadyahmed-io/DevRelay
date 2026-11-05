import React from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  KanbanSquare,
  AlertTriangle,
  FileLock2,
  CheckCircle2,
  Activity,
  Sparkles,
  FolderPlus,
  ArrowRight,
  Clock,
  ShieldAlert,
  Play,
  Terminal,
  Cpu,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import {
  AgentStatusBadge,
  DemoBadge,
  ExecutionStatusBadge,
  formatDuration,
  formatLeaseRemaining,
  formatRelativeTime,
  ProviderAuthBadge,
  ProviderBadge,
  TaskPriorityBadge,
  TaskStatusBadge,
} from '../components/ui/Badges';

export const DashboardPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const setWorkspaces = useAppStore((s) => s.setWorkspaces);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);
  const addToast = useAppStore((s) => s.addToast);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard', activeWorkspaceId],
    queryFn: () => api.getDashboard(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
    refetchInterval: 5000,
  });

  const loadDemoMutation = useMutation({
    mutationFn: () => api.loadDemoWorkspace(),
    onSuccess: (res) => {
      setWorkspaces(res.workspaces, res.workspace.id);
      queryClient.invalidateQueries();
      addToast({
        type: 'success',
        title: 'Demo Workspace Loaded',
        message: 'Switched to [DEMO] DevRelay Showcase Workspace.',
      });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-lg bg-midnight-900 border border-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-64 rounded-lg bg-midnight-900 border border-slate-800 animate-pulse" />
          <div className="h-64 rounded-lg bg-midnight-900 border border-slate-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Workspace Overview</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              DevRelay Desktop Control Center — Local Multi-Agent Orchestration Shell
            </p>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="dr-btn-primary"
          >
            Retry Dashboard Sync
          </button>
        </div>

        <div
          role="alert"
          className="dr-surface border-amber-500/35 p-5 flex items-start justify-between gap-4"
        >
          <div className="space-y-1">
            <div className="text-xs font-semibold text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Waiting for Local DevRelay Backend Service (127.0.0.1:3001)
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {error instanceof Error
                ? error.message
                : 'The desktop application shell is active. Once the local backend service responds on port 3001, workspace telemetry will populate automatically.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const {
    workspace,
    metrics,
    providers = [],
    recentExecutions = [],
    activeAgents,
    tasksInProgress,
    blockedTasks,
    activeClaims,
    recentlyCompletedTasks,
    recentActivity,
    coordinationIssues,
  } = data;

  const isEmptyWorkspace =
    metrics.totalProjects === 0 &&
    metrics.totalAgentsCount === 0 &&
    metrics.totalTasksCount === 0;

  return (
    <div className="space-y-6">
      {/* Page Title & Summary Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-100">Workspace Overview</h2>
            {workspace.isDemo && <DemoBadge />}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time coordination status across {metrics.totalProjects} project(s),{' '}
            {metrics.totalAgentsCount} registered agent(s), and {metrics.totalTasksCount} task(s).
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => openQuickRunModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-sm"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Launch Agent
          </button>
          <Link
            to="/projects"
            className="px-3 py-1.5 rounded-md bg-midnight-850 hover:bg-midnight-800 border border-slate-700/80 text-xs font-medium text-slate-200"
          >
            Manage Projects
          </Link>
          <Link
            to="/tasks"
            className="px-3 py-1.5 rounded-md bg-midnight-850 hover:bg-midnight-800 border border-slate-700/80 text-xs font-medium text-slate-200"
          >
            Open Task Board
          </Link>
        </div>
      </div>

      {/* First-Run Clean Empty State */}
      {isEmptyWorkspace && (
        <div className="p-6 rounded-xl bg-midnight-900 border border-indigo-500/30 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 mb-2">
              Clean Workspace Initialized
            </div>
            <h3 className="text-sm font-semibold text-slate-100">
              Ready to coordinate your projects and external coding agents
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              This workspace starts completely clean with zero fabricated activity. Create your first
              software project and provision an Agent API key, or load the clearly labeled Demo
              Workspace to inspect a populated multi-agent coordination environment.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/projects"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-midnight-800 hover:bg-midnight-750 border border-slate-700 text-xs font-medium text-slate-100"
            >
              <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
              Create First Project
            </Link>
            <button
              type="button"
              onClick={() => loadDemoMutation.mutate()}
              disabled={loadDemoMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {loadDemoMutation.isPending ? 'Loading Demo...' : 'Load Demo Workspace'}
            </button>
          </div>
        </div>
      )}

      {/* Compact Data-Dense Metric Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-3.5 rounded-lg bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active Agents</span>
            <Bot className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold text-slate-100 font-mono">
              {metrics.activeAgentsCount}
            </span>
            <span className="text-[11px] text-slate-500">/ {metrics.totalAgentsCount} registered</span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Tasks In Progress</span>
            <KanbanSquare className="w-3.5 h-3.5 text-indigo-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold text-slate-100 font-mono">
              {metrics.tasksInProgressCount}
            </span>
            <span className="text-[11px] text-slate-500">active execution</span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Blocked Tasks</span>
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold text-slate-100 font-mono">
              {metrics.blockedTasksCount}
            </span>
            <span className="text-[11px] text-slate-500">require attention</span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active File Claims</span>
            <FileLock2 className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold text-slate-100 font-mono">
              {metrics.activeFileClaimsCount}
            </span>
            <span className="text-[11px] text-slate-500">exclusive locks</span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Completed Work</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold text-slate-100 font-mono">
              {metrics.completedTasksCount}
            </span>
            <span className="text-[11px] text-slate-500">/ {metrics.totalTasksCount} tasks</span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Coordination Issues</span>
            <ShieldAlert className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold text-slate-100 font-mono">
              {coordinationIssues.length}
            </span>
            <span className="text-[11px] text-slate-500">detected alerts</span>
          </div>
        </div>
      </div>

      {/* Provider Availability & Recent CLI Executions Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Providers Readiness */}
        <section className="lg:col-span-5 rounded-lg bg-midnight-900 border border-slate-800/80 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-indigo-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Installed CLI Providers
              </h3>
            </div>
            <Link
              to="/providers"
              className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
            >
              Diagnostics <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 space-y-2.5 flex-1">
            {providers.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Inspecting local Windows CLI providers...
              </div>
            ) : (
              providers.map((prov) => (
                <div
                  key={prov.id}
                  className="p-3 rounded-md bg-midnight-850 border border-slate-800/80 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ProviderBadge providerId={prov.id} />
                      {prov.version && (
                        <span className="text-[10px] font-mono text-slate-400">
                          v{prov.version}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 truncate">
                      {prov.authDetails}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <ProviderAuthBadge
                      installed={prov.installed}
                      authStatus={prov.authStatus}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Active & Recent Executions */}
        <section className="lg:col-span-7 rounded-lg bg-midnight-900 border border-slate-800/80 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Live & Recent CLI Executions ({recentExecutions.length})
              </h3>
            </div>
            <Link
              to="/executions"
              className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
            >
              Execution Monitor <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 flex-1">
            {recentExecutions.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <div className="text-xs text-slate-400">
                  No CLI processes have been executed in this workspace yet.
                </div>
                <button
                  type="button"
                  onClick={() => openQuickRunModal()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs font-medium text-indigo-300"
                >
                  <Play className="w-3.5 h-3.5" />
                  Launch Real Agent Execution
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {recentExecutions.slice(0, 4).map((exec) => (
                  <Link
                    key={exec.id}
                    to={`/executions?executionId=${exec.id}`}
                    className="p-3 rounded-md bg-midnight-850 hover:bg-midnight-800 border border-slate-800/80 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <ExecutionStatusBadge status={exec.status} />
                        <ProviderBadge providerId={exec.providerId} />
                        <span className="text-xs font-medium text-slate-100 truncate">
                          {exec.taskTitle || exec.outputSummary || 'Direct Prompt Execution'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-1 truncate">
                        {exec.workingDirectory} · {exec.filesModified.length} file(s) modified
                      </div>
                    </div>
                    <div className="text-right font-mono text-[11px] text-slate-400 shrink-0">
                      <div>{formatDuration(exec.durationMs, exec.startedAt)}</div>
                      <div className="text-[10px] text-slate-500">
                        {formatRelativeTime(exec.createdAt)}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Current Coordination Issues Banner (if any) */}
      {coordinationIssues.length > 0 && (
        <section className="rounded-lg bg-midnight-900 border border-amber-500/30 overflow-hidden">
          <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
              <AlertTriangle className="w-4 h-4" />
              Current Coordination Issues ({coordinationIssues.length})
            </div>
            <Link to="/tasks" className="text-[11px] text-amber-300 hover:underline">
              Inspect Task Board →
            </Link>
          </div>
          <div className="divide-y divide-slate-800/70">
            {coordinationIssues.map((issue) => (
              <div
                key={issue.id}
                className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                      issue.severity === 'critical'
                        ? 'bg-rose-400'
                        : issue.severity === 'warning'
                        ? 'bg-amber-400'
                        : 'bg-indigo-400'
                    }`}
                  />
                  <div>
                    <span className="font-medium text-slate-100">{issue.title}</span>
                    <span className="text-slate-400 ml-2">{issue.description}</span>
                  </div>
                </div>
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-midnight-850 text-slate-400 border border-slate-800 shrink-0">
                  {issue.type.replace(/_/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main 2-Column Coordination Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Agents Panel */}
        <section className="rounded-lg bg-midnight-900 border border-slate-800/80 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-indigo-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Active Agents ({activeAgents.length})
              </h3>
            </div>
            <Link
              to="/agents"
              className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
            >
              Agent Registry <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 flex-1">
            {activeAgents.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No agents are currently online. Provision an agent on the{' '}
                <Link to="/agents" className="text-indigo-400 hover:underline">
                  Agents page
                </Link>{' '}
                or launch a task execution.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeAgents.map((agent) => (
                  <div
                    key={agent.id}
                    className="p-3 rounded-md bg-midnight-850 border border-slate-800/80 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {agent.displayName}
                        </span>
                        <ProviderBadge providerId={agent.providerId || agent.agentType} />
                        {agent.isDemo && <DemoBadge />}
                      </div>
                      <div className="text-xs text-slate-400 mt-1 truncate">
                        {agent.currentTaskTitle
                          ? `Working on: ${agent.currentTaskTitle}`
                          : agent.projectName
                          ? `Project: ${agent.projectName}`
                          : 'Standing by for task assignment'}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <AgentStatusBadge status={agent.status} />
                      <span className="text-[10px] font-mono text-slate-500">
                        Beat: {formatRelativeTime(agent.lastHeartbeatAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Active File Claims Panel */}
        <section className="rounded-lg bg-midnight-900 border border-slate-800/80 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileLock2 className="w-4 h-4 text-amber-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Active File Claims ({activeClaims.length})
              </h3>
            </div>
            <Link
              to="/file-claims"
              className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
            >
              Manage Locks <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 flex-1">
            {activeClaims.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No files are currently locked. Agents claim exclusive file ownership before editing.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeClaims.map((claim) => {
                  const lease = formatLeaseRemaining(claim.expiresAt);
                  return (
                    <div
                      key={claim.id}
                      className="p-3 rounded-md bg-midnight-850 border border-slate-800/80 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <code className="text-xs font-mono font-semibold text-amber-300 truncate">
                            {claim.filePath}
                          </code>
                          {claim.isDemo && <DemoBadge />}
                        </div>
                        <div className="text-xs text-slate-400 mt-1 truncate">
                          Owner: <span className="text-slate-200">{claim.agentName}</span>
                          {claim.projectName ? ` • ${claim.projectName}` : ''}
                          {claim.taskTitle ? ` • ${claim.taskTitle}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 text-[11px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded shrink-0">
                        <Clock className="w-3 h-3" />
                        {lease.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Tasks In Progress & Blocked Tasks */}
        <section className="rounded-lg bg-midnight-900 border border-slate-800/80 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KanbanSquare className="w-4 h-4 text-sky-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Active & Blocked Tasks ({tasksInProgress.length + blockedTasks.length})
              </h3>
            </div>
            <Link
              to="/tasks"
              className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
            >
              Task Board <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 flex-1 space-y-2.5">
            {tasksInProgress.length === 0 && blockedTasks.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No tasks currently in progress or blocked.
              </div>
            ) : (
              [...blockedTasks, ...tasksInProgress]
                .filter((t, idx, arr) => arr.findIndex((x) => x.id === t.id) === idx)
                .slice(0, 6)
                .map((task) => (
                  <div
                    key={task.id}
                    className="p-3 rounded-md bg-midnight-850 border border-slate-800/80 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-100 truncate">
                          {task.title}
                        </span>
                        {task.isDemo && <DemoBadge />}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                        <span>{task.projectName || 'Project'}</span>
                        <span>•</span>
                        <span>
                          {task.assignedAgentName
                            ? `Assigned: ${task.assignedAgentName}`
                            : 'Unassigned'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openQuickRunModal({
                            projectId: task.projectId,
                            taskId: task.id,
                            agentId: task.assignedAgentId,
                          })
                        }
                        className="p-1 rounded bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30"
                        title="Run Agent on Task"
                      >
                        <Play className="w-3 h-3" />
                      </button>
                      <TaskPriorityBadge priority={task.priority} />
                      <TaskStatusBadge status={task.status} />
                    </div>
                  </div>
                ))
            )}

            {recentlyCompletedTasks.length > 0 && (
              <div className="pt-3 mt-3 border-t border-slate-800/80">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Recently Completed ({recentlyCompletedTasks.length})
                </div>
                <div className="space-y-1.5">
                  {recentlyCompletedTasks.slice(0, 3).map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between text-xs text-slate-400 bg-midnight-950/60 px-2.5 py-1.5 rounded border border-slate-800/60"
                    >
                      <span className="truncate text-slate-300">{t.title}</span>
                      <span className="text-[10px] font-mono text-emerald-400 shrink-0 ml-2">
                        Completed
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Recent Activity Timeline */}
        <section className="rounded-lg bg-midnight-900 border border-slate-800/80 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-violet-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Recent Coordination Activity
              </h3>
            </div>
            <Link
              to="/activity"
              className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
            >
              Full Audit Log <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 flex-1">
            {recentActivity.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No coordination events recorded yet.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {recentActivity.slice(0, 10).map((ev) => (
                  <div
                    key={ev.id}
                    className="p-2.5 rounded bg-midnight-850/70 border border-slate-800/70 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-200">{ev.title}</span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {formatRelativeTime(ev.createdAt)}
                      </span>
                    </div>
                    {ev.description && (
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {ev.description}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
