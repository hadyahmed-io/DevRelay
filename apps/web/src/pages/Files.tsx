import { useState } from 'react';
import { Link } from 'react-router-dom';
import { send } from '../lib/api';
import { useAction, useAgents, useData } from '../lib/data';
import { duration, useNow } from '../lib/format';
import { useCan, useWorkspace } from '../lib/store';
import { ActivityEvent, FileClaim, Project, Task } from '../lib/types';
import { Button, Confirm, Dialog, Field, Form, Tabs } from '../ui/controls';
import { AgentName, Empty, Loading, PageHead, Problem, Section, When } from '../ui/marks';

type View = 'active' | 'past' | 'conflicts';
export function Files() {
  const [view, setView] = useState<View>('active');
  const [project, setProject] = useState('');
  const [agent, setAgent] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [releasing, setReleasing] = useState<FileClaim | null>(null);
  const claims = useData<{ claims: FileClaim[] }>('/file-claims');
  const conflicts = useData<{ events: ActivityEvent[] }>('/activity?eventType=file.conflict');
  const projects = useData<{ projects: Project[] }>('/projects').data?.projects ?? [];
  const agents = useAgents();
  const canEdit = useCan('Member');
  const now = useNow(5000);
  const { run, busy } = useAction();
  const mine = (item: { projectId: string | null; agentId: string | null }) => (!project || item.projectId === project) && (!agent || item.agentId === agent);
  const shown = (claims.data?.claims ?? []).filter((claim) => mine(claim) && (claim.status === 'active') === (view === 'active'));
  const failed = view === 'conflicts' ? conflicts : claims;
  const events = (conflicts.data?.events ?? []).filter(mine);

  return (
    <>
      <PageHead title="Files">{canEdit && <Button kind="solid" onClick={() => setClaiming(true)}>Claim a file</Button>}</PageHead>
      <div className="filters">
        <Tabs label="Show" value={view} onChange={setView} options={[['active', 'In use'], ['past', 'Past'], ['conflicts', 'Conflicts']]} />
        <select aria-label="Project" value={project} onChange={(event) => setProject(event.target.value)}><option value="">All projects</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <select aria-label="Agent" value={agent} onChange={(event) => setAgent(event.target.value)}><option value="">All agents</option>{agents.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select>
      </div>
      {failed.error && !failed.data ? <Problem error={failed.error} what="files" retry={() => failed.refetch()} /> : !failed.data ? <Loading what="files" /> : (
        <Section title={{ active: 'Files in use', past: 'Released and expired', conflicts: 'Refused claims' }[view]}>
          {view === 'conflicts' ? (events.length === 0 ? <Empty title="No conflicts">When an agent asks for a file another agent holds, it is refused and listed here.</Empty>
            : <ul>{events.map((event) => <li key={event.id} className="row claim-row"><span><span className="row-title">{event.title}</span><span className="muted block">{event.description}</span></span><AgentName id={event.agentId} name={event.agentName} /><span className="muted"><When iso={event.createdAt} /></span></li>)}</ul>)
            : shown.length === 0 ? <Empty title={view === 'active' ? 'No files are claimed' : 'No past claims'}>{view === 'active' ? 'An agent claims a file before changing it, so two agents never edit the same one.' : 'Claims move here when they are released or run out.'}</Empty>
              : <ul>{shown.map((claim) => (
                  <li key={claim.id} className="row claim-row">
                    <span><code className="path">{claim.filePath}</code><span className="muted block">{claim.taskId ? <Link to={`/tasks/${claim.taskId}`}>{claim.taskTitle}</Link> : claim.reason || claim.projectName}</span></span>
                    <AgentName id={claim.agentId} name={claim.agentName} />
                    {claim.status === 'active'
                      ? <span className="num">{duration(Date.parse(claim.expiresAt) - now)} left</span>
                      : <span className="muted">{{ released: 'Released', expired: 'Ran out', revoked: 'Taken back' }[claim.status]} <When iso={claim.releasedAt ?? claim.expiresAt} /></span>}
                    {canEdit && claim.status === 'active' && <span className="actions">
                      <Button busy={busy} onClick={() => run(() => send('POST', `/file-claims/${claim.id}/renew`, {}), 'Claim extended')}>Extend</Button>
                      <Button kind="quiet" onClick={() => setReleasing(claim)}>Release</Button>
                    </span>}
                  </li>
                ))}</ul>}
        </Section>
      )}
      {claiming && <ClaimDialog projects={projects} onClose={() => setClaiming(false)} />}
      {releasing && <Confirm title="Release this file?" action="Release file" done="File released" onClose={() => setReleasing(null)}
        text={`${releasing.agentName} may still be changing ${releasing.filePath}. Once released, any agent can claim it.`} onConfirm={() => send('DELETE', `/file-claims/${releasing.id}`)} />}
    </>
  );
}

function ClaimDialog({ projects, onClose }: { projects: Project[]; onClose(): void }) {
  const agents = useAgents();
  const tasks = useData<{ tasks: Task[] }>('/tasks').data?.tasks ?? [];
  const lease = useWorkspace()?.defaultClaimLeaseSeconds ?? 1800;
  const [project, setProject] = useState(projects[0]?.id ?? '');
  if (!projects.length || !agents.length) return <Dialog title="Claim a file" onClose={onClose}><Empty title={projects.length ? 'Add an agent first' : 'Add a project first'}>A claim says which agent holds which file in a project.</Empty></Dialog>;
  return (
    <Dialog title="Claim a file" onClose={onClose}>
      <Form submit="Claim file" done="File claimed" onCancel={onClose} onDone={onClose} onSubmit={(values) => send('POST', '/file-claims', {
        projectId: project, path: values.path, agentId: values.agent, taskId: values.task || null, reason: values.reason, leaseSeconds: Math.round(Number(values.minutes) * 60),
      })}>
        <Field label="File or folder" wide hint="The path from the project folder, for example src/auth/login.ts"><input name="path" className="mono" spellCheck={false} required maxLength={512} data-autofocus /></Field>
        <Field label="Project"><select value={project} onChange={(event) => setProject(event.target.value)}>{projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Agent"><select name="agent">{agents.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></Field>
        <Field label="Task"><select name="task"><option value="">None</option>{tasks.filter((task) => task.projectId === project).map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select></Field>
        <Field label="Minutes"><input name="minutes" type="number" min={1} max={1440} required defaultValue={Math.max(1, Math.round(lease / 60))} /></Field>
        <Field label="Reason" wide><input name="reason" maxLength={500} /></Field>
      </Form>
    </Dialog>
  );
}
