import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { request, send } from '../lib/api';
import { queryClient, useAction, useData } from '../lib/data';
import { fullTime } from '../lib/format';
import { useApp, useCan, useWorkspace } from '../lib/store';
import { setTheme, useTheme } from '../lib/theme';
import { Member, Runtime, User, Workspace, WorkspaceRole } from '../lib/types';
import { Button, Check, Confirm, Field, Form, Tabs } from '../ui/controls';
import { Loading, PageHead, Problem, Section } from '../ui/marks';

export function Settings() {
  return (
    <>
      <PageHead title="Settings" />
      <nav className="subnav" aria-label="Settings"><NavLink end to="/settings">You</NavLink><NavLink to="/settings/workspace">Workspace</NavLink><NavLink to="/settings/members">Members</NavLink><NavLink to="/settings/app">This app</NavLink></nav>
      <div className="narrow stack"><Outlet /></div>
    </>
  );
}

const NOTICES = [['fileConflicts', 'An agent is refused a file another agent holds'], ['handoffs', 'Work is handed off'], ['agentOffline', 'An agent goes offline while it has a task'], ['taskBlocked', 'A task is blocked'], ['mentions', 'A message is sent to you']];

export function YouSettings() {
  const user = useApp((state) => state.user)!;
  const setUser = useApp((state) => state.setUser);
  const theme = useTheme();
  const [changed, setChanged] = useState(0);
  const save = async (body: unknown) => setUser((await request<{ user: User }>('PATCH', '/auth/profile', body)).user);
  return (
    <>
      <Section title="Your name"><Form submit="Save name" done="Name saved" onSubmit={(values) => save({ name: values.name })}>
        <Field label="Name" wide hint={user.email}><input name="name" required minLength={2} maxLength={120} defaultValue={user.name} /></Field>
      </Form></Section>
      <Section title="Appearance"><div className="section-body"><Tabs label="Appearance" value={theme} onChange={setTheme} options={[['system', 'Same as Windows'], ['light', 'Light'], ['dark', 'Dark']]} /></div></Section>
      <Section title="Tell me when"><Form submit="Save choices" done="Choices saved" onSubmit={(values) => save({ notificationPreferences: Object.fromEntries(NOTICES.map(([key]) => [key, values[key] === 'on'])) })}>
        {NOTICES.map(([key, label]) => <Check key={key} name={key} label={label} defaultChecked={user.notificationPreferences[key] !== false} />)}
      </Form></Section>
      <Section title="Password"><Form key={changed} submit="Change password" done="Password changed. Other devices were signed out." onDone={() => setChanged(changed + 1)} onSubmit={async (values) => {
        if (values.newPassword !== values.again) throw new Error('The two new passwords are not the same.');
        await request('POST', '/auth/password', { currentPassword: values.currentPassword || undefined, newPassword: values.newPassword });
      }}>
        <Field label="Current password" wide hint="Leave this empty if you have never set one, for example in the desktop app."><input name="currentPassword" type="password" autoComplete="current-password" maxLength={128} /></Field>
        <Field label="New password" hint="At least 8 characters."><input name="newPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></Field>
        <Field label="New password again"><input name="again" type="password" autoComplete="new-password" required /></Field>
      </Form></Section>
    </>
  );
}

export function WorkspaceSettings() {
  const workspace = useWorkspace()!;
  const navigate = useNavigate();
  const canManage = useCan('Admin');
  const { run, busy } = useAction();
  const [deleting, setDeleting] = useState(false);
  const apply = (updated: Workspace) => { const app = useApp.getState(); app.setWorkspaces(app.workspaces.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))); };
  const patch = async (body: unknown) => apply((await send<{ workspace: Workspace }>('PATCH', '', body)).workspace);
  return (
    <>
      <Section title="About this workspace"><Form key={workspace.id + workspace.status} submit="Save workspace" done="Workspace saved" disabled={!canManage} onSubmit={(values) => patch({
        name: values.name, description: values.description, heartbeatTimeoutSeconds: Number(values.offline), defaultClaimLeaseSeconds: Math.round(Number(values.lease) * 60),
      })}>
        <Field label="Name" wide><input name="name" required minLength={2} maxLength={100} defaultValue={workspace.name} disabled={!canManage} /></Field>
        <Field label="Description" wide><textarea name="description" maxLength={500} defaultValue={workspace.description} disabled={!canManage} /></Field>
        <Field label="Agents go offline after, in seconds" hint="Counted from an agent's last sign of life."><input name="offline" type="number" min={5} max={86400} required defaultValue={workspace.heartbeatTimeoutSeconds} disabled={!canManage} /></Field>
        <Field label="Files stay claimed for, in minutes" hint="Agents can ask for longer or shorter."><input name="lease" type="number" min={1} max={1440} step="any" required defaultValue={Math.max(1, workspace.defaultClaimLeaseSeconds / 60)} disabled={!canManage} /></Field>
      </Form></Section>
      {(workspace.role === 'Owner' || workspace.role === 'Admin') && <Section title="Archive or delete"><div className="section-body stack-tight">
        <p className="muted">An archived workspace can be read but not changed, and you can restore it at any time.</p>
        <div className="actions">
          <Button busy={busy} onClick={() => run(() => patch({ status: workspace.status === 'active' ? 'archived' : 'active' }), workspace.status === 'active' ? 'Workspace archived' : 'Workspace restored')}>{workspace.status === 'active' ? 'Archive workspace' : 'Restore workspace'}</Button>
          {workspace.role === 'Owner' && <Button kind="danger" onClick={() => setDeleting(true)}>Delete workspace</Button>}
        </div>
      </div></Section>}
      {deleting && <Confirm title={`Delete ${workspace.name}?`} action="Delete workspace" text="Its projects, tasks, agents, handoffs and runs are deleted for everyone. The files in your project folders are not touched. This cannot be undone." onClose={() => setDeleting(false)} onConfirm={async () => {
        await send('DELETE', '');
        const app = useApp.getState();
        app.setWorkspaces(app.workspaces.filter((item) => item.id !== workspace.id));
        app.toast('Workspace deleted');
        navigate('/');
      }} />}
    </>
  );
}

