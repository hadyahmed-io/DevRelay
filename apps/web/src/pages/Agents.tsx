import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Play, Plus } from 'lucide-react';
import { send } from '../lib/api';
import { refresh, useData } from '../lib/data';
import { commas, count, fullTime } from '../lib/format';
import { useCan } from '../lib/store';
import { ActivityEvent, Agent, ApiKey, FileClaim, Project, Task } from '../lib/types';
import { Button, Confirm, CopyText, Dialog, Field, Form } from '../ui/controls';
import { AgentName, Bullet, Empty, Loading, PageHead, Priority, Problem, Section, TaskMark, When } from '../ui/marks';
import { useOpenFromLink } from '../ui/useOpenFromLink';
import { StartRun } from '../shell/StartRun';

export function Agents() {
  const query = useData<{ agents: Agent[] }>('/agents');
  const canManage = useCan('Admin');
  const [adding, setAdding] = useOpenFromLink();
  if (query.error && !query.data) return <Problem error={query.error} what="agents" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="agents" />;
  const { agents } = query.data;
  const add = canManage && <Button kind="solid" icon={<Plus size={17} />} onClick={() => setAdding(true)}>Add an agent</Button>;
  return (
    <>
      <PageHead title="Agents">{add}</PageHead>
      <section className="section" aria-label="Agent list">
        {agents.length === 0
          ? <Empty title="No agents yet" action={add}>An agent is one coding assistant with its own name and key. Add one for each assistant that works on your code.</Empty>
          : <ul>{agents.map((agent) => (
              <li key={agent.id}><Link className="row agent-row" to={`/agents/${agent.id}`}>
                <Bullet id={agent.id} name={agent.displayName} />
                <span><span className="row-title">{agent.displayName}</span><span className="muted block">{agent.roleDescription || agent.projectName || 'Any project'}</span></span>
                <Status agent={agent} />
                <span className="muted">{agent.currentTaskTitle ?? 'No task'}</span>
                <span className="muted">{agent.activeClaimsCount ? count(agent.activeClaimsCount, 'file') : ''}</span>
              </Link></li>
            ))}</ul>}
      </section>
      {adding && <AgentDialog onClose={() => setAdding(false)} />}
    </>
  );
}

function Status({ agent }: { agent: Agent }) {
  const tone = { Working: 'good', Online: 'good', Idle: 'ink', Blocked: 'bad', Offline: 'faint' }[agent.status];
  return (
    <span className={`tone-${tone} agent-status`}><strong>{agent.status}</strong>
      {agent.status === 'Offline' && <span className="muted block">{agent.lastHeartbeatAt ? <>Seen <When iso={agent.lastHeartbeatAt} /></> : 'Never connected'}</span>}
    </span>
  );
}

const TYPES = [['google-antigravity-cli', 'Antigravity', 'antigravity'], ['openai-codex-cli', 'Codex', 'codex'], ['', 'Another assistant', 'custom']];

