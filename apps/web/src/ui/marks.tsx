import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, errorText } from '../lib/api';
import { useAgents } from '../lib/data';
import { ago, fullTime, RUN_LABEL, useNow } from '../lib/format';
import { Agent, isActiveRun, RunStatus, TaskPriority, TaskStatus } from '../lib/types';
import { Button } from './controls';

const LINES = 8;
/** Each agent keeps one line colour, given out in the order the agents joined. */
export function lineOf(agentId: string, agents: Agent[]): number {
  const order = [...agents].sort((a, b) => a.registeredAt.localeCompare(b.registeredAt) || a.id.localeCompare(b.id));
  const index = order.findIndex((agent) => agent.id === agentId);
  return index < 0 ? 0 : (index % LINES) + 1;
}
function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean);
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return ((words[0]?.[0] ?? '?') + last).toUpperCase();
}
export function Bullet({ id, name, small }: { id: string; name: string; small?: boolean }) {
  const line = lineOf(id, useAgents());
  return <span className={`bullet line-${line}${small ? ' bullet-small' : ''}`} aria-hidden="true">{initials(name)}</span>;
}
export function AgentName({ id, name, plain }: { id: string | null; name: string | null; plain?: boolean }) {
  if (!id || !name) return <span className="muted">No agent</span>;
  return (
    <span className="agent-name">
      <Bullet id={id} name={name} small />
      {plain ? <span>{name}</span> : <Link to={`/agents/${id}`}>{name}</Link>}
    </span>
  );
}

const TASK_SHAPE: Record<TaskStatus, ReactNode> = {
  Backlog: <circle cx="8" cy="8" r="5.5" className="hollow" strokeDasharray="2.4 2.2" />,
  Ready: <circle cx="8" cy="8" r="5.5" className="hollow" />,
  Claimed: <><circle cx="8" cy="8" r="5.5" className="hollow" /><circle cx="8" cy="8" r="2.4" className="full" /></>,
  'In Progress': <><circle cx="8" cy="8" r="5.5" className="hollow" /><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" className="full" /></>,
  Blocked: <><rect x="1.8" y="1.8" width="12.4" height="12.4" rx="2" className="full" /><path d="M4.8 8h6.4" className="cut" /></>,
  'In Review': <><circle cx="8" cy="8" r="5.5" className="hollow" /><path d="M8 2.5a5.5 5.5 0 1 1-5.5 5.5H8z" className="full" /></>,
  Completed: <><circle cx="8" cy="8" r="6.3" className="full" /><path d="M5 8.2l2.1 2.1L11 6.2" className="cut" /></>,
  Cancelled: <><circle cx="8" cy="8" r="5.5" className="hollow" /><path d="M4.2 11.8l7.6-7.6" className="hollow" /></>,
};
const TASK_TONE: Partial<Record<TaskStatus, string>> = { Blocked: 'bad', Completed: 'good', Cancelled: 'faint', Backlog: 'faint' };
export function TaskMark({ status, label = true }: { status: TaskStatus; label?: boolean }) {
  return (
    <span className={`mark tone-${TASK_TONE[status] ?? 'ink'}`}>
      <svg viewBox="0 0 16 16" width="16" height="16" role={label ? undefined : 'img'} aria-label={label ? undefined : status} aria-hidden={label || undefined}>
        {TASK_SHAPE[status]}
      </svg>
      {label && status}
    </span>
  );
}

const RUN_TONE: Record<RunStatus, string> = {
  queued: 'ink', starting: 'ink', running: 'ink', completed: 'good', failed: 'bad', cancelled: 'faint', timed_out: 'bad', interrupted: 'bad',
};
export function RunMark({ status }: { status: RunStatus }) {
  return (
    <span className={`mark tone-${RUN_TONE[status]}`}>
      {isActiveRun(status) ? (
        <span className="moving" aria-hidden="true" />
      ) : (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          {status === 'completed' ? TASK_SHAPE.Completed : status === 'cancelled' ? TASK_SHAPE.Cancelled : TASK_SHAPE.Blocked}
        </svg>
      )}
      {RUN_LABEL[status]}
    </span>
  );
}

export function Priority({ value }: { value: TaskPriority }) {
  return <span className={`priority priority-${value.toLowerCase()}`}>{value}</span>;
}

export function When({ iso }: { iso: string }) {
  const now = useNow();
  return <time dateTime={iso} title={fullTime(iso)}>{ago(iso, now)}</time>;
}

export function Loading({ what }: { what: string }) {
  return <p className="loading" role="status"><span className="spinner" aria-hidden="true" />Loading {what}</p>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <svg className="empty-track" viewBox="0 0 220 24" aria-hidden="true">
        <path d="M6 12h208" /><circle cx="6" cy="12" r="5" /><circle cx="110" cy="12" r="5" /><circle cx="214" cy="12" r="5" />
      </svg>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function Problem({ error, retry, what }: { error: unknown; retry?(): void; what: string }) {
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <div className="empty" role="alert">
      <h2>{missing ? `This ${what} no longer exists` : `Could not load ${what}`}</h2>
      <p>{missing ? 'It may have been deleted, or it belongs to another workspace.' : errorText(error)}</p>
      {!missing && retry && <Button onClick={retry}>Try again</Button>}
    </div>
  );
}

export function PageHead({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: [string, string] }) {
  return (
    <header className="page-head">
      <div>
        {back && <Link className="back" to={back[0]}>{back[1]}</Link>}
        <h1>{title}</h1>
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="section" aria-label={title}>
      <div className="section-head"><h2>{title}</h2>{aside}</div>
      {children}
    </section>
  );
}
