import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAgents, useData } from '../lib/data';
import { clock, day } from '../lib/format';
import { ActivityEvent, FileClaim, Handoff, Project, Run, Task, TASK_STATUSES } from '../lib/types';
import { Tabs } from '../ui/controls';
import { AgentName, Empty, Loading, PageHead, Problem, Section, TaskMark } from '../ui/marks';

const KINDS = [['task.', 'Tasks'], ['agent.', 'Agents'], ['file.', 'Files'], ['handoff.', 'Handoffs'], ['message.', 'Messages'], ['execution.', 'Runs'], ['project.', 'Projects'], ['workspace.', 'Workspace'], ['apikey.', 'Keys']];

export function Activity() {
  const [view, setView] = useState<'log' | 'totals'>('log');
  return (
    <>
      <PageHead title="Activity"><Tabs label="View" value={view} onChange={setView} options={[['log', 'Log'], ['totals', 'Totals']]} /></PageHead>
      {view === 'log' ? <Log /> : <Totals />}
    </>
  );
}

function Log() {
  const [filters, setFilters] = useState({ eventType: '', projectId: '', agentId: '', fromDate: '', toDate: '' });
  const set = (key: string, value: string) => setFilters((old) => ({ ...old, [key]: value }));
  const params = new URLSearchParams({ limit: '300' });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, key === 'fromDate' ? new Date(`${value}T00:00:00`).toISOString() : key === 'toDate' ? new Date(`${value}T23:59:59.999`).toISOString() : value);
  }
  const query = useData<{ events: ActivityEvent[] }>(`/activity?${params}`);
  const projects = useData<{ projects: Project[] }>('/projects').data?.projects ?? [];
  const agents = useAgents();
  const events = query.data?.events;
  const days = new Map<string, ActivityEvent[]>();
  for (const event of events ?? []) {
    const date = new Date(event.createdAt).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });
    days.set(date, [...(days.get(date) ?? []), event]);
  }
  return (
    <>
      <div className="filters">
        <select aria-label="Kind" value={filters.eventType} onChange={(event) => set('eventType', event.target.value)}><option value="">Everything</option>{KINDS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        <select aria-label="Project" value={filters.projectId} onChange={(event) => set('projectId', event.target.value)}><option value="">All projects</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
        <select aria-label="Agent" value={filters.agentId} onChange={(event) => set('agentId', event.target.value)}><option value="">All agents</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select>
        <label className="inline">From <input type="date" value={filters.fromDate} max={filters.toDate || undefined} onChange={(event) => set('fromDate', event.target.value)} /></label>
        <label className="inline">To <input type="date" value={filters.toDate} min={filters.fromDate || undefined} onChange={(event) => set('toDate', event.target.value)} /></label>
      </div>
      {query.error && !events ? <Problem error={query.error} what="activity" retry={() => query.refetch()} /> : !events ? <Loading what="activity" />
        : events.length === 0 ? <div className="sheet"><Empty title="Nothing here">{Object.values(filters).some(Boolean) ? 'Nothing matches these filters.' : 'Everything your agents and teammates do is written here.'}</Empty></div>
        : <div className="stack">{[...days].map(([date, items]) => (
            <Section key={date} title={date}><ul>{items.map((event) => (
              <li key={event.id} className="row log-row"><span className="muted num">{clock(event.createdAt)}</span>
                <span><span className="row-title">{event.taskId ? <Link to={`/tasks/${event.taskId}`}>{event.title}</Link> : event.title}</span>{event.description && <span className="muted block">{event.description}</span>}</span>
                {event.agentId ? <AgentName id={event.agentId} name={event.agentName} /> : <span className="muted">{event.userName ?? 'DevRelay'}</span>}</li>
            ))}</ul></Section>
          ))}
          {events.length === 300 && <p className="muted">Showing the latest 300. Choose dates to see earlier ones.</p>}
        </div>}
    </>
  );
}

function Totals() {
  const tasks = useData<{ tasks: Task[] }>('/tasks');
  const claims = useData<{ claims: FileClaim[] }>('/file-claims').data?.claims ?? [];
  const handoffs = useData<{ handoffs: Handoff[] }>('/handoffs').data?.handoffs ?? [];
  const runs = useData<{ executions: Run[] }>('/executions?limit=500').data?.executions ?? [];
  const agents = useAgents();
  if (tasks.error && !tasks.data) return <Problem error={tasks.error} what="totals" retry={() => tasks.refetch()} />;
  if (!tasks.data) return <Loading what="totals" />;
  const all = tasks.data.tasks;
  const most = Math.max(1, ...TASK_STATUSES.map((status) => all.filter((task) => task.status === status).length));
  const weeks = Array.from({ length: 7 }, (_, index) => { const date = new Date(); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - 6 + index); return date; });
  const finished = weeks.map((date) => { const next = new Date(date); next.setDate(next.getDate() + 1); return all.filter((task) => task.status === 'Completed' && task.updatedAt >= date.toISOString() && task.updatedAt < next.toISOString()).length; });
  return (
    <div className="stack">
      <div className="halves">
        <Section title="Tasks by status"><ul className="bars">{TASK_STATUSES.map((status) => {
          const n = all.filter((task) => task.status === status).length;
          return <li key={status}><TaskMark status={status} /><span className="bar" aria-hidden="true"><span style={{ width: `${(n / most) * 100}%` }} /></span><span className="num">{n}</span></li>;
        })}</ul></Section>
        <Section title="Completed in the last 7 days"><ul className="bars bars-days">{weeks.map((date, index) => <li key={date.getTime()}><span>{day(date.getTime())}</span><span className="bar" aria-hidden="true"><span style={{ width: `${(finished[index] / Math.max(1, ...finished)) * 100}%` }} /></span><span className="num">{finished[index]}</span></li>)}</ul></Section>
      </div>
      <Section title="By agent">{agents.length === 0 ? <Empty title="No agents yet" /> : <div className="table-wrap" tabIndex={0} role="region" aria-label="Totals by agent"><table>
        <thead><tr><th scope="col">Agent</th><th scope="col">Open tasks</th><th scope="col">Completed</th><th scope="col">Runs</th><th scope="col">Failed runs</th><th scope="col">Files claimed</th><th scope="col">Handed off</th><th scope="col">Received</th></tr></thead>
        <tbody>{agents.map((agent) => {
          const own = all.filter((task) => task.assignedAgentId === agent.id);
          const ran = runs.filter((run) => run.agentId === agent.id);
          return <tr key={agent.id}><th scope="row"><AgentName id={agent.id} name={agent.displayName} /></th>
            {[own.filter((task) => !['Completed', 'Cancelled'].includes(task.status)).length, own.filter((task) => task.status === 'Completed').length, ran.length, ran.filter((run) => ['failed', 'timed_out', 'interrupted'].includes(run.status)).length,
              claims.filter((claim) => claim.agentId === agent.id).length, handoffs.filter((handoff) => handoff.fromAgentId === agent.id).length, handoffs.filter((handoff) => handoff.toAgentId === agent.id).length].map((n, index) => <td key={index}>{n}</td>)}</tr>;
        })}</tbody>
      </table></div>}</Section>
    </div>
  );
}