const ROLES: Array<[WorkspaceRole, string]> = [['Viewer', 'Can look'], ['Member', 'Can work on tasks and start runs'], ['Admin', 'Can also manage agents and members'], ['Owner', 'Can do everything']];

export function MemberSettings() {
  const query = useData<{ members: Member[] }>('/members');
  const user = useApp((state) => state.user)!;
  const workspace = useWorkspace();
  const canManage = useCan('Admin');
  const { run, busy } = useAction();
  const [removing, setRemoving] = useState<Member | null>(null);
  const [added, setAdded] = useState(0);
  const roles = ROLES.filter(([role]) => role !== 'Owner' || workspace?.role === 'Owner');
  if (query.error && !query.data) return <Problem error={query.error} what="members" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="members" />;
  const self = removing?.userId === user.id;
  return (
    <>
      <Section title="Members"><ul>{query.data.members.map((member) => {
        const locked = !canManage || (member.role === 'Owner' && workspace?.role !== 'Owner');
        return <li key={member.id} className="row member-row"><span><span className="row-title">{member.userName}{member.userId === user.id && ' (you)'}</span><span className="muted block">{member.userEmail}</span></span>
          {locked ? <span>{member.role}</span> : <select aria-label={`Role of ${member.userName}`} value={member.role} disabled={busy} onChange={(event) => run(() => send('PATCH', `/members/${member.userId}`, { role: event.target.value }), 'Role changed')}>{roles.map(([role]) => <option key={role}>{role}</option>)}</select>}
          {(member.userId === user.id || !locked) && <Button kind="quiet" onClick={() => setRemoving(member)}>{member.userId === user.id ? 'Leave' : 'Remove'}</Button>}</li>;
      })}</ul></Section>
      {canManage && <Section title="Add someone"><Form key={added} submit="Add member" done="Member added" onDone={() => setAdded(added + 1)} onSubmit={(values) => send('POST', '/members', values)}>
        <Field label="Email" hint="They need a DevRelay account on this computer first."><input name="email" type="email" required /></Field>
        <Field label="Role"><select name="role" defaultValue="Member">{roles.map(([role, what]) => <option key={role} value={role}>{role}: {what.toLowerCase()}</option>)}</select></Field>
      </Form></Section>}
      {removing && <Confirm title={self ? 'Leave this workspace?' : `Remove ${removing.userName}?`} action={self ? 'Leave workspace' : 'Remove member'} text={self ? 'You will not see it again unless someone adds you back.' : 'They lose access at once. What they did here stays.'} onClose={() => setRemoving(null)} onConfirm={async () => {
        await send('DELETE', `/members/${removing.userId}`);
        if (self) { queryClient.clear(); const app = useApp.getState(); app.setWorkspaces((await request<{ workspaces: Workspace[] }>('GET', '/workspaces')).workspaces); }
      }} />}
    </>
  );
}

export function AppSettings() {
  const query = useQuery({ queryKey: ['runtime'], queryFn: () => request<Runtime>('GET', '/desktop/runtime') });
  if (query.error) return <Problem error={query.error} what="app details" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="app details" />;
  const runtime = query.data;
  return (
    <>
      <Section title="Runs"><Form submit="Save limit" done="Limit saved" onSubmit={async (values) => { queryClient.setQueryData(['runtime'], { ...runtime, ...(await request<Partial<Runtime>>('PUT', '/desktop/preferences', { defaultExecutionTimeoutSeconds: Math.round(Number(values.minutes) * 60) })) }); }}>
        <Field label="Usual time limit for a run, in minutes" wide><input name="minutes" type="number" min={1} max={60} required defaultValue={Math.max(1, Math.round((runtime.preferences.defaultExecutionTimeoutSeconds ?? 600) / 60))} /></Field>
      </Form></Section>
      <Section title="About"><dl className="facts">
        <dt>Version</dt><dd>{runtime.appVersion}{runtime.isDesktopApp ? ', desktop app' : ', in the browser'}</dd><dt>Node.js</dt><dd>{runtime.nodeVersion}</dd>
        <dt>Your data</dt><dd><code>{runtime.databasePath}</code></dd><dt>Now</dt><dd>{fullTime(new Date().toISOString())}</dd>
      </dl></Section>
    </>
  );
}
