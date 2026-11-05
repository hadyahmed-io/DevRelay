import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bot,
  FolderGit2,
  KanbanSquare,
  FileLock2,
  MessageSquare,
  ArrowRightLeft,
  ShieldAlert,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { DemoBadge, formatRelativeTime } from '../components/ui/Badges';

export const ActivityPage: React.FC = () => {
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);

  const [projectFilter, setProjectFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [eventTypeFilter, setEventTypeFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const { data: activityData, isLoading } = useQuery({
    queryKey: [
      'activity',
      activeWorkspaceId,
      projectFilter,
      agentFilter,
      eventTypeFilter,
      fromDate,
      toDate,
    ],
    queryFn: () =>
      api.listActivity(activeWorkspaceId!, {
        projectId: projectFilter || undefined,
        agentId: agentFilter || undefined,
        eventType: eventTypeFilter || undefined,
        fromDate: fromDate ? new Date(fromDate).toISOString() : undefined,
        toDate: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
      }),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: projectsData } = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () => api.listProjects(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: agentsData } = useQuery({
    queryKey: ['agents', activeWorkspaceId],
    queryFn: () => api.listAgents(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const events = activityData?.events ?? [];
  const projects = projectsData?.projects ?? [];
  const agents = agentsData?.agents ?? [];

  const getEventIcon = (eventType: string) => {
    if (eventType === 'file.conflict') {
      return <ShieldAlert className="w-4 h-4 text-rose-400" />;
    }
    if (eventType.startsWith('file.')) {
      return <FileLock2 className="w-4 h-4 text-amber-400" />;
    }
    if (eventType.startsWith('agent.')) {
      return <Bot className="w-4 h-4 text-emerald-400" />;
    }
    if (eventType.startsWith('task.')) {
      return <KanbanSquare className="w-4 h-4 text-indigo-400" />;
    }
    if (eventType.startsWith('handoff.')) {
      return <ArrowRightLeft className="w-4 h-4 text-violet-400" />;
    }
    if (eventType.startsWith('message.')) {
      return <MessageSquare className="w-4 h-4 text-sky-400" />;
    }
    if (eventType.startsWith('project.')) {
      return <FolderGit2 className="w-4 h-4 text-indigo-400" />;
    }
    return <Activity className="w-4 h-4 text-slate-400" />;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">
          Activity Timeline & Audit History
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Chronological audit log of all agent registrations, heartbeats, task claims, file locks,
          conflicts, messages, and handoffs.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 bg-midnight-900 p-3.5 rounded-lg border border-slate-800/80">
        <select
          aria-label="Filter by Event Category"
          value={eventTypeFilter}
          onChange={(e) => setEventTypeFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Event Categories</option>
          <option value="agent.">Agent Events (Register, Heartbeat, Offline)</option>
          <option value="task.">Task Events (Create, Claim, Status, Comment)</option>
          <option value="file.">File Claim Events (Claim, Release, Conflict, Expire)</option>
          <option value="handoff.">Handoff Events (Submit, Acknowledge)</option>
          <option value="message.">Message Events</option>
          <option value="project.">Project Events</option>
          <option value="workspace.">Workspace Events</option>
        </select>

        <select
          aria-label="Filter Activity by Project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter Activity by Agent"
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Agents</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <span>From:</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="bg-midnight-950 border border-slate-800 rounded-md px-2 py-1 text-xs text-slate-200"
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <span>To:</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="bg-midnight-950 border border-slate-800 rounded-md px-2 py-1 text-xs text-slate-200"
          />
        </div>

        {(projectFilter || agentFilter || eventTypeFilter || fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setProjectFilter('');
              setAgentFilter('');
              setEventTypeFilter('');
              setFromDate('');
              setToDate('');
            }}
            className="text-xs text-indigo-400 hover:underline ml-auto"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Timeline List */}
      <div className="rounded-xl bg-midnight-900 border border-slate-800/80 p-5">
        {isLoading ? (
          <div className="py-10 text-center text-xs text-slate-400">Loading audit events...</div>
        ) : events.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            <Activity className="w-7 h-7 text-slate-500 mx-auto mb-2" />
            No activity events match the selected filters.
          </div>
        ) : (
          <div className="relative pl-6 border-l border-slate-800 space-y-4">
            {events.map((ev) => (
              <div key={ev.id} className="relative group">
                <div className="absolute -left-[33px] top-1 w-6 h-6 rounded-full bg-midnight-850 border border-slate-700 flex items-center justify-center">
                  {getEventIcon(ev.eventType)}
                </div>

                <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800/80 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-100">{ev.title}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-midnight-950 text-slate-400 border border-slate-800">
                        {ev.eventType}
                      </span>
                      {ev.isDemo && <DemoBadge />}
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      {new Date(ev.createdAt).toLocaleString()} ({formatRelativeTime(ev.createdAt)})
                    </span>
                  </div>

                  {ev.description && (
                    <p className="text-xs text-slate-300 leading-relaxed">{ev.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-1">
                    {ev.agentName && <span>Agent: {ev.agentName}</span>}
                    {ev.userName && <span>Developer: {ev.userName}</span>}
                    {ev.projectName && <span>Project: {ev.projectName}</span>}
                    {ev.taskTitle && <span>Task: {ev.taskTitle}</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
