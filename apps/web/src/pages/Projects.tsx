import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { request, send } from '../lib/api';
import { useAction, useData } from '../lib/data';
import { commas, count } from '../lib/format';
import { useCan } from '../lib/store';
import { ActivityEvent, Agent, FileClaim, Project, Task } from '../lib/types';
import { Button, Confirm, Dialog, Field, Form } from '../ui/controls';
import { FolderInput } from '../ui/FolderInput';
import { AgentName, Empty, Loading, PageHead, Priority, Problem, Section, TaskMark, When } from '../ui/marks';
import { useOpenFromLink } from '../ui/useOpenFromLink';
import { StartRun } from '../shell/StartRun';

const STATE = { active: 'Active', paused: 'Paused', completed: 'Completed', archived: 'Archived' };

export function Projects() {
  const query = useData<{ projects: Project[] }>('/projects');
  const [adding, setAdding] = useOpenFromLink();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const canEdit = useCan('Member');
  if (query.error && !query.data) return <Problem error={query.error} what="projects" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="projects" />;
  const all = query.data.projects;
  const words = search.toLowerCase();
  const shown = all.filter((project) => (!status || project.status === status) && (!words || `${project.name} ${project.description} ${project.techTags.join(' ')}`.toLowerCase().includes(words)));
  const add = canEdit && <Button kind="solid" icon={<Plus size={17} />} onClick={() => setAdding(true)}>Add a project</Button>;
  return (
    <>
      <PageHead title="Projects">{add}</PageHead>
      {all.length > 0 && <div className="filters">
        <input className="grow" type="search" aria-label="Search projects" placeholder="Search by name or technology" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Any status</option>{Object.entries(STATE).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
      </div>}
      <section className="section" aria-label="Project list">
        {all.length === 0 ? <Empty title="No projects yet" action={add}>A project is a folder of code your agents share.</Empty>
          : shown.length === 0 ? <Empty title="No projects match" />
          : <ul>{shown.map((project) => (
              <li key={project.id}><Link className="row project-row" to={`/projects/${project.id}`}>
                <span><span className="row-title">{project.name}</span>{project.workspacePath ? <code className="muted block">{project.workspacePath}</code> : <span className="muted block">No folder chosen</span>}</span>
                <span>{project.taskCount ? `${project.completedTaskCount} of ${count(project.taskCount, 'task')} done` : 'No tasks'}</span>
                <span className="muted">{count(project.agentCount, 'agent')}</span><span className="muted">{project.activeExecutionCount ? 'Run in progress' : STATE[project.status]}</span>
              </Link></li>
            ))}</ul>}
      </section>
      {adding && <ProjectDialog onClose={() => setAdding(false)} />}
    </>
  );
}

function ProjectDialog({ project, onClose }: { project?: Project; onClose(): void }) {
  const navigate = useNavigate();
  return (
    <Dialog title={project ? 'Edit project' : 'Add a project'} onClose={onClose}>
      <Form submit={project ? 'Save project' : 'Add project'} done={project ? 'Project saved' : 'Project added'} onCancel={onClose} onSubmit={async (values) => {
        const body = { name: values.name, description: values.description, workspacePath: values.folder || null, repositoryUrl: values.repository || null, defaultBranch: values.branch || 'main', techTags: commas(values.tags), status: values.status };
        const { project: saved } = await send<{ project: Project }>(project ? 'PATCH' : 'POST', project ? `/projects/${project.id}` : '/projects', body);
        if (!project) navigate(`/projects/${saved.id}`);
        onClose();
      }}>
        <Field label="Name" wide><input name="name" required minLength={2} maxLength={120} defaultValue={project?.name} data-autofocus /></Field>
        <Field label="Folder" wide hint="Runs work inside this folder."><FolderInput name="folder" defaultValue={project?.workspacePath ?? ''} /></Field>
        <Field label="Description" wide><textarea name="description" maxLength={2000} defaultValue={project?.description} /></Field>
        <Field label="Repository"><input name="repository" placeholder="https://" maxLength={500} defaultValue={project?.repositoryUrl ?? ''} /></Field>
        <Field label="Main branch"><input name="branch" className="mono" maxLength={100} defaultValue={project?.defaultBranch ?? 'main'} /></Field>
        <Field label="Technologies" hint="Separate them with commas."><input name="tags" defaultValue={project?.techTags.join(', ')} /></Field>
        <Field label="Status"><select name="status" defaultValue={project?.status ?? 'active'}>{Object.entries(STATE).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
      </Form>
    </Dialog>
  );
}

export function ProjectPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const query = useData<{ project: Project; tasks: Task[]; agents: Agent[]; fileClaims: FileClaim[]; recentActivity: ActivityEvent[] }>(`/projects/${id}`);
  const canEdit = useCan('Member');
  const canDelete = useCan('Admin');
  const { run, busy } = useAction();
  const [open, setOpen] = useState<'' | 'edit' | 'delete' | 'run'>('');
  const close = () => setOpen('');
  if (query.error) return <Problem error={query.error} what="project" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="the project" />;
  const { project, tasks, agents, fileClaims, recentActivity } = query.data;
  const current = tasks.filter((task) => !['Completed', 'Cancelled'].includes(task.status));
  const web = project.repositoryUrl?.startsWith('http');
  return (
    <>
      <PageHead title={project.name} back={['/projects', 'Projects']}>
        {canEdit && <><Button kind="solid" onClick={() => setOpen('run')}>Start a run</Button><Link className="btn btn-plain" to={`/tasks?new=1&project=${project.id}`}>New task</Link><Button onClick={() => setOpen('edit')}>Edit</Button></>}
      </PageHead>
      <div className="split">
        <div className="stack">
          {project.workspacePath && !project.workspacePathExists && <p className="note">The project's folder was not found. Edit the project to choose where it is now.</p>}
          <Section title="Open tasks" aside={<Link to={`/tasks?project=${project.id}`}>Open on the board</Link>}>
            {current.length === 0 ? <Empty title="No open tasks" /> : <ul>{current.map((task) => <li key={task.id}><Link className="row run-row" to={`/tasks/${task.id}`}><span className="row-title">{task.title}</span><TaskMark status={task.status} /><AgentName id={task.assignedAgentId} name={task.assignedAgentName} plain /><Priority value={task.priority} /></Link></li>)}</ul>}
          </Section>
          <Section title="Recent activity">{recentActivity.length === 0 ? <p className="section-body muted">Nothing yet.</p> : <ul className="history">{recentActivity.map((event) => <li key={event.id}><span>{event.title}</span><span className="muted"><When iso={event.createdAt} /></span></li>)}</ul>}</Section>
        </div>
        <div className="stack">
          <Section title="Details">
            {project.description && <p className="section-body prose">{project.description}</p>}
            <dl className="facts">
              <dt>Status</dt><dd>{STATE[project.status]}</dd>
              <dt>Folder</dt><dd>{project.workspacePath ? <code>{project.workspacePath}</code> : 'Not chosen'}</dd>
              {project.repositoryUrl && <><dt>Repository</dt><dd>{web ? <a href={project.repositoryUrl} target="_blank" rel="noreferrer">{project.repositoryUrl}</a> : <code>{project.repositoryUrl}</code>}</dd></>}
              <dt>Main branch</dt><dd><code>{project.defaultBranch}</code></dd>
              {project.techTags.length > 0 && <><dt>Technologies</dt><dd className="tags">{project.techTags.map((tag) => <span key={tag} className="tag">{tag}</span>)}</dd></>}
            </dl>
            {project.workspacePathExists && <div className="section-body"><Button busy={busy} onClick={() => run(() => request('POST', '/desktop/open-explorer', { path: project.workspacePath }))}>Open folder</Button></div>}
          </Section>
          <Section title="Agents">{agents.length === 0 ? <p className="section-body muted">No agent belongs only to this project.</p> : <ul>{agents.map((agent) => <li key={agent.id} className="row key-row"><AgentName id={agent.id} name={agent.displayName} /><span className="muted">{agent.status}</span></li>)}</ul>}</Section>
          {fileClaims.length > 0 && <Section title="Files in use"><ul>{fileClaims.map((claim) => <li key={claim.id} className="row"><code>{claim.filePath}</code><AgentName id={claim.agentId} name={claim.agentName} /></li>)}</ul></Section>}
          {canDelete && <div className="actions"><Button kind="danger" onClick={() => setOpen('delete')}>Delete project</Button></div>}
        </div>
      </div>
      {open === 'edit' && <ProjectDialog project={project} onClose={close} />}
      {open === 'run' && <StartRun projectId={project.id} onClose={close} />}
      {open === 'delete' && <Confirm title={`Delete ${project.name}?`} action="Delete project" done="Project deleted" onClose={close}
        text="Its tasks, handoffs and runs are deleted from DevRelay. The files in its folder are not touched. This cannot be undone." onConfirm={async () => { await send('DELETE', `/projects/${project.id}`); navigate('/projects'); }} />}
    </>
  );
}
