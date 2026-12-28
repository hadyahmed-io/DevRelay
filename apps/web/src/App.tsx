import { Component, ReactNode, useEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ApiError, errorText, request } from './lib/api';
import { queryClient } from './lib/data';
import { useApp } from './lib/store';
import type { User, Workspace } from './lib/types';
import { Activity } from './pages/Activity';
import { AgentPage, Agents } from './pages/Agents';
import { Files } from './pages/Files';
import { HandoffPage, Handoffs } from './pages/Handoffs';
import { Messages } from './pages/Messages';
import { Overview } from './pages/Overview';
import { ProjectPage, Projects } from './pages/Projects';
import { RunPage, Runs } from './pages/Runs';
import { AppSettings, MemberSettings, Settings, WorkspaceSettings, YouSettings } from './pages/Settings';
import { TaskPage } from './pages/TaskPage';
import { Tasks } from './pages/Tasks';
import { Tools } from './pages/Tools';
import { Welcome } from './pages/Welcome';
import { Shell } from './shell/Shell';
import { Button, Toasts } from './ui/controls';
import { Empty, Loading } from './ui/marks';

/** Shows what went wrong instead of a blank page when a screen fails to draw. */
class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="alone" role="alert"><div className="empty"><h1>This page stopped working</h1><p>{this.state.error.message}</p><Button kind="solid" onClick={() => location.assign('/')}>Reload DevRelay</Button></div></main>
    );
  }
}

type Session = { user: User; workspaces: Workspace[] };
async function findSession(): Promise<Session | null> {
  try {
    return await request<Session>('GET', '/auth/me');
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
  }
  // Inside the desktop window there is one person, who does not need a password.
  return window.__DEVRELAY_DESKTOP__ ? request<Session>('POST', '/auth/desktop-bootstrap') : null;
}

function Gate() {
  const { user, ready, workspaces } = useApp();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    findSession().then(
      (session) => { if (current) session ? useApp.getState().signedIn(session.user, session.workspaces) : useApp.getState().setReady(); },
      (err) => { if (current) setError(errorText(err)); }
    );
    return () => { current = false; };
  }, [attempt]);

  if (!ready) {
    return <main className="alone">{error ? <div className="empty" role="alert"><h1>DevRelay is not answering</h1><p>{error}</p><Button kind="solid" onClick={() => setAttempt(attempt + 1)}>Try again</Button></div> : <Loading what="DevRelay" />}</main>;
  }
  if (!user) return <Welcome />;
  return (
    <Routes>
      <Route element={<Shell />}>
        {workspaces.length === 0 ? <Route path="*" element={<Empty title="You are not in any workspace">Create one from the workspace menu at the top, or ask someone to add you.</Empty>} /> : <>
          <Route index element={<Overview />} />
          <Route path="tasks" element={<Tasks />} /><Route path="tasks/:id" element={<TaskPage />} />
          <Route path="runs" element={<Runs />} /><Route path="runs/:id" element={<RunPage />} />
          <Route path="agents" element={<Agents />} /><Route path="agents/:id" element={<AgentPage />} />
          <Route path="files" element={<Files />} />
          <Route path="handoffs" element={<Handoffs />} /><Route path="handoffs/:id" element={<HandoffPage />} />
          <Route path="messages" element={<Messages />} />
          <Route path="projects" element={<Projects />} /><Route path="projects/:id" element={<ProjectPage />} />
          <Route path="activity" element={<Activity />} /><Route path="tools" element={<Tools />} />
          <Route path="settings" element={<Settings />}><Route index element={<YouSettings />} /><Route path="workspace" element={<WorkspaceSettings />} /><Route path="members" element={<MemberSettings />} /><Route path="app" element={<AppSettings />} /></Route>
          {/* Addresses from earlier versions. */}
          {[['executions', '/runs'], ['providers', '/tools'], ['runner', '/tools'], ['mcp', '/tools'], ['analytics', '/activity'], ['members', '/settings/members'], ['file-claims', '/files'], ['coordination', '/'], ['login', '/'], ['register', '/'], ['dashboard', '/']].map(([from, to]) => <Route key={from} path={from} element={<Navigate to={to} replace />} />)}
          <Route path="executions/:id" element={<OldRun />} />
          <Route path="*" element={<Empty title="There is no page here" action={<Link className="btn btn-plain" to="/">Go to the overview</Link>} />} />
        </>}
      </Route>
    </Routes>
  );
}

function OldRun() {
  return <Navigate to={`/runs/${useParams().id}`} replace />;
}
function PageStart() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
    const timer = setTimeout(() => {
      const heading = document.querySelector('#content h1')?.textContent;
      document.title = heading ? `${heading} | DevRelay` : 'DevRelay';
    }, 400);
    return () => clearTimeout(timer);
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <Guard><QueryClientProvider client={queryClient}><BrowserRouter><PageStart /><Gate /><Toasts /></BrowserRouter></QueryClientProvider></Guard>
  );
}
