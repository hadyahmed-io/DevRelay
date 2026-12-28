import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { request, send } from '../lib/api';
import { useAction, useAgents, useData } from '../lib/data';
import { count, duration, fullTime, RUN_LABEL, runName, useNow } from '../lib/format';
import { useCan } from '../lib/store';
import { isActiveRun, Project, PROVIDER_NAMES, Run, RunEvent, RunStatus } from '../lib/types';
import { Button, Check, Confirm } from '../ui/controls';
import { AgentName, Empty, Loading, PageHead, Problem, RunMark, Section, When } from '../ui/marks';
import { StartRun } from '../shell/StartRun';

const took = (run: Run, now: number) => duration(run.durationMs ?? (run.completedAt ? Date.parse(run.completedAt) : now) - Date.parse(run.startedAt));

export function Runs() {
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? '';
  const set = (key: string, value: string) => setParams((old) => { if (value) old.set(key, value); else old.delete(key); return old; }, { replace: true });
  const filters = new URLSearchParams({ limit: '200' });
  if (get('status')) filters.set('status', get('status'));
  if (get('agent')) filters.set('agentId', get('agent'));
  if (get('project')) filters.set('projectId', get('project'));
  const query = useData<{ executions: Run[] }>(`/executions?${filters}`);
  const projects = useData<{ projects: Project[] }>('/projects').data?.projects ?? [];
  const agents = useAgents();
  const now = useNow(5000);
  const canRun = useCan('Member');
  const [starting, setStarting] = useState(false);
  const filtered = Boolean(get('status') || get('agent') || get('project'));
  const list = query.data?.executions;
  return (
    <>
      <PageHead title="Runs" />
      <div className="filters">
        <select aria-label="Status" value={get('status')} onChange={(event) => set('status', event.target.value)}>
          <option value="">Any status</option>{(Object.keys(RUN_LABEL) as RunStatus[]).map((status) => <option key={status} value={status}>{RUN_LABEL[status]}</option>)}
        </select>
        <select aria-label="Agent" value={get('agent')} onChange={(event) => set('agent', event.target.value)}><option value="">All agents</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select>
        <select aria-label="Project" value={get('project')} onChange={(event) => set('project', event.target.value)}><option value="">All projects</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
      </div>
      {query.error && !list ? <Problem error={query.error} what="runs" retry={() => query.refetch()} /> : !list ? <Loading what="runs" /> : (
        <section className="section" aria-label="Run list">
          {list.length === 0 ? (filtered
            ? <Empty title="No runs match" action={<Button onClick={() => setParams({}, { replace: true })}>Clear filters</Button>} />
            : <Empty title="No runs yet" action={canRun && <Button kind="solid" onClick={() => setStarting(true)}>Start a run</Button>}>A run sends a task to Antigravity or Codex on this computer. You can watch it work and stop it at any time.</Empty>)
            : <ul>{list.map((run) => (
                <li key={run.id}><Link className="row runs-row" to={`/runs/${run.id}`}>
                  <RunMark status={run.status} /><span className="row-title">{runName(run)}</span>
                  {run.agentId ? <AgentName id={run.agentId} name={run.agentName} plain /> : <span>{PROVIDER_NAMES[run.providerId]}</span>}
                  <span className="num">{took(run, now)}</span><span className="muted"><When iso={run.startedAt} /></span>
                </Link></li>
              ))}</ul>}
        </section>
      )}
      {starting && <StartRun onClose={() => setStarting(false)} />}
    </>
  );
}

