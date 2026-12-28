import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request, send } from '../lib/api';
import { useAction, useData } from '../lib/data';
import { count, runName } from '../lib/format';
import { useApp, useCan, useWorkspace } from '../lib/store';
import { ActivityEvent, Agent, Dashboard, Handoff, Issue, isActiveRun, PROVIDER_NAMES, Run, TASK_STATUSES, Workspace } from '../lib/types';
import { Button, Dialog } from '../ui/controls';
import { AgentName, Empty, Loading, PageHead, Problem, RunMark, Section, TaskMark, When } from '../ui/marks';
import { LineMap } from '../ui/LineMap';

export function Overview() {
  const dashboard = useData<Dashboard>('/dashboard');
  const agents = useData<{ agents: Agent[] }>('/agents');
  const runs = useData<{ executions: Run[] }>('/executions?limit=200');
  const handoffs = useData<{ handoffs: Handoff[] }>('/handoffs');
  const activity = useData<{ events: ActivityEvent[] }>('/activity?limit=500');
  const workspace = useWorkspace();
  const data = dashboard.data;

  if (dashboard.error && !data) return <Problem error={dashboard.error} what="the overview" retry={() => dashboard.refetch()} />;
  if (!data || !agents.data) return <Loading what="the overview" />;
  const m = data.metrics;
  if (m.totalProjects === 0 && m.totalAgentsCount === 0) return <Start />;
  const shownRuns = [...data.activeExecutions, ...data.recentExecutions.filter((run) => !isActiveRun(run.status))].slice(0, 6);

  return (
    <>
      <PageHead title={workspace?.name}>{workspace?.isDemo && <SampleActions />}</PageHead>
      <div className="stack">
        <Section title="Agent lines" aside={<span className="muted">{m.activeAgentsCount} of {count(m.totalAgentsCount, 'agent')} online</span>}>
          {agents.data.agents.length === 0
            ? <Empty title="No agents yet" action={<Link className="btn btn-plain" to="/agents">Add an agent</Link>}>Each agent gets its own line here, showing what it did and who it passed work to.</Empty>
            : <LineMap agents={agents.data.agents} runs={runs.data?.executions ?? []} handoffs={handoffs.data?.handoffs ?? []} events={activity.data?.events ?? []} />}
        </Section>
        <div className="split">
          <Section title="Needs you" aside={data.coordinationIssues.length > 0 && <span className="muted">{count(data.coordinationIssues.length, 'item')}</span>}>
            {data.coordinationIssues.length === 0
              ? <Empty title="Nothing needs you">Blocked tasks, file conflicts, finished runs and handoffs nobody has accepted show up here.</Empty>
              : <ul>{data.coordinationIssues.slice(0, 12).map((issue) => <li key={issue.id}><IssueRow issue={issue} /></li>)}</ul>}
          </Section>
          <Section title="Tasks" aside={<Link to="/tasks">Open the board</Link>}>
            <ul className="tally">
              {TASK_STATUSES.map((status) => (
                <li key={status}><Link to={`/tasks?status=${encodeURIComponent(status)}`}><TaskMark status={status} /><span className="num">{m.statusBreakdown[status] ?? 0}</span></Link></li>
              ))}
            </ul>
          </Section>
          <Section title="Runs" aside={<Link to="/runs">All runs</Link>}>
            {shownRuns.length === 0
              ? <Empty title="No runs yet">Use Start a run to have Antigravity or Codex work on a task from here.</Empty>
              : <ul>{shownRuns.map((run) => (
                  <li key={run.id}><Link className="row run-row" to={`/runs/${run.id}`}>
                    <span className="row-title">{runName(run)}</span>
                    <RunMark status={run.status} />
                    <span className="muted">{run.agentName ?? PROVIDER_NAMES[run.providerId]}</span>
                    <span className="muted"><When iso={run.startedAt} /></span>
                  </Link></li>
                ))}</ul>}
          </Section>
          <Section title="Files in use" aside={<Link to="/files">All files</Link>}>
            {data.activeClaims.length === 0
              ? <Empty title="No files are claimed">An agent claims a file before changing it, so two agents never edit the same one.</Empty>
              : <ul>{data.activeClaims.slice(0, 7).map((claim) => (
                  <li key={claim.id} className="row"><code>{claim.filePath}</code><AgentName id={claim.agentId} name={claim.agentName} /></li>
                ))}</ul>}
          </Section>
        </div>
      </div>
    </>
  );
}