function AgentDialog({ agent, onClose }: { agent?: Agent; onClose(): void }) {
  const projects = useData<{ projects: Project[] }>('/projects').data?.projects;
  const [key, setKey] = useState('');
  if (key) return <NewKey raw={key} onClose={onClose} />;
  if (!projects) return <Dialog title={agent ? 'Edit agent' : 'Add an agent'} onClose={onClose}><Loading what="projects" /></Dialog>;
  return (
    <Dialog title={agent ? 'Edit agent' : 'Add an agent'} onClose={onClose}>
      <Form submit={agent ? 'Save agent' : 'Add agent'} done={agent ? 'Agent saved' : undefined} onCancel={onClose}
        onSubmit={async (values) => {
          const type = TYPES.find(([id]) => id === values.tool)!;
          const body = {
            displayName: values.name,
            providerId: values.tool || null,
            agentType: agent && (agent.providerId ?? '') === values.tool ? agent.agentType : type[2],
            projectId: values.project || null,
            roleDescription: values.role,
            capabilities: commas(values.skills),
          };
          if (agent) { await send('PATCH', `/agents/${agent.id}`, body); onClose(); }
          else setKey((await send<{ rawApiKey: string }>('POST', '/agents', body)).rawApiKey);
        }}>
        <Field label="Name"><input name="name" required minLength={2} maxLength={100} defaultValue={agent?.displayName} data-autofocus /></Field>
        <Field label="Works through" hint="DevRelay can start Antigravity and Codex itself."><select name="tool" defaultValue={agent?.providerId ?? ''}>{TYPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
        <Field label="Role" wide><input name="role" maxLength={500} placeholder="For example: reviews and tests" defaultValue={agent?.roleDescription} /></Field>
        <Field label="Project"><select name="project" defaultValue={agent?.projectId ?? ''}><option value="">Any project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></Field>
        <Field label="Skills" hint="Separate them with commas."><input name="skills" defaultValue={agent?.capabilities.join(', ')} /></Field>
      </Form>
    </Dialog>
  );
}

function NewKey({ raw, onClose }: { raw: string; onClose(): void }) {
  return (
    <Dialog title="Copy the agent's key now" onClose={onClose}>
      <div className="form-body">
        <p>This is the only time DevRelay shows it. The agent sends this key to prove who it is.</p>
        <CopyText text={raw} label="Agent key" />
      </div>
      <footer className="form-foot"><Button kind="solid" onClick={() => { onClose(); void refresh(); }}>I have copied it</Button></footer>
    </Dialog>
  );
}

export function AgentPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const query = useData<{ agent: Agent; tasks: Task[]; activeClaims: FileClaim[]; recentActivity: ActivityEvent[] }>(`/agents/${id}`);
  const keys = useData<{ apiKeys: ApiKey[] }>('/api-keys').data?.apiKeys.filter((key) => key.agentId === id && !key.revokedAt) ?? [];
  const canManage = useCan('Admin');
  const canRun = useCan('Member');
  const [open, setOpen] = useState<'' | 'edit' | 'run' | 'delete' | 'key'>('');
  const [raw, setRaw] = useState('');
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const close = () => setOpen('');
  if (query.error) return <Problem error={query.error} what="agent" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="the agent" />;
  const { agent, tasks, activeClaims, recentActivity } = query.data;
  const current = tasks.filter((task) => !['Completed', 'Cancelled'].includes(task.status));
  return (
    <>
      <PageHead back={['/agents', 'Agents']} title={<span className="agent-title"><Bullet id={agent.id} name={agent.displayName} />{agent.displayName}</span>}>
        {agent.activeExecutionId ? <Link className="btn btn-solid" to={`/runs/${agent.activeExecutionId}`}>Watch its run</Link>
          : canRun && agent.providerId && <Button kind="solid" icon={<Play size={16} />} onClick={() => setOpen('run')}>Start a run</Button>}
        {canManage && <Button onClick={() => setOpen('edit')}>Edit</Button>}
      </PageHead>
      <div className="split">
        <div className="stack">
          <Section title="Its tasks" aside={<Link to={`/tasks?view=list&agent=${agent.id}`}>All its tasks</Link>}>
            {current.length === 0 ? <Empty title="No open tasks">Give it one from a task's page, or let it claim one.</Empty>
              : <ul>{current.map((task) => <li key={task.id}><Link className="row run-row" to={`/tasks/${task.id}`}><span className="row-title">{task.title}</span><TaskMark status={task.status} /><span className="muted">{task.projectName}</span><Priority value={task.priority} /></Link></li>)}</ul>}
          </Section>
          <Section title="Recent activity">
            {recentActivity.length === 0 ? <p className="section-body muted">Nothing yet.</p>
              : <ul className="history">{recentActivity.map((event) => <li key={event.id}><span>{event.title}{event.description && <span className="muted block">{event.description}</span>}</span><span className="muted"><When iso={event.createdAt} /></span></li>)}</ul>}
          </Section>
        </div>
        <div className="stack">
          <Section title="Details"><dl className="facts">
            <dt>Status</dt><dd><Status agent={agent} /></dd>
            <dt>Works through</dt><dd>{TYPES.find(([type]) => type === agent.providerId)?.[1] ?? agent.agentType}</dd>
            {agent.roleDescription && <><dt>Role</dt><dd>{agent.roleDescription}</dd></>}
            <dt>Project</dt><dd>{agent.projectId ? <Link to={`/projects/${agent.projectId}`}>{agent.projectName}</Link> : 'Any project'}</dd>
            {agent.capabilities.length > 0 && <><dt>Skills</dt><dd className="tags">{agent.capabilities.map((skill) => <span key={skill} className="tag">{skill}</span>)}</dd></>}
            <dt>Added</dt><dd>{fullTime(agent.registeredAt)}</dd>
          </dl></Section>
          {activeClaims.length > 0 && <Section title="Files in use"><ul className="paths section-body">{activeClaims.map((claim) => <li key={claim.id}><code>{claim.filePath}</code></li>)}</ul></Section>}
          <Section title="Keys" aside={canManage && <Button onClick={() => setOpen('key')}>New key</Button>}>
            {keys.length === 0 ? <p className="section-body muted">No working key, so this agent cannot connect.</p>
              : <ul>{keys.map((key) => (
                  <li key={key.id} className="row key-row"><span><span className="row-title">{key.name}</span><span className="muted block"><code>{key.keyPrefix}…</code> {key.lastUsedAt ? <>used <When iso={key.lastUsedAt} /></> : 'never used'}{key.expiresAt && <>, ends <When iso={key.expiresAt} /></>}</span></span>
                    {canManage && <Button kind="quiet" onClick={() => setRevoking(key)}>Turn off</Button>}</li>
                ))}</ul>}
          </Section>
          {canManage && <div className="actions"><Button kind="danger" onClick={() => setOpen('delete')}>Remove agent</Button></div>}
        </div>
      </div>
      {open === 'edit' && <AgentDialog agent={agent} onClose={close} />}
      {open === 'run' && <StartRun agentId={agent.id} onClose={close} />}
      {open === 'delete' && <Confirm title={`Remove ${agent.displayName}?`} action="Remove agent" done="Agent removed" onClose={close}
        text="Its keys stop working and its files are released. Its tasks stay, without an agent." onConfirm={async () => { await send('DELETE', `/agents/${agent.id}`); navigate('/agents'); }} />}
      {open === 'key' && (raw ? <NewKey raw={raw} onClose={() => { setRaw(''); close(); }} /> : (
        <Dialog title="New key" onClose={close}>
          <Form submit="Create key" onCancel={close} onSubmit={async (values) => setRaw((await send<{ rawApiKey: string }>('POST', '/api-keys', {
            name: values.name, agentId: agent.id, expiresInDays: values.days ? Number(values.days) : null,
          })).rawApiKey)}>
            <Field label="Name" hint="So you can tell keys apart later."><input name="name" required minLength={2} maxLength={100} data-autofocus /></Field>
            <Field label="Stops working after"><select name="days"><option value="">Never</option><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option></select></Field>
          </Form>
        </Dialog>
      ))}
      {revoking && <Confirm title={`Turn off "${revoking.name}"?`} action="Turn off key" done="Key turned off" text={<><AgentName id={agent.id} name={agent.displayName} plain /> can no longer connect with it. This cannot be undone.</>} onClose={() => setRevoking(null)} onConfirm={() => send('DELETE', `/api-keys/${revoking.id}`)} />}
    </>
  );
}
