import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { send } from '../lib/api';
import { useAction, useAgents, useData } from '../lib/data';
import { count, day } from '../lib/format';
import { useCan } from '../lib/store';
import { Project, Task, TASK_MOVES, TASK_PRIORITIES, TASK_STATUSES, TaskStatus } from '../lib/types';
import { Button, Tabs } from '../ui/controls';
import { AgentName, Bullet, Empty, Loading, PageHead, Priority, Problem, TaskMark, When } from '../ui/marks';
import { useOpenFromLink } from '../ui/useOpenFromLink';
import { TaskDialog } from './TaskDialog';

const LANES: Array<{ name: string; statuses: TaskStatus[]; drop: TaskStatus[] }> = [
  { name: 'To do', statuses: ['Backlog', 'Ready'], drop: ['Ready', 'Backlog'] },
  { name: 'Under way', statuses: ['Claimed', 'In Progress'], drop: ['In Progress', 'Claimed'] },
  { name: 'Blocked', statuses: ['Blocked'], drop: ['Blocked'] },
  { name: 'In review', statuses: ['In Review'], drop: ['In Review'] },
  { name: 'Done', statuses: ['Completed', 'Cancelled'], drop: ['Completed'] },
];
const DONE_SHOWN = 12;

export function Tasks() {
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? '';
  const set = (key: string, value: string) => setParams((old) => {
    if (value) old.set(key, value); else old.delete(key);
    return old;
  }, { replace: true });
  const tasks = useData<{ tasks: Task[] }>('/tasks');
  const projects = useData<{ projects: Project[] }>('/projects').data?.projects ?? [];
  const agents = useAgents();
  const canEdit = useCan('Member');
  const [creating, setCreating] = useOpenFromLink();
  const [dragged, setDragged] = useState<Task | null>(null);
  const { run } = useAction();
  const view = get('view') === 'list' || get('status') ? 'list' : 'board';

  if (tasks.error && !tasks.data) return <Problem error={tasks.error} what="tasks" retry={() => tasks.refetch()} />;
  if (!tasks.data) return <Loading what="tasks" />;
  const words = get('q').toLowerCase();
  const all = tasks.data.tasks;
  const shown = all.filter((task) =>
    (!get('project') || task.projectId === get('project')) &&
    (!get('agent') || (get('agent') === 'none' ? !task.assignedAgentId : task.assignedAgentId === get('agent'))) &&
    (!get('priority') || task.priority === get('priority')) &&
    (view === 'board' || !get('status') || task.status === get('status')) &&
    (!words || `${task.title} ${task.description} ${task.labels.join(' ')}`.toLowerCase().includes(words)));
  const move = (task: Task, status: TaskStatus) => run(() => send('PATCH', `/tasks/${task.id}/status`, { status }), `Moved to ${status}`);
  const target = (lane: (typeof LANES)[number]) => dragged && !lane.statuses.includes(dragged.status)
    ? lane.drop.find((status) => TASK_MOVES[dragged.status].includes(status)) : undefined;

  return (
    <>
      <PageHead title="Tasks">
        <Tabs label="View" value={view} onChange={(value) => { set('status', ''); set('view', value === 'list' ? 'list' : ''); }} options={[['board', 'Board'], ['list', 'List']]} />
        {canEdit && <Button kind="solid" icon={<Plus size={17} />} onClick={() => setCreating(true)}>New task</Button>}
      </PageHead>
      {all.length > 0 && (
        <div className="filters">
          <input className="grow" type="search" aria-label="Search tasks" placeholder="Search tasks" value={get('q')} onChange={(event) => set('q', event.target.value)} />
          <select aria-label="Project" value={get('project')} onChange={(event) => set('project', event.target.value)}>
            <option value="">All projects</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <select aria-label="Agent" value={get('agent')} onChange={(event) => set('agent', event.target.value)}>
            <option value="">All agents</option><option value="none">No agent</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}
          </select>
          <select aria-label="Priority" value={get('priority')} onChange={(event) => set('priority', event.target.value)}>
            <option value="">Any priority</option>{TASK_PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
          </select>
          {view === 'list' && (
            <select aria-label="Status" value={get('status')} onChange={(event) => { set('view', 'list'); set('status', event.target.value); }}>
              <option value="">Any status</option>{TASK_STATUSES.map((status) => <option key={status}>{status}</option>)}
            </select>
          )}
        </div>
      )}
      {all.length === 0 ? (
        <div className="sheet"><Empty title="No tasks yet" action={canEdit && <Button kind="solid" onClick={() => setCreating(true)}>New task</Button>}>Write down one piece of work, and any agent can claim it.</Empty></div>
      ) : shown.length === 0 ? (
        <div className="sheet"><Empty title="No tasks match" action={<Button onClick={() => setParams(view === 'list' ? { view: 'list' } : {}, { replace: true })}>Clear filters</Button>} /></div>
      ) : view === 'board' ? (
        <div className="board">
          {LANES.map((lane) => {
            const cards = shown.filter((task) => lane.statuses.includes(task.status))
              .sort((a, b) => lane.name === 'Done' ? b.updatedAt.localeCompare(a.updatedAt) : TASK_PRIORITIES.indexOf(a.priority) - TASK_PRIORITIES.indexOf(b.priority));
            const visible = lane.name === 'Done' ? cards.slice(0, DONE_SHOWN) : cards;
            const drop = target(lane);
            return (
              <section key={lane.name} className={`lane${drop ? ' lane-open' : ''}`} aria-label={lane.name}
                onDragOver={(event) => { if (drop) event.preventDefault(); }}
                onDrop={() => { if (drop) void move(dragged!, drop); setDragged(null); }}>
                <h2>{lane.name}<span className="num muted">{cards.length}</span></h2>
                <ul>
                  {visible.map((task) => <li key={task.id}><Card task={task} canEdit={canEdit} onMove={(status) => move(task, status)} onDrag={setDragged} /></li>)}
                </ul>
                {cards.length > visible.length && <Link to="/tasks?view=list&status=Completed">Show all {cards.length}</Link>}
              </section>
            );
          })}
        </div>
      ) : (
        <section className="section" aria-label="Task list">
          <ul>{shown.map((task) => (
            <li key={task.id}><Link className="row task-row" to={`/tasks/${task.id}`}>
              <TaskMark status={task.status} /><span className="row-title">{task.title}</span><Priority value={task.priority} />
              <AgentName id={task.assignedAgentId} name={task.assignedAgentName} plain /><span className="muted"><When iso={task.updatedAt} /></span>
            </Link></li>
          ))}</ul>
        </section>
      )}
      {creating && <TaskDialog projects={projects} projectId={get('project')} onClose={() => setCreating(false)} />}
    </>
  );
}

