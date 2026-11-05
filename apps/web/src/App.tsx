import React, { useCallback, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAppStore } from './stores/app-store';
import { api, ApiClientError } from './services/api';
import { WorkspaceLayout } from './layouts/WorkspaceLayout';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { TaskBoardPage } from './pages/TaskBoardPage';
import { AgentsPage } from './pages/AgentsPage';
import { ExecutionsPage } from './pages/ExecutionsPage';
import { ProvidersPage } from './pages/ProvidersPage';
import { RunnerMcpPage } from './pages/RunnerMcpPage';
import { CoordinationPage } from './pages/CoordinationPage';
import { FileClaimsPage } from './pages/FileClaimsPage';
import { MessagesPage } from './pages/MessagesPage';
import { HandoffsPage } from './pages/HandoffsPage';
import { ActivityPage } from './pages/ActivityPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { MembersPage } from './pages/MembersPage';
import { SettingsPage } from './pages/SettingsPage';
import { ToastContainer } from './components/ui/ToastContainer';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function isTauriDesktopEnv(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hostname === 'tauri.localhost' ||
    window.location.port === '3001' ||
    window.location.search.includes('desktop=1') ||
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  );
}

const ProtectedRoutes: React.FC = () => {
  const user = useAppStore((s) => s.user);
  const authChecked = useAppStore((s) => s.authChecked);

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#0B0D12] flex items-center justify-center text-xs font-mono text-slate-400">
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-[#11151E] border border-slate-800/90">
          <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
          <span>Initializing DevRelay Desktop Control Center...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <WorkspaceLayout />;
};

export const AppRoutes: React.FC = () => {
  const user = useAppStore((s) => s.user);
  const backendStatus = useAppStore((s) => s.backendStatus);
  const setAuth = useAppStore((s) => s.setAuth);
  const clearAuth = useAppStore((s) => s.clearAuth);
  const setAuthChecked = useAppStore((s) => s.setAuthChecked);

  const bootstrapSession = useCallback(async () => {
    try {
      const res = await api.getMe();
      setAuth(res.user, res.sessionToken, res.workspaces);
      return;
    } catch (err) {
      const isTauri = isTauriDesktopEnv();
      const isNetworkFailure = err instanceof ApiClientError && err.statusCode === 0;

      if (isTauri || isNetworkFailure) {
        try {
          const desktopRes = await api.desktopBootstrap();
          setAuth(desktopRes.user, desktopRes.sessionToken, desktopRes.workspaces);
          return;
        } catch (bootstrapErr) {
          const stillUnreachable =
            bootstrapErr instanceof ApiClientError && bootstrapErr.statusCode === 0;

          if (isTauri || stillUnreachable) {
            // Never render a blank screen or dead login redirect when backend is unavailable.
            // Mount the full application shell with an offline session placeholder so the user
            // sees the navigation, status bar, and actionable Backend Connection Banner.
            const currentUser = useAppStore.getState().user;
            if (!currentUser) {
              const nowIso = new Date().toISOString();
              setAuth(
                {
                  id: 'usr_desktop_offline',
                  name: 'Desktop Operator',
                  email: 'local@devrelay.desktop',
                  avatarColor: '#5E6AD2',
                  notificationPreferences: {},
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
                null,
                [
                  {
                    id: 'ws_desktop_offline',
                    name: 'Local Desktop Workspace',
                    slug: 'local-desktop',
                    description: 'Waiting for local DevRelay backend at 127.0.0.1:3001',
                    isDemo: false,
                    status: 'active',
                    heartbeatTimeoutSeconds: 90,
                    defaultClaimLeaseSeconds: 1800,
                    createdBy: 'usr_desktop_offline',
                    role: 'Owner',
                    createdAt: nowIso,
                    updatedAt: nowIso,
                  },
                ]
              );
            } else {
              setAuthChecked(true);
            }
            return;
          }
        }
      }

      clearAuth();
      setAuthChecked(true);
    }
  }, [setAuth, clearAuth, setAuthChecked]);

  useEffect(() => {
    void bootstrapSession();
  }, [bootstrapSession]);

  // Auto-recover session when backend transitions from unreachable to online
  useEffect(() => {
    if (backendStatus !== 'unreachable' && user?.id !== 'usr_desktop_offline') {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const desktopRes = await api.desktopBootstrap();
        setAuth(desktopRes.user, desktopRes.sessionToken, desktopRes.workspaces);
        queryClient.invalidateQueries();
      } catch {
        // Backend still unreachable; keep polling quietly
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [backendStatus, user?.id, setAuth]);

  return (
    <>
      <Routes>
        <Route
          path="/login"
          element={user ? <Navigate to="/dashboard" replace /> : <AuthPage />}
        />
        <Route element={<ProtectedRoutes />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/tasks" element={<TaskBoardPage />} />
          <Route path="/agents" element={<AgentsPage />} />
          <Route path="/executions" element={<ExecutionsPage />} />
          <Route path="/providers" element={<ProvidersPage />} />
          <Route path="/runner-mcp" element={<RunnerMcpPage />} />
          <Route path="/coordination" element={<CoordinationPage />} />
          <Route path="/file-claims" element={<FileClaimsPage />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/handoffs" element={<HandoffsPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/members" element={<MembersPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
      </Routes>
      <ToastContainer />
    </>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary scope="root">
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
