import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  FileLock2,
  MessageSquare,
  ArrowRightLeft,
  Activity,
  Layers,
  AlertOctagon,
  KanbanSquare,
  Play,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import {
  formatRelativeTime,
  TaskPriorityBadge,
  TaskStatusBadge,
} from '../components/ui/Badges';
import { FileClaimsPage } from './FileClaimsPage';
import { MessagesPage } from './MessagesPage';
import { HandoffsPage } from './HandoffsPage';
import { ActivityPage } from './ActivityPage';

export const CoordinationPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);

  const activeTab =
    (searchParams.get('tab') as
      | 'overview'
      | 'claims'
      | 'messages'
      | 'handoffs'
      | 'activity') || 'overview';

  const { data: tasksData } = useQuery({
    queryKey: ['tasks', activeWorkspaceId],
    queryFn: () => api.listTasks(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
  });

  const { data: claimsData } = useQuery({
    queryKey: ['fileClaims', activeWorkspaceId, 'active'],
    queryFn: () => api.listFileClaims(activeWorkspaceId!, { status: 'active' }),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
  });

  const { data: messagesData } = useQuery({
    queryKey: ['messages', activeWorkspaceId],
    queryFn: () => api.listMessages(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
  });

  const { data: handoffsData } = useQuery({
    queryKey: ['handoffs', activeWorkspaceId],
    queryFn: () => api.listHandoffs(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
  });

  const { data: activityData } = useQuery({
    queryKey: ['activity', activeWorkspaceId],
    queryFn: () => api.listActivity(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && activeWorkspaceId !== 'ws_desktop_offline',
  });

  const tasks = tasksData?.tasks ?? [];
  const activeTasks = tasks.filter((t) =>
    ['In Progress', 'In Review', 'Ready'].includes(t.status)
  );
  const blockedTasks = tasks.filter((t) => t.status === 'Blocked');
  const activeClaims = claimsData?.claims ?? [];
  const messages = messagesData?.messages ?? [];
  const blockerMessages = messages.filter(
    (m) =>
      (m.messageType as string) === 'blocker' ||
      m.content.toLowerCase().includes('blocker')
  );
  const handoffs = handoffsData?.handoffs ?? [];
  const activities = activityData?.events ?? [];

  const tabs = [
    {
      id: 'overview' as const,
      label: 'Coordination Overview',
      icon: Layers,
    },
    {
      id: 'claims' as const,
      label: `File Claims (${activeClaims.length})`,
      icon: FileLock2,
    },
    {
      id: 'messages' as const,
      label: `Agent Messages (${messages.length})`,
      icon: MessageSquare,
    },
    {
      id: 'handoffs' as const,
      label: `Handoffs (${handoffs.length})`,
      icon: ArrowRightLeft,
    },
    {
      id: 'activity' as const,
      label: 'Activity History',
      icon: Activity,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#838EEB]" />
              Multi-Agent Coordination Hub
            </h1>
            <span className="px-2 py-0.5 rounded bg-midnight-850 border border-slate-800 text-[10px] font-mono text-slate-400">
              SHARED WORKSPACE STATE
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Synchronize active tasks, exclusive file claims, inter-agent messages, blockers, structured handoffs, and audit history.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openQuickRunModal()}
          className="dr-btn-primary shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          Launch Coordinated Agent
        </button>
      </div>

      {/* Coordination Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Active Tasks
          </div>
          <div className="text-lg font-mono font-semibold text-slate-100 mt-1">
            {activeTasks.length}
          </div>
        </div>
        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Active Blockers
          </div>
          <div
            className={`text-lg font-mono font-semibold mt-1 ${
              blockedTasks.length + blockerMessages.length > 0
                ? 'text-rose-400'
                : 'text-emerald-400'
            }`}
          >
            {blockedTasks.length + blockerMessages.length}
          </div>
        </div>
        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Active File Claims
          </div>
          <div className="text-lg font-mono font-semibold text-amber-300 mt-1">
            {activeClaims.length}
          </div>
        </div>
        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Agent Messages
          </div>
          <div className="text-lg font-mono font-semibold text-[#838EEB] mt-1">
            {messages.length}
          </div>
        </div>
        <div className="dr-surface p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Task Handoffs
          </div>
          <div className="text-lg font-mono font-semibold text-emerald-400 mt-1">
            {handoffs.length}
          </div>
        </div>
      </div>

      {/* Unified Sub-Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSearchParams({ tab: tab.id })}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-[#5E6AD2]/20 text-slate-100 border border-[#5E6AD2]/40 shadow-sm'
                    : 'bg-midnight-900 text-slate-400 hover:text-slate-200 border border-slate-800/80'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Active Tasks & Blockers */}
          <div className="lg:col-span-6 space-y-5">
            {/* Blockers Panel */}
            <div className="dr-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <AlertOctagon className="w-3.5 h-3.5 text-rose-400" />
                  Blockers & Escalations ({blockedTasks.length + blockerMessages.length})
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/tasks')}
                  className="text-[11px] text-[#838EEB] hover:text-indigo-300"
                >
                  Open Task Board →
                </button>
              </div>

              {blockedTasks.length === 0 && blockerMessages.length === 0 ? (
                <div className="p-4 rounded-md bg-midnight-950 border border-slate-800/80 text-xs text-slate-400">
                  Zero blocked tasks or blocker escalations across the workspace.
                </div>
              ) : (
                <div className="space-y-2">
                  {blockedTasks.map((task) => (
                    <div
                      key={task.id}
                      className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-rose-200">{task.title}</span>
                        <TaskPriorityBadge priority={task.priority} />
                      </div>
                      <div className="text-[11px] text-rose-200/80">
                        Owner: {task.assignedAgentName || task.createdByUserName || 'Unassigned'} · Project: {task.projectName || '—'}
                      </div>
                    </div>
                  ))}
                  {blockerMessages.slice(0, 4).map((msg) => (
                    <div
                      key={msg.id}
                      className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-amber-200">
                          {msg.senderAgentName || msg.senderUserName || 'Agent'} reported blocker
                        </span>
                        <span className="font-mono text-slate-400">
                          {formatRelativeTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 line-clamp-2">{msg.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active Coordinated Tasks */}
            <div className="dr-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <KanbanSquare className="w-3.5 h-3.5 text-[#838EEB]" />
                  Active Tasks ({activeTasks.length})
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/tasks')}
                  className="text-[11px] text-[#838EEB] hover:text-indigo-300"
                >
                  View All Tasks →
                </button>
              </div>

              {activeTasks.length === 0 ? (
                <div className="p-4 rounded-md bg-midnight-950 border border-slate-800/80 text-xs text-slate-400">
                  No tasks currently in Ready, In Progress, or In Review state.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70">
                  {activeTasks.slice(0, 6).map((task) => (
                    <div key={task.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {task.title}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {task.assignedAgentName || 'Unassigned'} · {task.projectName || 'Project'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <TaskStatusBadge status={task.status} />
                        <TaskPriorityBadge priority={task.priority} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active File Claims */}
            <div className="dr-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <FileLock2 className="w-3.5 h-3.5 text-amber-400" />
                  Active Exclusive File Claims ({activeClaims.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setSearchParams({ tab: 'claims' })}
                  className="text-[11px] text-[#838EEB] hover:text-indigo-300"
                >
                  Manage Locks →
                </button>
              </div>

              {activeClaims.length === 0 ? (
                <div className="p-4 rounded-md bg-midnight-950 border border-slate-800/80 text-xs text-slate-400">
                  No files are currently locked by agents.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeClaims.slice(0, 6).map((claim) => (
                    <div
                      key={claim.id}
                      className="p-2.5 rounded-md bg-midnight-950 border border-slate-800/80 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-amber-300 truncate">{claim.filePath}</div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          Claimed by <strong className="text-slate-200">{claim.agentName}</strong> ·{' '}
                          {claim.reason || 'Active edit'}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {formatRelativeTime(claim.claimedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Messages, Handoffs & Activity History */}
          <div className="lg:col-span-6 space-y-5">
            {/* Agent Messages */}
            <div className="dr-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-[#838EEB]" />
                  Recent Agent Messages ({messages.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setSearchParams({ tab: 'messages' })}
                  className="text-[11px] text-[#838EEB] hover:text-indigo-300"
                >
                  Open Message Bus →
                </button>
              </div>

              {messages.length === 0 ? (
                <div className="p-4 rounded-md bg-midnight-950 border border-slate-800/80 text-xs text-slate-400">
                  No agent messages recorded yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {messages.slice(0, 5).map((msg) => (
                    <div
                      key={msg.id}
                      className="p-3 rounded-md bg-midnight-950 border border-slate-800/80 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-200">
                          {msg.senderAgentName || msg.senderUserName || 'System'}
                          {msg.recipientAgentName ? ` → ${msg.recipientAgentName}` : ''}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatRelativeTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="text-slate-300 line-clamp-2 leading-relaxed">{msg.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Structured Handoffs */}
            <div className="dr-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
                  Structured Handoff Packets ({handoffs.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setSearchParams({ tab: 'handoffs' })}
                  className="text-[11px] text-[#838EEB] hover:text-indigo-300"
                >
                  Inspect Handoffs →
                </button>
              </div>

              {handoffs.length === 0 ? (
                <div className="p-4 rounded-md bg-midnight-950 border border-slate-800/80 text-xs text-slate-400">
                  No structured handoff packets recorded yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {handoffs.slice(0, 4).map((h) => (
                    <div
                      key={h.id}
                      className="p-3 rounded-md bg-midnight-950 border border-slate-800/80 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-emerald-300">
                          {h.fromAgentName || 'Agent'} →{' '}
                          {h.toAgentName || 'Next Available Agent'}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatRelativeTime(h.createdAt)}
                        </span>
                      </div>
                      <div className="text-slate-200 font-medium">{h.summary}</div>
                      {h.taskTitle && (
                        <div className="text-[11px] text-slate-400">Task: {h.taskTitle}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Activity History */}
            <div className="dr-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-sky-400" />
                  Recent Activity History ({activities.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setSearchParams({ tab: 'activity' })}
                  className="text-[11px] text-[#838EEB] hover:text-indigo-300"
                >
                  Full Timeline →
                </button>
              </div>

              {activities.length === 0 ? (
                <div className="p-4 rounded-md bg-midnight-950 border border-slate-800/80 text-xs text-slate-400">
                  No activity events logged yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70">
                  {activities.slice(0, 5).map((ev) => (
                    <div key={ev.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <span className="text-slate-200 truncate">{ev.title || ev.description}</span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {formatRelativeTime(ev.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'claims' && <FileClaimsPage />}
      {activeTab === 'messages' && <MessagesPage />}
      {activeTab === 'handoffs' && <HandoffsPage />}
      {activeTab === 'activity' && <ActivityPage />}
    </div>
  );
};
