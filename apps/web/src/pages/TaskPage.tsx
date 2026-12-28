import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Play } from 'lucide-react';
import { send } from '../lib/api';
import { useAction, useAgents, useData } from '../lib/data';
import { fullTime } from '../lib/format';
import { useCan } from '../lib/store';
import { ActivityEvent, FileClaim, Handoff, isActiveRun, Project, Run, Task, TASK_MOVES, TaskComment, TaskStatus } from '../lib/types';
import { Button, Check, Confirm, Dialog, Field, Form } from '../ui/controls';
import { AgentName, Loading, PageHead, Priority, Problem, RunMark, Section, TaskMark, When } from '../ui/marks';
import { StartRun } from '../shell/StartRun';
import { HandoffDialog } from './Handoffs';
import { TaskDialog } from './TaskDialog';

interface Detail { task: Task; comments: TaskComment[]; handoffs: Handoff[]; activeFileClaims: FileClaim[]; history: ActivityEvent[] }
type Open = '' | 'edit' | 'claim' | 'run' | 'handoff' | 'delete';

export function TaskPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const query = useData<Detail>(`/tasks/${id}`);
  const projects = useData<{ projects: Project[] }>('/projects').data?.projects ?? [];
  const runs = useData<{ executions: Run[] }>(`/executions?taskId=${id}`).data?.executions ?? [];
  const canEdit = useCan('Member');
  const { run, busy } = useAction();
  const [open, setOpen] = useState<Open>('');
  const close = () => setOpen('');
  if (query.error) return <Problem error={query.error} what="task" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="the task" />;
  const { task, comments, handoffs, activeFileClaims, history } = query.data;
  const finished = task.status === 'Completed' || task.status === 'Cancelled';
  const hasRun = runs.some((item) => isActiveRun(item.status));

  return (
    <>
      <PageHead title={task.title} back={['/tasks', 'Tasks']}>
        {canEdit && <>
          {!finished && <Button kind="solid" icon={<Play size={16} />} disabled={hasRun} onClick={() => setOpen('run')}>{hasRun ? 'Run in progress' : 'Start a run'}</Button>}
          {!finished && <Button onClick={() => setOpen('claim')}>Give to an agent</Button>}
          {task.assignedAgentId && <Button onClick={() => setOpen('handoff')}>Hand off</Button>}
          <Button onClick={() => setOpen('edit')}>Edit</Button>
        </>}
      </PageHead>
      <div className="split">
        <div className="stack">
          <Section title="The work">
            <div className="section-body stack-tight">
              <p className="prose">{task.description || <span className="muted">No description.</span>}</p>
              {task.acceptanceCriteria.length > 0 && <div><h3>Done when</h3><ul className="bullets">{task.acceptanceCriteria.map((item) => <li key={item}>{item}</li>)}</ul></div>}
              {task.instructions && <div><h3>Instructions</h3><p className="prose">{task.instructions}</p></div>}
              {task.relevantFiles.length > 0 && <div><h3>Files involved</h3><ul className="paths">{task.relevantFiles.map((file) => <li key={file}><code>{file}</code></li>)}</ul></div>}
              {task.dependencies.length > 0 && <div><h3>Waits for</h3><ul className="paths">{task.dependencies.map((item) => <li key={item.id}><TaskMark status={item.dependsOnStatus} label={false} /> <Link to={`/tasks/${item.dependsOnTaskId}`}>{item.dependsOnTitle}</Link></li>)}</ul></div>}
            </div>
          </Section>
          {runs.length > 0 && <Section title="Runs"><ul>{runs.map((item) => (
            <li key={item.id}><Link className="row run-row" to={`/runs/${item.id}`}><span className="row-title">{item.agentName ?? 'No agent'}</span><RunMark status={item.status} /><span className="muted">{item.resultSummary.slice(0, 160) || item.errorMessage}</span><span className="muted"><When iso={item.startedAt} /></span></Link></li>
          ))}</ul></Section>}
          {handoffs.length > 0 && <Section title="Handoffs"><ul>{handoffs.map((handoff) => (
            <li key={handoff.id}><Link className="row" to={`/handoffs/${handoff.id}`}><span className="row-title">{handoff.fromAgentName} to {handoff.toAgentName ?? 'any agent'}</span><p className="muted">{handoff.summary}</p></Link></li>
          ))}</ul></Section>}
          <Section title="Comments">
            <ul className="comments">
              {comments.map((comment) => (
                <li key={comment.id}>
                  <p><strong>{comment.authorAgentId ? <AgentName id={comment.authorAgentId} name={comment.authorAgentName} /> : comment.authorUserName ?? 'Someone'}</strong> <span className="muted"><When iso={comment.createdAt} /></span></p>
                  <p className="prose">{comment.content}</p>
                </li>
              ))}
              {comments.length === 0 && <li className="muted">No comments yet.</li>}
            </ul>
            {canEdit && <Form key={comments.length} submit="Add comment" onSubmit={(values) => send('POST', `/tasks/${task.id}/comments`, { content: values.content })}>
              <Field label="Comment" wide><textarea name="content" required maxLength={4000} /></Field>
            </Form>}
          </Section>
        </div>
        <div className="stack">
          <Section title="Details">
            <dl className="facts">
              <dt>Status</dt>
              <dd>{canEdit ? (
                <select aria-label="Status" value={task.status} disabled={busy} onChange={(event) => run(() => send('PATCH', `/tasks/${task.id}/status`, { status: event.target.value }), `Moved to ${event.target.value}`)}>
                  <option>{task.status}</option>{TASK_MOVES[task.status].map((status: TaskStatus) => <option key={status}>{status}</option>)}
                </select>
              ) : <TaskMark status={task.status} />}</dd>
              <dt>Agent</dt><dd><AgentName id={task.assignedAgentId} name={task.assignedAgentName} /></dd>
              {task.assignments.filter((item) => item.status === 'active' && item.agentId !== task.assignedAgentId).map((item) => (
                <div key={item.id} className="facts-pair"><dt>{item.role === 'reviewer' ? 'Reviewer' : 'Also on it'}</dt><dd><AgentName id={item.agentId} name={item.agentName} /></dd></div>
              ))}
              <dt>Priority</dt><dd><Priority value={task.priority} /></dd>
              <dt>Project</dt><dd><Link to={`/projects/${task.projectId}`}>{task.projectName}</Link></dd>
              {task.dueDate && <><dt>Due</dt><dd>{new Date(task.dueDate).toLocaleDateString('en', { dateStyle: 'medium' })}</dd></>}
              {task.labels.length > 0 && <><dt>Labels</dt><dd className="tags">{task.labels.map((label) => <span key={label} className="tag">{label}</span>)}</dd></>}
              <dt>Created</dt><dd>{fullTime(task.createdAt)}{task.createdByUserName && ` by ${task.createdByUserName}`}</dd>
            </dl>
          </Section>
          {activeFileClaims.length > 0 && <Section title="Files in use"><ul>{activeFileClaims.map((claim) => <li key={claim.id} className="row"><code>{claim.filePath}</code><AgentName id={claim.agentId} name={claim.agentName} /></li>)}</ul></Section>}
          <Section title="History"><ul className="history">{history.slice(0, 20).map((event) => <li key={event.id}><span>{event.title}</span><span className="muted"><When iso={event.createdAt} /></span></li>)}</ul></Section>
          {canEdit && <div className="actions">
            <Button kind="quiet" busy={busy} onClick={() => run(() => send('PATCH', `/tasks/${task.id}`, { archived: !task.archived }), task.archived ? 'Task restored' : 'Task archived')}>{task.archived ? 'Restore task' : 'Archive task'}</Button>
            <Button kind="danger" onClick={() => setOpen('delete')}>Delete task</Button>
          </div>}
        </div>
      </div>
      {open === 'edit' && <TaskDialog projects={projects} task={task} onClose={close} />}
      {open === 'claim' && <ClaimDialog task={task} onClose={close} />}
      {open === 'run' && <StartRun taskId={task.id} onClose={close} />}
      {open === 'handoff' && <HandoffDialog task={task} onClose={close} />}
      {open === 'delete' && <Confirm title="Delete this task?" action="Delete task" done="Task deleted" onClose={close}
        text="Its comments and handoffs are deleted too. This cannot be undone. Archive it instead if you may want it back."
        onConfirm={async () => { await send('DELETE', `/tasks/${task.id}`); navigate('/tasks'); }} />}
    </>
  );
}

function ClaimDialog({ task, onClose }: { task: Task; onClose(): void }) {
  const agents = useAgents();
  return (
    <Dialog title="Give to an agent" onClose={onClose}>
      <Form submit="Give task" done="Task given" disabled={agents.length === 0} onCancel={onClose} onDone={onClose}
        onSubmit={(values) => send('POST', `/tasks/${task.id}/claim`, { agentId: values.agent, role: values.role, startImmediately: values.start === 'on' })}>
        <Field label="Agent" hint={agents.length === 0 ? 'Add an agent on the Agents page first.' : undefined}><select name="agent" required data-autofocus>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName} ({agent.status.toLowerCase()})</option>)}</select></Field>
        <Field label="Role"><select name="role"><option value="primary">Does the work</option><option value="collaborator">Helps</option><option value="reviewer">Reviews</option></select></Field>
        <Check name="start" label="Mark it as in progress now" />
      </Form>
    </Dialog>
  );
}