function Card({ task, canEdit, onMove, onDrag }: { task: Task; canEdit: boolean; onMove(status: TaskStatus): void; onDrag(task: Task | null): void }) {
  const late = task.dueDate && !['Completed', 'Cancelled'].includes(task.status) && Date.parse(task.dueDate) < Date.now();
  return (
    <article className="card" draggable={canEdit} onDragStart={() => onDrag(task)} onDragEnd={() => onDrag(null)}>
      <h3><Link to={`/tasks/${task.id}`} draggable={false}>{task.title}</Link></h3>
      <p className="card-meta">
        <Priority value={task.priority} />
        {task.dueDate && <span className={late ? 'tone-bad' : 'muted'}>{late ? 'Was due' : 'Due'} {day(task.dueDate)}</span>}
        {task.isBlockedByDependencies && <span className="tone-warn">Waits for {count(task.dependencies.filter((d) => d.dependsOnStatus !== 'Completed').length, 'task')}</span>}
      </p>
      <div className="card-foot">
        {canEdit ? (
          <select aria-label={`Status of ${task.title}`} value={task.status} onChange={(event) => onMove(event.target.value as TaskStatus)}>
            <option>{task.status}</option>{TASK_MOVES[task.status].map((status) => <option key={status}>{status}</option>)}
          </select>
        ) : <TaskMark status={task.status} />}
        {task.assignedAgentId && task.assignedAgentName && <span title={task.assignedAgentName}><Bullet id={task.assignedAgentId} name={task.assignedAgentName} small /><span className="sr">{task.assignedAgentName}</span></span>}
      </div>
    </article>
  );
}
