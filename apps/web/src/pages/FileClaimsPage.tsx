import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileLock2,
  Plus,
  RefreshCw,
  Unlock,
  AlertTriangle,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api, ApiClientError } from '../services/api';
import {
  DemoBadge,
  formatLeaseRemaining,
  formatRelativeTime,
} from '../components/ui/Badges';

export const FileClaimsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const addToast = useAppStore((s) => s.addToast);

  const [tab, setTab] = useState<'active' | 'history' | 'all'>('active');
  const [projectFilter, setProjectFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [showClaimForm, setShowClaimForm] = useState(false);

  // Claim Form State
  const [projectId, setProjectId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [filePath, setFilePath] = useState('src/api/users.ts');
  const [reason, setReason] = useState('');
  const [leaseSeconds, setLeaseSeconds] = useState(1800);

  // Conflict Error Details State (shown prominently when a claim is rejected due to conflict)
  const [conflictAlert, setConflictAlert] = useState<{
    message: string;
    filePath: string;
    ownerName: string;
    taskTitle: string | null;
    expiresAt: string;
  } | null>(null);

  const { data: claimsData, isLoading } = useQuery({
    queryKey: ['file-claims', activeWorkspaceId, tab, projectFilter, agentFilter],
    queryFn: () =>
      api.listFileClaims(activeWorkspaceId!, {
        status: tab,
        projectId: projectFilter || undefined,
        agentId: agentFilter || undefined,
      }),
    enabled: Boolean(activeWorkspaceId),
    refetchInterval: 5000,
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

  const { data: tasksData } = useQuery({
    queryKey: ['tasks', activeWorkspaceId],
    queryFn: () => api.listTasks(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: conflictEventsData } = useQuery({
    queryKey: ['activity', activeWorkspaceId, 'file.conflict'],
    queryFn: () =>
      api.listActivity(activeWorkspaceId!, {
        eventType: 'file.conflict',
      }),
    enabled: Boolean(activeWorkspaceId),
  });

  const claims = claimsData?.claims ?? [];
  const projects = projectsData?.projects ?? [];
  const agents = agentsData?.agents ?? [];
  const tasks = tasksData?.tasks ?? [];
  const conflictEvents = conflictEventsData?.events ?? [];

  const claimMutation = useMutation({
    mutationFn: () =>
      api.createFileClaim(activeWorkspaceId!, {
        projectId: projectId || projects[0]?.id || '',
        agentId: agentId || agents[0]?.id || '',
        path: filePath,
        taskId: taskId || null,
        reason: reason.trim(),
        leaseSeconds: Number(leaseSeconds) || 1800,
      }),
    onSuccess: (res) => {
      setConflictAlert(null);
      queryClient.invalidateQueries({ queryKey: ['file-claims', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['activity', activeWorkspaceId] });
      setShowClaimForm(false);
      addToast({
        type: 'success',
        title: res.renewed ? 'File Claim Renewed' : 'Exclusive File Claim Granted',
        message: `Locked "${res.claim.filePath}" for ${res.claim.agentName}.`,
      });
    },
    onError: (err: Error) => {
      queryClient.invalidateQueries({ queryKey: ['activity', activeWorkspaceId] });
      if (err instanceof ApiClientError && err.code === 'FILE_CLAIM_CONFLICT' && err.details) {
        const d = err.details as Record<string, unknown>;
        const owner = (d.currentOwner ?? {}) as Record<string, unknown>;
        const assocTask = (d.associatedTask ?? null) as Record<string, unknown> | null;
        setConflictAlert({
          message: err.message,
          filePath: String(d.filePath || filePath),
          ownerName: String(owner.agentName || owner.agentId || 'Another Agent'),
          taskTitle: assocTask ? String(assocTask.taskTitle || assocTask.taskId) : null,
          expiresAt: String(d.expiresAt || ''),
        });
      }
      addToast({
        type: 'error',
        title: 'File Claim Rejected',
        message: err.message,
      });
    },
  });

  const renewMutation = useMutation({
    mutationFn: (claimId: string) => api.renewFileClaim(activeWorkspaceId!, claimId, 1800),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['file-claims', activeWorkspaceId] });
      addToast({
        type: 'success',
        title: 'Lease Renewed',
        message: `Extended lock on "${res.claim.filePath}".`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Renewal Failed', message: err.message });
    },
  });

  const releaseMutation = useMutation({
    mutationFn: (claimId: string) => api.releaseFileClaim(activeWorkspaceId!, claimId),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['file-claims', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      addToast({
        type: 'info',
        title: 'File Lock Released',
        message: `"${res.claim.filePath}" is now available for other agents.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Release Failed', message: err.message });
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            File Claims & Conflict Prevention
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Atomic exclusive file locks preventing concurrent multi-agent write collisions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!projectId && projects[0]) setProjectId(projects[0].id);
            if (!agentId && agents[0]) setAgentId(agents[0].id);
            setShowClaimForm((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
        >
          <Plus className="w-4 h-4" />
          Request File Claim
        </button>
      </div>

      {/* Prominent Conflict Rejection Alert */}
      {conflictAlert && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/40 space-y-2"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
              <ShieldAlert className="w-4 h-4" />
              Exclusive File Claim Conflict Prevented (HTTP 409)
            </div>
            <button
              type="button"
              onClick={() => setConflictAlert(null)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-slate-200">{conflictAlert.message}</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs font-mono">
            <div className="p-2 rounded bg-midnight-950 border border-rose-500/20">
              <span className="text-slate-400 block text-[10px]">Normalized File</span>
              <span className="text-amber-300">{conflictAlert.filePath}</span>
            </div>
            <div className="p-2 rounded bg-midnight-950 border border-rose-500/20">
              <span className="text-slate-400 block text-[10px]">Current Lock Owner</span>
              <span className="text-slate-100">{conflictAlert.ownerName}</span>
            </div>
            <div className="p-2 rounded bg-midnight-950 border border-rose-500/20">
              <span className="text-slate-400 block text-[10px]">Associated Task / Lease</span>
              <span className="text-slate-200">
                {conflictAlert.taskTitle || formatLeaseRemaining(conflictAlert.expiresAt).label}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Request File Claim Form */}
      {showClaimForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            claimMutation.mutate();
          }}
          className="p-5 rounded-xl bg-midnight-900 border border-indigo-500/30 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              Request Exclusive File Lock
            </h3>
            <button
              type="button"
              onClick={() => setShowClaimForm(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          {projects.length === 0 || agents.length === 0 ? (
            <div className="text-xs text-amber-300">
              You need at least one Project and one registered Agent to request a file claim.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Project *</label>
                  <select
                    required
                    value={projectId || projects[0]?.id || ''}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Requesting Agent *
                  </label>
                  <select
                    required
                    value={agentId || agents[0]?.id || ''}
                    onChange={(e) => setAgentId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName} ({a.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Associated Task (optional)
                  </label>
                  <select
                    value={taskId}
                    onChange={(e) => setTaskId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="">None</option>
                    {tasks
                      .filter((t) => !projectId || t.projectId === projectId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Relative File Path * (normalized automatically)
                  </label>
                  <input
                    type="text"
                    required
                    value={filePath}
                    onChange={(e) => setFilePath(e.target.value)}
                    placeholder="src/api/users.ts"
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Lease Duration (seconds)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={86400}
                    value={leaseSeconds}
                    onChange={(e) => setLeaseSeconds(Number(e.target.value))}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Reason / Modification Intent
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Refactoring RBAC middleware and user profile validation"
                  className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={claimMutation.isPending}
                  className="px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  {claimMutation.isPending ? 'Acquiring Lock...' : 'Acquire Exclusive Claim'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* Tabs & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-midnight-900 p-3 rounded-lg border border-slate-800/80">
        <div className="inline-flex rounded-md bg-midnight-950 border border-slate-800 p-0.5">
          {(['active', 'history', 'all'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-1 rounded text-xs font-medium capitalize ${
                tab === t
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t === 'active'
                ? 'Active Locks'
                : t === 'history'
                ? 'Released / Expired'
                : 'All Claims'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter Claims by Project"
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
            aria-label="Filter Claims by Agent"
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
        </div>
      </div>

      {/* Claims Table */}
      <div className="rounded-xl bg-midnight-900 border border-slate-800/80 overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-midnight-950/50">
              <th className="py-2.5 px-4">Normalized File Path</th>
              <th className="py-2.5 px-4">Project</th>
              <th className="py-2.5 px-4">Claim Owner</th>
              <th className="py-2.5 px-4">Related Task</th>
              <th className="py-2.5 px-4">Claimed</th>
              <th className="py-2.5 px-4">Lease Expiration</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {isLoading ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400">
                  Loading file claims...
                </td>
              </tr>
            ) : claims.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-400">
                  <FileLock2 className="w-6 h-6 text-slate-500 mx-auto mb-1.5" />
                  No file claims in this view.
                </td>
              </tr>
            ) : (
              claims.map((claim) => {
                const lease = formatLeaseRemaining(claim.expiresAt);
                return (
                  <tr key={claim.id} className="hover:bg-midnight-850/60">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <code className="font-mono font-semibold text-amber-300">
                          {claim.filePath}
                        </code>
                        {claim.isDemo && <DemoBadge />}
                      </div>
                      {claim.reason && (
                        <div className="text-[11px] text-slate-400 mt-0.5">{claim.reason}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-300">{claim.projectName}</td>
                    <td className="py-3 px-4 font-medium text-slate-100">{claim.agentName}</td>
                    <td className="py-3 px-4 text-slate-300">
                      {claim.taskTitle || <span className="text-slate-500">Unlinked</span>}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                      {formatRelativeTime(claim.claimedAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      {claim.status === 'active' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <Clock className="w-3 h-3" /> {lease.label}
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          {claim.releasedAt ? formatRelativeTime(claim.releasedAt) : 'Ended'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border capitalize ${
                          claim.status === 'active'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : claim.status === 'expired'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {claim.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {claim.status === 'active' && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => renewMutation.mutate(claim.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-midnight-800 hover:bg-midnight-750 border border-slate-700 text-[11px] text-slate-200"
                            title="Renew lease for 30m"
                          >
                            <RefreshCw className="w-3 h-3" /> Renew
                          </button>
                          <button
                            type="button"
                            onClick={() => releaseMutation.mutate(claim.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-[11px] text-rose-300"
                            title="Release lock"
                          >
                            <Unlock className="w-3 h-3" /> Release
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Prevented File Claim Conflicts Log */}
      {conflictEvents.length > 0 && (
        <section className="rounded-xl bg-midnight-900 border border-amber-500/30 overflow-hidden">
          <div className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-2 text-xs font-semibold text-amber-300">
            <AlertTriangle className="w-4 h-4" />
            Prevented File Claim Conflicts ({conflictEvents.length})
          </div>
          <div className="divide-y divide-slate-800/70">
            {conflictEvents.slice(0, 8).map((ev) => (
              <div key={ev.id} className="p-3.5 text-xs flex items-start justify-between gap-4">
                <div>
                  <div className="font-semibold text-slate-100">{ev.title}</div>
                  <div className="text-slate-400 mt-0.5">{ev.description}</div>
                </div>
                <span className="text-[10px] font-mono text-slate-500 shrink-0">
                  {formatRelativeTime(ev.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
