import React from 'react';
import {
  AgentStatus,
  ExecutionStatus,
  TaskPriority,
  TaskStatus,
  WorkspaceRole,
} from '../../types';

export function formatRelativeTime(isoString?: string | null): string {
  if (!isoString) return 'Never';
  const date = new Date(isoString);
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < -60) {
    const mins = Math.ceil(Math.abs(diffSec) / 60);
    return mins > 60 ? `in ${Math.round(mins / 60)}h` : `in ${mins}m`;
  }
  if (diffSec < 0) return `in ${Math.abs(diffSec)}s`;
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatDateTime(isoString?: string | null): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString();
}

export function formatDuration(durationMs?: number | null, startedAt?: string | null): string {
  let ms = durationMs ?? null;
  if (ms === null && startedAt) {
    ms = Math.max(0, Date.now() - new Date(startedAt).getTime());
  }
  if (ms === null || ms < 0) return '—';
  if (ms < 1000) return `${ms}ms`;
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) {
    const tenths = Math.floor((ms % 1000) / 100);
    return `${totalSec}.${tenths}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
}

export function formatLeaseRemaining(expiresIso: string): { label: string; expired: boolean } {
  const diffMs = new Date(expiresIso).getTime() - Date.now();
  if (diffMs <= 0) return { label: 'Expired', expired: true };
  const totalSec = Math.floor(diffMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return { label: `${hrs}h ${mins % 60}m left`, expired: false };
  }
  return { label: `${mins}m ${secs}s left`, expired: false };
}

export const DemoBadge: React.FC = () => (
  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30">
    Demo
  </span>
);

export const ProviderBadge: React.FC<{ providerId?: string | null }> = ({ providerId }) => {
  if (!providerId) return null;
  const isAntigravity = providerId === 'google-antigravity-cli';
  const isCodex = providerId === 'openai-codex-cli';
  const label = isAntigravity
    ? 'Google Antigravity'
    : isCodex
      ? 'OpenAI Codex'
      : providerId;
  const style = isAntigravity
    ? 'bg-indigo-500/12 text-indigo-300 border-indigo-500/30'
    : isCodex
      ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30'
      : 'bg-slate-800 text-slate-300 border-slate-700';

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-medium border ${style}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isAntigravity ? 'bg-indigo-400' : isCodex ? 'bg-emerald-400' : 'bg-slate-400'
        }`}
      />
      {label}
    </span>
  );
};

export const ProviderAuthBadge: React.FC<{
  installed: boolean;
  authStatus: 'authenticated' | 'unauthenticated' | 'error' | 'unknown';
}> = ({ installed, authStatus }) => {
  if (!installed) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
        Not Installed
      </span>
    );
  }
  if (authStatus === 'authenticated') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
        Installed & Authenticated
      </span>
    );
  }
  if (authStatus === 'unauthenticated') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
        Installed · Auth Required
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700">
      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
      Installed · Unverified
    </span>
  );
};

export const ExecutionStatusBadge: React.FC<{ status: ExecutionStatus }> = ({ status }) => {
  const styles: Record<ExecutionStatus, { dot: string; pill: string; label: string }> = {
    queued: {
      dot: 'bg-slate-400',
      pill: 'bg-slate-800 text-slate-300 border-slate-700',
      label: 'Queued',
    },
    starting: {
      dot: 'bg-sky-400 animate-pulse',
      pill: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      label: 'Starting',
    },
    running: {
      dot: 'bg-indigo-400 animate-ping',
      pill: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
      label: 'Running',
    },
    completed: {
      dot: 'bg-emerald-400',
      pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      label: 'Completed',
    },
    failed: {
      dot: 'bg-rose-400',
      pill: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      label: 'Failed',
    },
    cancelled: {
      dot: 'bg-amber-400',
      pill: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      label: 'Cancelled',
    },
    timed_out: {
      dot: 'bg-rose-400',
      pill: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      label: 'Timed Out',
    },
  };
  const s = styles[status] || styles.queued;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium border ${s.pill}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
};

export const AgentStatusBadge: React.FC<{ status: AgentStatus }> = ({ status }) => {
  const styles: Record<AgentStatus, { dot: string; pill: string }> = {
    Online: {
      dot: 'bg-emerald-400',
      pill: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
    },
    Working: {
      dot: 'bg-indigo-400 animate-pulse',
      pill: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    },
    Idle: {
      dot: 'bg-sky-400',
      pill: 'bg-sky-500/10 text-sky-300 border-sky-500/25',
    },
    Blocked: {
      dot: 'bg-rose-400',
      pill: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    },
    Offline: {
      dot: 'bg-slate-500',
      pill: 'bg-slate-800/70 text-slate-400 border-slate-700',
    },
  };

  const s = styles[status] || styles.Offline;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium border ${s.pill}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {status}
    </span>
  );
};

export const TaskStatusBadge: React.FC<{ status: TaskStatus }> = ({ status }) => {
  const map: Record<TaskStatus, string> = {
    Backlog: 'bg-slate-800/80 text-slate-300 border-slate-700',
    Ready: 'bg-sky-500/10 text-sky-300 border-sky-500/25',
    Claimed: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    'In Progress': 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    Blocked: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    'In Review': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Cancelled: 'bg-slate-800/50 text-slate-500 border-slate-700/60 line-through',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${
        map[status] || map.Backlog
      }`}
    >
      {status}
    </span>
  );
};

export const TaskPriorityBadge: React.FC<{ priority: TaskPriority }> = ({ priority }) => {
  const map: Record<TaskPriority, string> = {
    Critical: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    High: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Medium: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25',
    Low: 'bg-slate-800 text-slate-400 border-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium border ${
        map[priority] || map.Medium
      }`}
    >
      {priority}
    </span>
  );
};

export const RoleBadge: React.FC<{ role: WorkspaceRole }> = ({ role }) => {
  const map: Record<WorkspaceRole, string> = {
    Owner: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    Admin: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    Member: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
    Viewer: 'bg-slate-800 text-slate-400 border-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${
        map[role] || map.Viewer
      }`}
    >
      {role}
    </span>
  );
};
