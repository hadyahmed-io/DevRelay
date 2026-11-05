import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Bot, FileLock2, ArrowRightLeft, KanbanSquare } from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { TASK_STATUSES } from '../types';
import { AgentStatusBadge } from '../components/ui/Badges';

export const AnalyticsPage: React.FC = () => {
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);

  const { data: dashboardData } = useQuery({
    queryKey: ['dashboard', activeWorkspaceId],
    queryFn: () => api.getDashboard(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: agentsData } = useQuery({
    queryKey: ['agents', activeWorkspaceId],
    queryFn: () => api.listAgents(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: tasksData } = useQuery({
    queryKey: ['tasks', activeWorkspaceId],
    queryFn: () => api.listTasks(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: claimsData } = useQuery({
    queryKey: ['file-claims', activeWorkspaceId, 'all'],
    queryFn: () => api.listFileClaims(activeWorkspaceId!, { status: 'all' }),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: handoffsData } = useQuery({
    queryKey: ['handoffs', activeWorkspaceId],
    queryFn: () => api.listHandoffs(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const agents = agentsData?.agents ?? [];
  const tasks = tasksData?.tasks ?? [];
  const claims = claimsData?.claims ?? [];
  const handoffs = handoffsData?.handoffs ?? [];

  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === 'Completed').length;
  const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const activeClaimsCount = claims.filter((c) => c.status === 'active').length;
  const releasedClaimsCount = claims.filter((c) => c.status === 'released').length;
  const expiredClaimsCount = claims.filter((c) => c.status === 'expired').length;

  const ackedHandoffsCount = handoffs.filter((h) => h.status === 'acknowledged').length;
  const pendingHandoffsCount = handoffs.filter((h) => h.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">
          Workspace Coordination Analytics
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Live operational telemetry derived directly from workspace tasks, agents, file locks, and
          handoffs.
        </p>
      </div>

      {/* Top Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Task Completion Rate</span>
            <KanbanSquare className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono text-slate-100">
              {completionRate}%
            </span>
            <span className="text-xs text-slate-400">
              ({completedTasks} of {totalTasks} tasks)
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>File Lock Lifecycle</span>
            <FileLock2 className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono text-slate-100">{claims.length}</span>
            <span className="text-xs text-slate-400">
              ({activeClaimsCount} active, {releasedClaimsCount} released, {expiredClaimsCount}{' '}
              expired)
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Handoff Resolution</span>
            <ArrowRightLeft className="w-4 h-4 text-violet-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono text-slate-100">
              {handoffs.length}
            </span>
            <span className="text-xs text-slate-400">
              ({ackedHandoffsCount} acked, {pendingHandoffsCount} pending)
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-midnight-900 border border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Agent Fleet Availability</span>
            <Bot className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono text-slate-100">
              {dashboardData?.metrics.activeAgentsCount ?? 0}
            </span>
            <span className="text-xs text-slate-400">online of {agents.length} registered</span>
          </div>
        </div>
      </div>

      {/* Breakdown Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Task Status Breakdown */}
        <section className="rounded-xl bg-midnight-900 border border-slate-800/80 p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-3">
            <BarChart3 className="w-4 h-4 text-indigo-400" />
            Task Status Distribution
          </div>

          <div className="space-y-3">
            {TASK_STATUSES.map((st) => {
              const count = tasks.filter((t) => t.status === st).length;
              const pct = totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0;
              return (
                <div key={st} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">{st}</span>
                    <span className="font-mono text-slate-400">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-midnight-950 overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-indigo-500 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Agent Workload Matrix */}
        <section className="rounded-xl bg-midnight-900 border border-slate-800/80 p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-3">
            <Bot className="w-4 h-4 text-emerald-400" />
            Agent Workload & Lock Allocation
          </div>

          {agents.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No agents registered in this workspace.
            </div>
          ) : (
            <div className="space-y-2.5">
              {agents.map((agent) => {
                const agentTasks = tasks.filter((t) => t.assignedAgentId === agent.id);
                const agentCompleted = agentTasks.filter((t) => t.status === 'Completed').length;
                const agentHandoffs = handoffs.filter((h) => h.fromAgentId === agent.id).length;

                return (
                  <div
                    key={agent.id}
                    className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-100">
                        {agent.displayName}
                      </span>
                      <AgentStatusBadge status={agent.status} />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[11px] font-mono text-slate-400 pt-1">
                      <div>
                        Assigned Tasks: <span className="text-slate-200">{agentTasks.length}</span>{' '}
                        ({agentCompleted} done)
                      </div>
                      <div>
                        Active Locks:{' '}
                        <span className="text-amber-300">{agent.activeClaimsCount}</span>
                      </div>
                      <div>
                        Handoffs Sent: <span className="text-indigo-300">{agentHandoffs}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