export function RunPage() {
  const { id } = useParams();
  const query = useData<{ execution: Run; events: RunEvent[] }>(`/executions/${id}`);
  const canRun = useCan('Member');
  const now = useNow(1000);
  const { run: act, busy } = useAction();
  const [again, setAgain] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [technical, setTechnical] = useState(false);
  if (query.error) return <Problem error={query.error} what="run" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="the run" />;
  const { execution: run, events } = query.data;
  const active = isActiveRun(run.status);
  const shown = technical ? events : events.filter((event) => event.stream !== 'stderr' && event.line.trim());
  return (
    <>
      <PageHead title={runName(run)} back={['/runs', 'Runs']}>
        {canRun && (active ? <Button kind="danger" onClick={() => setStopping(true)}>Stop run</Button> : <Button kind="solid" onClick={() => setAgain(true)}>Run again</Button>)}
      </PageHead>
      <div className="split">
        <div className="stack">
          {run.errorMessage && <p className="note note-bad" role="alert">{run.errorMessage}</p>}
          {!active && run.resultSummary && <Section title="Result"><div className="section-body"><p className="prose">{run.resultSummary}</p></div></Section>}
          <Section title="What it did" aside={<Check label="Technical output" checked={technical} onChange={(event) => setTechnical(event.target.checked)} />}>
            <Output events={shown} active={active} />
          </Section>
          <details className="section fold"><summary>What the agent was told</summary><pre className="told">{run.promptContext}</pre></details>
        </div>
        <div className="stack">
          <Section title="Details"><dl className="facts">
            <dt>Status</dt><dd><RunMark status={run.status} /></dd>
            <dt>Agent</dt><dd><AgentName id={run.agentId} name={run.agentName} /></dd>
            <dt>Tool</dt><dd>{PROVIDER_NAMES[run.providerId]}{run.permissions.model && `, ${run.permissions.model}`}</dd>
            {run.taskId && <><dt>Task</dt><dd><Link to={`/tasks/${run.taskId}`}>{run.taskTitle}</Link></dd></>}
            <dt>Project</dt><dd><Link to={`/projects/${run.projectId}`}>{run.projectName}</Link></dd>
            <dt>Started</dt><dd>{fullTime(run.startedAt)}</dd>
            <dt>{active ? 'Running for' : 'Took'}</dt><dd className="num">{took(run, now)}</dd>
            <dt>Limit</dt><dd>{duration(run.permissions.timeoutSeconds * 1000)}</dd>
            <dt>May</dt><dd>{['plan', 'read-only'].includes(run.permissions.mode) || !run.permissions.allowFileEdits ? 'Only read' : run.permissions.mode === 'auto' ? 'Change files and run commands' : 'Change files'}, {run.permissions.sandbox ? 'in the sandbox' : 'without the sandbox'}</dd>
            {run.exitCode !== null && <><dt>Exit code</dt><dd>{run.exitCode}</dd></>}
            <dt>Folder</dt><dd><code>{run.workingDirectory}</code></dd>
          </dl>
          <div className="section-body"><Button busy={busy} onClick={() => act(() => request('POST', '/desktop/open-explorer', { path: run.workingDirectory }))}>Open folder</Button></div></Section>
          {!active && <Section title={`Changed in this folder (${run.filesModified.length})`}>
            {run.filesModified.length ? <ul className="paths section-body">{run.filesModified.map((file) => <li key={file}><code>{file}</code></li>)}</ul> : <p className="section-body muted">No files changed in this folder. Changes made anywhere else are not listed.</p>}
          </Section>}
        </div>
      </div>
      {again && <StartRun taskId={run.taskId ?? ''} agentId={run.agentId ?? ''} projectId={run.projectId} onClose={() => setAgain(false)} />}
      {stopping && <Confirm title="Stop this run?" action="Stop run" text="The agent stops at once. Changes it already made to files stay." onClose={() => setStopping(false)} onConfirm={() => send('POST', `/executions/${run.id}/cancel`)} />}
    </>
  );
}

function Output({ events, active }: { events: RunEvent[]; active: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => {
    if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [events.length]);
  if (events.length === 0) return active ? <Loading what="output" /> : <p className="section-body muted">The tool printed nothing.</p>;
  return (
    <div className="output" ref={box} tabIndex={0} role="log" aria-label={`Output, ${count(events.length, 'line')}`}
      onScroll={({ currentTarget: el }) => { atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
      {events.map((event) => <p key={event.seq} className={`out-${event.stream}`}>{event.line}</p>)}
    </div>
  );
}
