import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Settings,
  User as UserIcon,
  Bell,
  Trash2,
  Save,
  Monitor,
  Sun,
  Moon,
  Shield,
  Database,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';

export const SettingsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const user = useAppStore((s) => s.user);
  const sessionToken = useAppStore((s) => s.sessionToken);
  const workspaces = useAppStore((s) => s.workspaces);
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const setAuth = useAppStore((s) => s.setAuth);
  const setWorkspaces = useAppStore((s) => s.setWorkspaces);
  const addToast = useAppStore((s) => s.addToast);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);

  const runtimeQuery = useQuery({
    queryKey: ['desktop-runtime'],
    queryFn: () => api.getDesktopRuntime(),
  });

  // User profile form
  const [userName, setUserName] = useState(user?.name || '');
  const [prefs, setPrefs] = useState({
    fileConflicts: user?.notificationPreferences?.fileConflicts ?? true,
    handoffs: user?.notificationPreferences?.handoffs ?? true,
    agentOffline: user?.notificationPreferences?.agentOffline ?? true,
    taskBlocked: user?.notificationPreferences?.taskBlocked ?? true,
    mentions: user?.notificationPreferences?.mentions ?? true,
  });

  // Workspace form
  const [wsName, setWsName] = useState(activeWorkspace?.name || '');
  const [wsDesc, setWsDesc] = useState(activeWorkspace?.description || '');
  const [wsStatus, setWsStatus] = useState<'active' | 'archived'>(
    activeWorkspace?.status || 'active'
  );
  const [heartbeatTimeout, setHeartbeatTimeout] = useState(
    activeWorkspace?.heartbeatTimeoutSeconds ?? 60
  );
  const [defaultLease, setDefaultLease] = useState(
    activeWorkspace?.defaultClaimLeaseSeconds ?? 1800
  );

  useEffect(() => {
    if (activeWorkspace) {
      setWsName(activeWorkspace.name);
      setWsDesc(activeWorkspace.description);
      setWsStatus(activeWorkspace.status);
      setHeartbeatTimeout(activeWorkspace.heartbeatTimeoutSeconds);
      setDefaultLease(activeWorkspace.defaultClaimLeaseSeconds);
    }
  }, [activeWorkspace]);

  const updateDesktopPrefsMutation = useMutation({
    mutationFn: (payload: {
      shutdown_policy?: 'cancel_running' | 'keep_running_warn';
      theme?: 'dark' | 'light';
    }) => api.updateDesktopPreferences(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['desktop-runtime'] });
      queryClient.invalidateQueries({ queryKey: ['runner'] });
      addToast({
        type: 'success',
        title: 'Desktop Preferences Updated',
      });
    },
  });

  const updateProfileMutation = useMutation({
    mutationFn: () =>
      api.updateProfile({
        name: userName.trim(),
        notificationPreferences: prefs,
      }),
    onSuccess: (res) => {
      setAuth(res.user, sessionToken, workspaces);
      addToast({
        type: 'success',
        title: 'Profile & Preferences Saved',
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Could not update profile', message: err.message });
    },
  });

  const updateWorkspaceMutation = useMutation({
    mutationFn: () =>
      api.updateWorkspace(activeWorkspaceId!, {
        name: wsName.trim(),
        description: wsDesc.trim(),
        status: wsStatus,
        heartbeatTimeoutSeconds: Number(heartbeatTimeout),
        defaultClaimLeaseSeconds: Number(defaultLease),
      }),
    onSuccess: (res) => {
      const nextList = workspaces.map((w) => (w.id === res.workspace.id ? res.workspace : w));
      setWorkspaces(nextList, res.workspace.id);
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      addToast({
        type: 'success',
        title: 'Workspace Settings Updated',
        message: `Saved settings for "${res.workspace.name}".`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to update workspace', message: err.message });
    },
  });

  const deleteWorkspaceMutation = useMutation({
    mutationFn: () => api.deleteWorkspace(activeWorkspaceId!),
    onSuccess: () => {
      const remaining = workspaces.filter((w) => w.id !== activeWorkspaceId);
      setWorkspaces(remaining);
      queryClient.invalidateQueries();
      addToast({ type: 'info', title: 'Workspace Deleted' });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Could not delete workspace', message: err.message });
    },
  });

  const runtime = runtimeQuery.data;
  const shutdownPolicy =
    runtime?.preferences?.shutdown_policy ||
    runtime?.runner?.shutdownPolicy ||
    'cancel_running';

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">
          Desktop, Workspace & Account Settings
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure Windows desktop runtime preferences, theme appearance, workspace coordination
          parameters, and developer alerts.
        </p>
      </div>

      {/* Desktop Runtime & Appearance */}
      <section className="rounded-xl bg-midnight-900 border border-slate-800/80 p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <Monitor className="w-4 h-4 text-indigo-400" />
            Windows Desktop Runtime & Appearance
          </div>
          {runtime && (
            <span className="text-[11px] font-mono text-slate-400">
              {runtime.platform} · {runtime.arch} · Node {runtime.nodeVersion}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Theme */}
          <div className="p-3.5 rounded-lg bg-midnight-950 border border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-200">Interface Theme</div>
            <p className="text-[11px] text-slate-400">
              Switch between deep charcoal dark mode (default) and high-contrast light mode.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setTheme('dark');
                  updateDesktopPrefsMutation.mutate({ theme: 'dark' });
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                  theme === 'dark'
                    ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-200'
                    : 'bg-midnight-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark Theme
              </button>
              <button
                type="button"
                onClick={() => {
                  setTheme('light');
                  updateDesktopPrefsMutation.mutate({ theme: 'light' });
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                  theme === 'light'
                    ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-200'
                    : 'bg-midnight-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light Theme
              </button>
            </div>
          </div>

          {/* Shutdown Policy */}
          <div className="p-3.5 rounded-lg bg-midnight-950 border border-slate-800 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              Active Process Shutdown Policy
            </div>
            <p className="text-[11px] text-slate-400">
              Behavior when DevRelay Desktop exits while CLI agent processes are running.
            </p>
            <select
              value={shutdownPolicy}
              onChange={(e) =>
                updateDesktopPrefsMutation.mutate({
                  shutdown_policy: e.target.value as 'cancel_running' | 'keep_running_warn',
                })
              }
              className="w-full bg-midnight-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 mt-1"
            >
              <option value="cancel_running">
                Cancel active child processes cleanly via taskkill (/T /F)
              </option>
              <option value="keep_running_warn">
                Warn on exit and allow background agent processes to finish
              </option>
            </select>
          </div>
        </div>

        {runtime && (
          <div className="p-3 rounded-lg bg-midnight-950/70 border border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-indigo-400" />
              <span>Local SQLite Database:</span>
              <code className="font-mono text-slate-200">{runtime.databasePath}</code>
            </div>
            <span className="font-mono text-slate-500">Host: {runtime.hostname}</span>
          </div>
        )}
      </section>

      {/* Workspace Coordination Settings */}
      {activeWorkspace && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateWorkspaceMutation.mutate();
          }}
          className="rounded-xl bg-midnight-900 border border-slate-800/80 p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-3">
            <Settings className="w-4 h-4 text-indigo-400" />
            Workspace Configuration ({activeWorkspace.name})
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Workspace Name *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Workspace Status
              </label>
              <select
                value={wsStatus}
                onChange={(e) => setWsStatus(e.target.value as 'active' | 'archived')}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Agent Heartbeat Timeout (seconds)
              </label>
              <input
                type="number"
                min={5}
                max={86400}
                value={heartbeatTimeout}
                onChange={(e) => setHeartbeatTimeout(Number(e.target.value))}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">
                Agents without a heartbeat within this window are automatically marked Offline.
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Default File Claim Lease (seconds)
              </label>
              <input
                type="number"
                min={10}
                max={86400}
                value={defaultLease}
                onChange={(e) => setDefaultLease(Number(e.target.value))}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">
                Abandoned file claims automatically expire after this duration if not renewed.
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Description</label>
            <textarea
              rows={2}
              value={wsDesc}
              onChange={(e) => setWsDesc(e.target.value)}
              className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={updateWorkspaceMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
            >
              <Save className="w-3.5 h-3.5" />
              Save Workspace Settings
            </button>
          </div>
        </form>
      )}

      {/* Account & Notification Preferences */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateProfileMutation.mutate();
        }}
        className="rounded-xl bg-midnight-900 border border-slate-800/80 p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-3">
          <UserIcon className="w-4 h-4 text-emerald-400" />
          Developer Profile & Notification Preferences
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Display Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Email Address</label>
            <input
              type="email"
              disabled
              value={user?.email || ''}
              className="w-full bg-midnight-950/50 border border-slate-800 rounded-md px-3 py-1.5 text-xs text-slate-500"
            />
          </div>
        </div>

        <div className="pt-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-2">
            <Bell className="w-3.5 h-3.5 text-indigo-400" />
            Real-Time Alert Preferences
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-300">
            {[
              { key: 'fileConflicts', label: 'File claim conflicts prevented' },
              { key: 'handoffs', label: 'New structured handoff submissions' },
              { key: 'agentOffline', label: 'Agent heartbeat timeout / offline' },
              { key: 'taskBlocked', label: 'Task transitions to Blocked status' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 p-2.5 rounded bg-midnight-850 border border-slate-800"
              >
                <input
                  type="checkbox"
                  checked={Boolean(prefs[item.key as keyof typeof prefs])}
                  onChange={(e) =>
                    setPrefs((prev) => ({ ...prev, [item.key]: e.target.checked }))
                  }
                  className="rounded border-slate-700 bg-midnight-950"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={updateProfileMutation.isPending}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            <Save className="w-3.5 h-3.5" />
            Save Profile & Alerts
          </button>
        </div>
      </form>

      {/* Danger Zone */}
      {workspaces.length > 1 && activeWorkspace && (
        <section className="rounded-xl bg-rose-500/5 border border-rose-500/30 p-5 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-300">
              Delete Workspace
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Permanently delete "{activeWorkspace.name}" and all associated projects, tasks, file
              claims, and handoff records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  `Permanently delete workspace "${activeWorkspace.name}"? This action cannot be undone.`
                )
              ) {
                deleteWorkspaceMutation.mutate();
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Workspace
          </button>
        </section>
      )}
    </div>
  );
};
