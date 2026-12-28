import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bell, ChevronDown, Menu, Play, X } from 'lucide-react';
import { send, request } from '../lib/api';
import { queryClient, useAction, useData, useLiveUpdates, useReconnect } from '../lib/data';
import { useApp, useCan, useWorkspace } from '../lib/store';
import type { Message, Notice, Workspace } from '../lib/types';
import { Button, Dialog, Field, Form, IconButton, Popover } from '../ui/controls';
import { When } from '../ui/marks';
import { StartRun } from './StartRun';

const PAGES: Array<[string, string]> = [
  ['/', 'Overview'], ['/tasks', 'Tasks'], ['/runs', 'Runs'], ['/agents', 'Agents'], ['/files', 'Files'],
  ['/handoffs', 'Handoffs'], ['/messages', 'Messages'], ['/projects', 'Projects'], ['/activity', 'Activity'], ['/tools', 'Tools'],
];

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 34 24" width="34" height="24" aria-hidden="true">
      <path d="M6 6h9c6 0 5 12 11 12h2" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="6" cy="6" r="4" fill="var(--sign)" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="28" cy="18" r="4.6" fill="currentColor" />
    </svg>
  );
}

export function Shell() {
  useLiveUpdates();
  useReconnect();
  const reachable = useApp((state) => state.reachable);
  const workspace = useWorkspace();
  const canRun = useCan('Member');
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const { run, busy } = useAction();
  const messages = useData<{ messages: Message[] }>('/messages?unreadOnly=true').data?.messages.length ?? 0;

  return (
    <div className="shell">
      <a className="skip" href="#content">Skip to content</a>
      <header className="sign">
        <div className="sign-top">
          <Link to="/" className="brand"><Logo />DevRelay</Link>
          <WorkspaceMenu />
          <div className="sign-end">
            {canRun && <Button className="sign-action" icon={<Play size={16} />} onClick={() => setStarting(true)}>Start a run</Button>}
            <Notices />
            <Account />
            <IconButton className="menu-toggle" label={menuOpen ? 'Close the page list' : 'Open the page list'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </IconButton>
          </div>
        </div>
        <nav aria-label="Pages" className={menuOpen ? 'open' : ''}>
          {PAGES.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={() => setMenuOpen(false)}>
              {label}
              {to === '/messages' && messages > 0 && <span className="badge" aria-label={`${messages} unread`}>{messages > 99 ? '99+' : messages}</span>}
            </NavLink>
          ))}
        </nav>
      </header>
      {!reachable && (
        <p className="banner banner-bad" role="alert">DevRelay is not answering. What you see may be out of date. Trying again every few seconds.</p>
      )}
      {workspace?.status === 'archived' && (
        <div className="banner">
          This workspace is archived, so it can be read but not changed.
          {(workspace.role === 'Owner' || workspace.role === 'Admin') && (
            <Button busy={busy} onClick={() => run(async () => {
              const { workspace: updated } = await send<{ workspace: Workspace }>('PATCH', '', { status: 'active' });
              const app = useApp.getState();
              app.setWorkspaces(app.workspaces.map((ws) => (ws.id === updated.id ? { ...ws, ...updated } : ws)));
            }, 'Workspace restored')}>Restore it</Button>
          )}
        </div>
      )}
      <main id="content" tabIndex={-1} key={`${workspace?.id}${pathname.split('/')[1]}`}><Outlet /></main>
      {starting && <StartRun onClose={() => setStarting(false)} />}
    </div>
  );
}

function WorkspaceMenu() {
  const { workspaces, workspaceId, openWorkspace } = useApp();
  const current = useWorkspace();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <Popover label={`Workspace: ${current?.name ?? 'none'}. Switch workspace`} align="start" className="sign-btn workspace-btn"
        button={<><span>{current?.name ?? 'No workspace'}</span><ChevronDown size={16} aria-hidden="true" /></>}>
        {workspaces.map((ws) => (
          <button key={ws.id} type="button" className="item" data-close aria-current={ws.id === workspaceId} onClick={() => openWorkspace(ws.id)}>
            {ws.name}{ws.isDemo && <span className="tag">Sample</span>}{ws.status === 'archived' && <span className="tag">Archived</span>}
          </button>
        ))}
        <hr />
        <button type="button" className="item" data-close onClick={() => setCreating(true)}>New workspace</button>
      </Popover>
      {creating && (
        <Dialog title="New workspace" onClose={() => setCreating(false)}>
          <Form submit="Create workspace" onCancel={() => setCreating(false)} onDone={() => setCreating(false)} done="Workspace created"
            onSubmit={async (values) => {
              const { workspace } = await request<{ workspace: Workspace }>('POST', '/workspaces', values);
              const app = useApp.getState();
              app.setWorkspaces([...app.workspaces, { ...workspace, role: 'Owner' }]);
              app.openWorkspace(workspace.id);
            }}>
            <Field label="Name" wide><input name="name" required minLength={2} maxLength={100} data-autofocus /></Field>
            <Field label="Description" wide><textarea name="description" maxLength={500} /></Field>
          </Form>
        </Dialog>
      )}
    </>
  );
}

function Notices() {
  const { data } = useData<{ notifications: Notice[] }>('/notifications');
  const list = data?.notifications ?? [];
  const unread = list.filter((notice) => !notice.isRead).length;
  const { run } = useAction();
  const markRead = (notice: Notice) => {
    if (!notice.isRead) void run(() => send('PATCH', `/notifications/${notice.id}/read`));
  };
  return (
    <Popover label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="sign-btn sign-icon"
      button={<><Bell size={20} aria-hidden="true" />{unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}</>}>
      <div className="notices-head">
        <h2>Notifications</h2>
        {unread > 0 && <Button kind="quiet" onClick={() => run(() => send('POST', '/notifications/read-all'))}>Mark all read</Button>}
      </div>
      {list.length === 0 && <p className="notices-none">Nothing yet. You will hear here about conflicts, handoffs, blocked tasks and agents that go offline.</p>}
      <ul>
        {list.slice(0, 40).map((notice) => {
          const body = (
            <>
              <span className="row-title">{notice.title}{!notice.isRead && <span className="unread">New</span>}</span>
              {notice.message && <span>{notice.message}</span>}
              <span className="muted"><When iso={notice.createdAt} /></span>
            </>
          );
          return (
            <li key={notice.id}>
              {notice.link
                ? <Link className="item notice" to={notice.link} onClick={() => markRead(notice)}>{body}</Link>
                : <button type="button" className="item notice" onClick={() => markRead(notice)}>{body}</button>}
            </li>
          );
        })}
      </ul>
    </Popover>
  );
}

function Account() {
  const user = useApp((state) => state.user)!;
  return (
    <Popover label={`Account: ${user.name}`} className="sign-btn" button={<><span className="account-name">{user.name}</span><ChevronDown size={16} aria-hidden="true" /></>}>
      <p className="account-mail">{user.email}</p>
      <hr />
      <Link className="item" to="/settings">Settings</Link>
      <Link className="item" to="/settings/members">Members</Link>
      <button type="button" className="item" data-close onClick={async () => {
        await request('POST', '/auth/logout').catch(() => undefined);
        queryClient.clear();
        useApp.getState().signedOut();
      }}>Sign out</button>
    </Popover>
  );
}
