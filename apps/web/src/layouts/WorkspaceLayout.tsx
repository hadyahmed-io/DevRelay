import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  FolderGit2,
  KanbanSquare,
  Bot,
  FileLock2,
  MessageSquare,
  ArrowRightLeft,
  Activity,
  BarChart3,
  Users,
  Settings,
  Bell,
  Plus,
  Play,
  Sparkles,
  RotateCcw,
  LogOut,
  Radio,
  CheckCheck,
  Terminal,
  Cpu,
  Server,
  Sun,
  Moon,
  Layers,
  AlertTriangle,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { useRealtimeEvents } from '../hooks/useRealtimeEvents';
import { DemoBadge, formatRelativeTime, RoleBadge } from '../components/ui/Badges';
import { QuickRunModal } from '../components/modals/QuickRunModal';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';

export const WorkspaceLayout: React.FC = () => {
  useRealtimeEvents();

  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const user = useAppStore((s) => s.user);
  const workspaces = useAppStore((s) => s.workspaces);
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const sseConnected = useAppStore((s) => s.sseConnected);
  const backendStatus = useAppStore((s) => s.backendStatus);
  const backendError = useAppStore((s) => s.backendError);
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);
  const setAuth = useAppStore((s) => s.setAuth);
  const setWorkspaces = useAppStore((s) => s.setWorkspaces);
  const setActiveWorkspaceId = useAppStore((s) => s.setActiveWorkspaceId);
  const clearAuth = useAppStore((s) => s.clearAuth);
  const addToast = useAppStore((s) => s.addToast);

  const [showNewWsForm, setShowNewWsForm] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [retryingConnection, setRetryingConnection] = useState(false);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];
  const hasDemoWorkspace = workspaces.some((w) => w.isDemo);
  const isOfflinePlaceholder =
    backendStatus === 'unreachable' || activeWorkspaceId === 'ws_desktop_offline';

  const { data: notifData } = useQuery({
    queryKey: ['notifications', activeWorkspaceId],
    queryFn: () => api.listNotifications(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && !isOfflinePlaceholder,
  });

  const { data: runnerData } = useQuery({
    queryKey: ['runner', activeWorkspaceId],
    queryFn: () => api.getRunnerStatus(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId) && !isOfflinePlaceholder,
    refetchInterval: 4000,
  });

  const notifications = notifData?.notifications ?? [];
  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;
  const activeExecCount = runnerData?.runner?.activeExecutionsCount ?? 0;

  const handleRetryBackendConnection = async () => {
    setRetryingConnection(true);
    try {
      const desktopRes = await api.desktopBootstrap();
      setAuth(desktopRes.user, desktopRes.sessionToken, desktopRes.workspaces);
      await queryClient.invalidateQueries();
      addToast({
        type: 'success',
        title: 'Backend Connection Restored',
        message: 'Connected to local DevRelay engine at 127.0.0.1:3001.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Backend Still Unreachable',
        message: err instanceof Error ? err.message : 'Could not reach http://127.0.0.1:3001',
      });
    } finally {
      setRetryingConnection(false);
    }
  };

  const createWsMutation = useMutation({
    mutationFn: (name: string) => api.createWorkspace({ name }),
    onSuccess: (res) => {
      const updated = [...workspaces, res.workspace];
      setWorkspaces(updated, res.workspace.id);
      setNewWsName('');
      setShowNewWsForm(false);
      addToast({
        type: 'success',
        title: 'Workspace Created',
        message: `Switched to "${res.workspace.name}".`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Could not create workspace', message: err.message });
    },
  });

  const loadDemoMutation = useMutation({
    mutationFn: () => api.loadDemoWorkspace(),
    onSuccess: (res) => {
      setWorkspaces(res.workspaces, res.workspace.id);
      queryClient.invalidateQueries();
      addToast({
        type: 'success',
        title: 'Demo Workspace Loaded',
        message:
          'Created sample project, Demo Agent Alpha & Beta, tasks, file claims, and handoff history.',
      });
      navigate('/dashboard');
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to load demo workspace', message: err.message });
    },
  });

  const resetDemoMutation = useMutation({
    mutationFn: () => api.resetDemoWorkspaces(),
    onSuccess: (res) => {
      setWorkspaces(res.workspaces);
      queryClient.invalidateQueries();
      addToast({
        type: 'info',
        title: 'Demo Data Removed',
        message: `Removed ${res.removedCount} demonstration workspace(s).`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to reset demo data', message: err.message });
    },
  });

  const runLiveScenarioMutation = useMutation({
    mutationFn: () => api.runLiveDemoScenario(activeWorkspaceId!),
    onSuccess: (res) => {
      queryClient.invalidateQueries();
      addToast({
        type: 'success',
        title: '12-Step Live Coordination Scenario Completed',
        message: `Executed ${res.steps.length} steps with Demo Agent Alpha & Beta over HTTP.`,
      });
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'Scenario Execution Failed',
        message: err.message,
      });
    },
  });

  const markAllNotifsReadMutation = useMutation({
    mutationFn: () => api.markAllNotificationsRead(activeWorkspaceId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', activeWorkspaceId] });
    },
  });

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    clearAuth();
    queryClient.clear();
    navigate('/login');
  };

  const navSections = [
    {
      label: 'WORKSPACE',
      items: [
        { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
        { to: '/projects', label: 'Projects', icon: FolderGit2 },
        { to: '/tasks', label: 'Task Board', icon: KanbanSquare },
        { to: '/agents', label: 'Agents', icon: Bot },
        {
          to: '/executions',
          label: 'Executions',
          icon: Terminal,
          badge: activeExecCount > 0 ? `${activeExecCount} live` : undefined,
        },
        { to: '/coordination', label: 'Coordination Hub', icon: Layers },
      ],
    },
    {
      label: 'INFRASTRUCTURE',
      items: [
        { to: '/providers', label: 'Providers', icon: Cpu },
        { to: '/runner-mcp', label: 'Runner & MCP', icon: Server },
        { to: '/settings', label: 'Settings', icon: Settings },
      ],
    },
    {
      label: 'DIRECT VIEWS',
      items: [
        { to: '/file-claims', label: 'File Claims', icon: FileLock2 },
        { to: '/messages', label: 'Messages', icon: MessageSquare },
        { to: '/handoffs', label: 'Handoffs', icon: ArrowRightLeft },
        { to: '/activity', label: 'Activity', icon: Activity },
        { to: '/analytics', label: 'Analytics', icon: BarChart3 },
        { to: '/members', label: 'Members', icon: Users },
      ],
    },
  ];

  return (
    <div className="min-h-screen flex bg-midnight-950 text-slate-200 select-none">
      {/* Persistent Left Sidebar */}
      <aside className="w-[236px] shrink-0 border-r border-slate-800/80 bg-midnight-900 flex flex-col justify-between">
        <div className="overflow-y-auto flex-1">
          {/* Brand Header */}
          <div className="h-12 px-3.5 flex items-center justify-between border-b border-slate-800/80">
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-md bg-[#5E6AD2]/20 border border-[#5E6AD2]/45 flex items-center justify-center text-[#838EEB] shadow-inner">
                <Terminal className="w-3.5 h-3.5" />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] font-semibold tracking-tight text-slate-100">
                  DevRelay
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800/90 text-slate-300 border border-slate-700/80">
                  v2.0
                </span>
              </div>
            </div>
            <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
              WIN64
            </span>
          </div>

          {/* Primary Launch Button in Sidebar */}
          <div className="px-3 pt-3 pb-1">
            <button
              type="button"
              onClick={() => openQuickRunModal()}
              className="w-full py-1.5 px-3 rounded-md bg-[#5E6AD2] hover:bg-[#6B77E0] active:bg-[#4E5AC0] text-white text-xs font-medium flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Launch Agent Execution
            </button>
          </div>

          {/* Workspace Switcher */}
          <div className="p-3 border-b border-slate-800/80">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Active Workspace
              </span>
              <button
                type="button"
                onClick={() => setShowNewWsForm((v) => !v)}
                className="text-[11px] text-[#838EEB] hover:text-indigo-300 inline-flex items-center gap-0.5 transition-colors"
                title="Create new workspace"
              >
                <Plus className="w-3 h-3" /> New
              </button>
            </div>

            <select
              aria-label="Select Workspace"
              value={activeWorkspaceId || ''}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="w-full bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-[#5E6AD2] transition-colors"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role || 'Member'})
                </option>
              ))}
            </select>

            {activeWorkspace && (
              <div className="flex items-center justify-between mt-2">
                {activeWorkspace.role && <RoleBadge role={activeWorkspace.role} />}
                {activeWorkspace.isDemo && <DemoBadge />}
              </div>
            )}

            {showNewWsForm && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newWsName.trim().length >= 2) {
                    createWsMutation.mutate(newWsName.trim());
                  }
                }}
                className="mt-2 pt-2 border-t border-slate-800/80 flex flex-col gap-1.5"
              >
                <input
                  type="text"
                  placeholder="Workspace name..."
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  className="w-full bg-midnight-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-[#5E6AD2]"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowNewWsForm(false)}
                    className="px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createWsMutation.isPending}
                    className="px-2.5 py-1 bg-[#5E6AD2] hover:bg-[#6B77E0] text-white rounded text-[11px] font-medium"
                  >
                    Create
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Navigation Sections */}
          <nav className="p-2.5 space-y-4" aria-label="Main Navigation">
            {navSections.map((section) => (
              <div key={section.label}>
                <div className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {section.label}
                </div>
                <div className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        className={({ isActive }) =>
                          `flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                            isActive
                              ? 'bg-[#5E6AD2]/15 text-slate-100 border border-[#5E6AD2]/35'
                              : 'text-slate-400 hover:text-slate-200 hover:bg-midnight-850 border border-transparent'
                          }`
                        }
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {'badge' in item && item.badge && (
                          <span className="px-1.5 py-0.2 rounded bg-[#5E6AD2]/20 border border-[#5E6AD2]/40 text-[10px] font-mono text-[#9BA4F2]">
                            {item.badge}
                          </span>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        {/* User Footer */}
        <div className="p-2.5 border-t border-slate-800/80 bg-midnight-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold text-white shrink-0"
                style={{ backgroundColor: user?.avatarColor || '#5E6AD2' }}
              >
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-200 truncate">{user?.name}</div>
                <div className="text-[10px] font-mono text-slate-500 truncate">{user?.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="p-1.5 rounded hover:bg-midnight-800 text-slate-400 hover:text-rose-300 transition-colors"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 select-text">
        {/* Top Utility Header */}
        <header className="h-12 px-5 border-b border-slate-800/80 bg-midnight-900/90 backdrop-blur flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-xs font-semibold text-slate-100 truncate">
              {activeWorkspace?.name || 'Workspace'}
            </h1>
            {activeWorkspace?.isDemo && <DemoBadge />}
            {activeWorkspace?.description && (
              <>
                <span className="text-slate-700 hidden lg:inline">/</span>
                <span className="text-xs text-slate-400 hidden lg:inline truncate">
                  {activeWorkspace.description}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Load Demo Workspace / Reset Demo Button */}
            <button
              type="button"
              onClick={() => loadDemoMutation.mutate()}
              disabled={loadDemoMutation.isPending}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-midnight-850 hover:bg-midnight-800 text-slate-200 border border-slate-700/80 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#838EEB]" />
              {loadDemoMutation.isPending ? 'Loading Demo...' : 'Load Demo Workspace'}
            </button>

            {hasDemoWorkspace && (
              <button
                type="button"
                onClick={() => resetDemoMutation.mutate()}
                disabled={resetDemoMutation.isPending}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-midnight-850 hover:bg-midnight-800 text-slate-300 border border-slate-700/80 transition-colors"
                title="Remove demonstration workspace and data"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Demo
              </button>
            )}

            {/* Run 12-Step Two-Agent Scenario Button */}
            {activeWorkspaceId && !isOfflinePlaceholder && (
              <button
                type="button"
                onClick={() => runLiveScenarioMutation.mutate()}
                disabled={runLiveScenarioMutation.isPending}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 transition-colors"
                title="Run deterministic 12-step Demo Agent Alpha & Beta coordination scenario against live API"
              >
                <Play className="w-3 h-3" />
                {runLiveScenarioMutation.isPending ? 'Running Agents...' : 'Run 2-Agent Scenario'}
              </button>
            )}

            {/* Runner Live Status Pill */}
            <button
              type="button"
              onClick={() => navigate('/executions')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors ${
                activeExecCount > 0
                  ? 'bg-[#5E6AD2]/15 text-[#9BA4F2] border-[#5E6AD2]/40'
                  : 'bg-midnight-850 text-slate-300 border-slate-800'
              }`}
              title="Open Execution Monitor"
            >
              <Cpu
                className={`w-3.5 h-3.5 ${
                  activeExecCount > 0 ? 'text-[#838EEB] animate-spin' : 'text-emerald-400'
                }`}
              />
              <span>{activeExecCount > 0 ? `${activeExecCount} Running` : 'Runner Ready'}</span>
            </button>

            {/* Backend & SSE Status Indicator */}
            <div
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-mono border ${
                backendStatus === 'unreachable'
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                  : sseConnected
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                  : 'bg-midnight-850 text-slate-400 border-slate-800'
              }`}
              title={
                backendStatus === 'unreachable'
                  ? 'Local backend service at 127.0.0.1:3001 is unreachable'
                  : sseConnected
                  ? 'Connected to workspace Server-Sent Events stream'
                  : 'SSE stream idle or reconnecting'
              }
            >
              <Radio
                className={`w-3 h-3 ${
                  backendStatus === 'unreachable'
                    ? 'text-rose-400'
                    : sseConnected
                    ? 'text-emerald-400 animate-pulse'
                    : 'text-slate-500'
                }`}
              />
              <span>
                {backendStatus === 'unreachable'
                  ? 'API Offline'
                  : sseConnected
                  ? 'SSE Live'
                  : 'SSE Idle'}
              </span>
            </div>

            {/* Theme Toggle (Dark / Light) */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-1.5 rounded-md bg-midnight-850 hover:bg-midnight-800 border border-slate-800 text-slate-300 transition-colors"
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#5E6AD2]" />
              )}
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications((v) => !v)}
                className="relative p-1.5 rounded-md bg-midnight-850 hover:bg-midnight-800 border border-slate-800 text-slate-300 transition-colors"
                aria-label="Open notifications"
              >
                <Bell className="w-3.5 h-3.5" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-[15px] h-3.5 rounded-full bg-[#5E6AD2] text-[9px] font-semibold text-white flex items-center justify-center">
                    {unreadNotifCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 rounded-lg bg-midnight-900 border border-slate-700/80 shadow-elevated z-40 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-100">
                      Workspace Notifications
                    </span>
                    {unreadNotifCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllNotifsReadMutation.mutate()}
                        className="text-[11px] text-[#838EEB] hover:text-indigo-300 inline-flex items-center gap-1"
                      >
                        <CheckCheck className="w-3 h-3" /> Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        No notifications in this workspace.
                      </div>
                    ) : (
                      notifications.slice(0, 15).map((n) => (
                        <div
                          key={n.id}
                          className={`p-3 text-xs ${n.isRead ? 'opacity-70' : 'bg-[#5E6AD2]/5'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-100">{n.title}</span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {formatRelativeTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="text-slate-400 mt-1 leading-relaxed">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Actionable Backend Connection Failure Banner (Phase 1 Requirement) */}
        {backendStatus === 'unreachable' && (
          <div
            role="status"
            className="px-6 py-2.5 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-xs text-amber-200">
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <span className="font-semibold">Local DevRelay Backend Unreachable:</span>{' '}
                <span className="text-amber-200/90">
                  {backendError ||
                    'Could not connect to http://127.0.0.1:3001. The desktop shell remains active while attempting reconnection.'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRetryBackendConnection}
              disabled={retryingConnection}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-100 text-xs font-medium transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retryingConnection ? 'animate-spin' : ''}`} />
              {retryingConnection ? 'Reconnecting...' : 'Retry Connection'}
            </button>
          </div>
        )}

        {/* Page Body Protected by Route-Level ErrorBoundary */}
        <main className="flex-1 overflow-y-auto p-6">
          <ErrorBoundary scope="route" resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>

        {/* Desktop Telemetry Status Footer */}
        <footer className="h-7 px-5 border-t border-slate-800/80 bg-midnight-900 text-[11px] font-mono text-slate-400 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  backendStatus === 'unreachable' ? 'bg-rose-400' : 'bg-emerald-400'
                }`}
              />
              <span>
                API: {backendStatus === 'unreachable' ? 'Disconnected (127.0.0.1:3001)' : '127.0.0.1:3001'}
              </span>
            </span>
            <span className="text-slate-700">·</span>
            <span>
              Runner: {runnerData?.runner?.platform || 'win32'} ({runnerData?.runner?.arch || 'x64'})
            </span>
            <span className="text-slate-700">·</span>
            <span>MCP: HTTP & Stdio (2025-03-26)</span>
          </div>
          <div className="flex items-center gap-3">
            <span>
              Active Processes: <strong className="text-slate-200">{activeExecCount}</strong>
            </span>
          </div>
        </footer>
      </div>

      {/* Global Launch Agent Execution Modal */}
      <QuickRunModal />
    </div>
  );
};