const ISSUE_ACTION: Record<Issue['type'], string> = {
  task_blocked: 'Blocked task', offline_agent_task: 'Agent is offline', pending_handoff: 'Handoff waiting', file_conflict: 'File conflict', run_needs_review: 'Ready for review', run_failed: 'Run failed',
};
function IssueRow({ issue }: { issue: Issue }) {
  const to = issue.handoffId ? `/handoffs/${issue.handoffId}` : issue.type === 'file_conflict' ? '/files' : issue.taskId ? `/tasks/${issue.taskId}` : issue.agentId ? `/agents/${issue.agentId}` : '/activity';
  return (
    <Link className="row issue" to={to}>
      <span className={`issue-kind tone-${issue.severity === 'critical' ? 'bad' : issue.severity === 'warning' ? 'warn' : 'ink'}`}>{ISSUE_ACTION[issue.type] ?? 'Check'}</span>
      <span className="row-title">{issue.title}</span>
      <p className="muted">{issue.description}</p>
    </Link>
  );
}

async function openSample(): Promise<void> {
  const { workspace, workspaces } = await request<{ workspace: Workspace; workspaces: Workspace[] }>('POST', '/workspaces/demo/load');
  useApp.getState().setWorkspaces(workspaces);
  useApp.getState().openWorkspace(workspace.id);
}

function Start() {
  const { run, busy } = useAction();
  const canAdd = useCan('Member');
  const canAddAgents = useCan('Admin');
  return (
    <div className="start">
      <h1>Set up this workspace</h1>
      <ol>
        <li><div><h2>Add a project</h2><p>Point DevRelay at the folder your agents work in.</p></div>{canAdd && <Link className="btn btn-solid" to="/projects?new=1">Add a project</Link>}</li>
        <li><div><h2>Add your agents</h2><p>Give each one a name and a key, so it can claim tasks and files.</p></div>{canAddAgents && <Link className="btn btn-plain" to="/agents?new=1">Add an agent</Link>}</li>
        <li><div><h2>Check your tools</h2><p>See whether Antigravity and Codex are installed and signed in.</p></div><Link className="btn btn-plain" to="/tools">Open Tools</Link></li>
      </ol>
      <p className="muted">Want to look around first? <Button kind="quiet" busy={busy} onClick={() => run(openSample)}>Open a sample workspace</Button></p>
    </div>
  );
}

function SampleActions() {
  const { run, busy } = useAction();
  const canRun = useCan('Member');
  const [steps, setSteps] = useState<string[] | null>(null);
  return (
    <>
      {canRun && <Button busy={busy} onClick={() => run(async () => setSteps((await send<{ steps: string[] }>('POST', '/demo/run-scenario')).steps))}>Play the sample scenario</Button>}
      <Button kind="quiet" busy={busy} onClick={() => run(async () => {
        const { workspaces } = await request<{ workspaces: Workspace[] }>('DELETE', '/workspaces/demo/reset');
        useApp.getState().setWorkspaces(workspaces);
      }, 'Sample workspace removed')}>Remove sample</Button>
      {steps && (
        <Dialog title="What just happened" onClose={() => setSteps(null)}>
          <ol className="steps">{steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <footer className="form-foot"><Button kind="solid" onClick={() => setSteps(null)} data-autofocus>See it on the lines</Button></footer>
        </Dialog>
      )}
    </>
  );
}
