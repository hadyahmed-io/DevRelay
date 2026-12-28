import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { send } from '../lib/api';
import { useAction, useAgents, useData } from '../lib/data';
import { fullTime, lines } from '../lib/format';
import { useCan } from '../lib/store';
import { Handoff, Task } from '../lib/types';
import { Button, Check, Dialog, Field, Form, Tabs } from '../ui/controls';
import { AgentName, Empty, Loading, PageHead, Problem, Section, When } from '../ui/marks';

const STATE = { pending: 'Waiting', acknowledged: 'Accepted', superseded: 'Replaced by a newer one' };

function Transfer({ handoff }: { handoff: Handoff }) {
  return (
    <span className="transfer"><AgentName id={handoff.fromAgentId} name={handoff.fromAgentName} plain /><span className="transfer-line" aria-hidden="true" /><span className="sr">to</span>
      {handoff.toAgentId ? <AgentName id={handoff.toAgentId} name={handoff.toAgentName} plain /> : <span>Any agent</span>}</span>
  );
}

export function Handoffs() {
  const query = useData<{ handoffs: Handoff[] }>('/handoffs');
  const [view, setView] = useState<'all' | 'pending'>('all');
  const [creating, setCreating] = useState(false);
  const canEdit = useCan('Member');
  if (query.error && !query.data) return <Problem error={query.error} what="handoffs" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="handoffs" />;
  const shown = query.data.handoffs.filter((handoff) => view === 'all' || handoff.status === 'pending');
  return (
    <>
      <PageHead title="Handoffs">
        <Tabs label="Show" value={view} onChange={setView} options={[['all', 'All'], ['pending', 'Waiting']]} />
        {canEdit && <Button kind="solid" onClick={() => setCreating(true)}>New handoff</Button>}
      </PageHead>
      <section className="section" aria-label="Handoff list">
        {shown.length === 0
          ? <Empty title={view === 'pending' && query.data.handoffs.length ? 'No handoffs are waiting' : 'No handoffs yet'}>When an agent stops partway, it writes down what is done and what is left, and the next agent carries on from there.</Empty>
          : <ul>{shown.map((handoff) => (
              <li key={handoff.id}><Link className="row handoff-row" to={`/handoffs/${handoff.id}`}>
                <Transfer handoff={handoff} />
                <span><span className="row-title">{handoff.taskTitle}</span><span className="muted block">{handoff.summary}</span></span>
                <span className={handoff.status === 'pending' ? 'tone-warn' : 'muted'}>{STATE[handoff.status]}</span><span className="muted"><When iso={handoff.createdAt} /></span>
              </Link></li>
            ))}</ul>}
      </section>
      {creating && <HandoffDialog onClose={() => setCreating(false)} />}
    </>
  );
}

const PARTS: Array<[keyof Handoff, string]> = [
  ['workCompleted', 'Done so far'], ['remainingWork', 'Still to do'], ['recommendedNextSteps', 'Next steps'], ['blockers', 'Blocked by'], ['knownIssues', 'Known problems'],
  ['implementationDecisions', 'Decisions made'], ['technicalAssumptions', 'Assumptions'], ['testsExecuted', 'Tests run'], ['testResults', 'Test results'],
];
export function HandoffPage() {
  const { id } = useParams();
  const query = useData<{ handoff: Handoff }>(`/handoffs/${id}`);
  const agents = useAgents();
  const canEdit = useCan('Member');
  const { run, busy } = useAction();
  const [agent, setAgent] = useState('');
  if (query.error) return <Problem error={query.error} what="handoff" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="the handoff" />;
  const { handoff } = query.data;
  return (
    <>
      <PageHead title={handoff.taskTitle} back={['/handoffs', 'Handoffs']}><Link className="btn btn-plain" to={`/tasks/${handoff.taskId}`}>Open task</Link></PageHead>
      <div className="split">
        <Section title="What was passed on"><div className="section-body stack-tight">
          <p className="lead">{handoff.summary}</p>
          {PARTS.filter(([key]) => handoff[key]).map(([key, title]) => <div key={key}><h3>{title}</h3><p className="prose">{String(handoff[key])}</p></div>)}
          {handoff.filesModified.length > 0 && <div><h3>Changed files</h3><ul className="paths">{handoff.filesModified.map((file) => <li key={file}><code>{file}</code></li>)}</ul></div>}
        </div></Section>
        <div className="stack">
          <Section title="Details"><dl className="facts">
            <dt>From</dt><dd><AgentName id={handoff.fromAgentId} name={handoff.fromAgentName} /></dd>
            <dt>To</dt><dd>{handoff.toAgentId ? <AgentName id={handoff.toAgentId} name={handoff.toAgentName} /> : 'Any agent'}</dd>
            <dt>Status</dt><dd>{STATE[handoff.status]}</dd><dt>Project</dt><dd>{handoff.projectName}</dd><dt>Sent</dt><dd>{fullTime(handoff.createdAt)}</dd>
            {handoff.acknowledgedAt && <><dt>Accepted</dt><dd>{fullTime(handoff.acknowledgedAt)}{` by ${handoff.acknowledgedByAgentName ?? handoff.acknowledgedByUserName}`}</dd></>}
          </dl></Section>
          {canEdit && handoff.status === 'pending' && <Section title="Accept it"><div className="section-body stack-tight">
            <p className="muted">Accepting tells everyone the work has been picked up.</p>
            {!handoff.toAgentId && <select aria-label="Agent that takes over" value={agent} onChange={(event) => setAgent(event.target.value)}><option value="">Accept it yourself</option>{agents.map((item) => <option key={item.id} value={item.id}>For {item.displayName}</option>)}</select>}
            <Button kind="solid" busy={busy} onClick={() => run(() => send('POST', `/handoffs/${handoff.id}/acknowledge`, { agentId: handoff.toAgentId ?? (agent || undefined) }), 'Handoff accepted')}>Accept handoff</Button>
          </div></Section>}
        </div>
      </div>
    </>
  );
}

export function HandoffDialog({ task, onClose }: { task?: Task; onClose(): void }) {
  const agents = useAgents();
  const open = (useData<{ tasks: Task[] }>('/tasks').data?.tasks ?? []).filter((item) => !['Completed', 'Cancelled'].includes(item.status));
  const [taskId, setTaskId] = useState(task?.id ?? '');
  const chosen = task ?? open.find((item) => item.id === taskId);
  const [from, setFrom] = useState(task?.assignedAgentId ?? '');
  return (
    <Dialog title="Hand off a task" wide onClose={onClose}>
      <Form submit="Send handoff" done="Handoff sent" onCancel={onClose} onDone={onClose} disabled={!agents.length} onSubmit={(values) => send('POST', `/tasks/${chosen!.id}/handoffs`, {
        fromAgentId: from, toAgentId: values.to || null, summary: values.summary, workCompleted: values.workCompleted, filesModified: lines(values.files),
        remainingWork: values.remainingWork, recommendedNextSteps: values.recommendedNextSteps, blockers: values.blockers, knownIssues: values.knownIssues,
        implementationDecisions: values.implementationDecisions, technicalAssumptions: values.technicalAssumptions, testsExecuted: values.testsExecuted, testResults: values.testResults,
        transferTaskOwnership: values.transfer === 'on',
      })}>
        {!task && <Field label="Task" wide><select required value={taskId} data-autofocus onChange={(event) => { setTaskId(event.target.value); setFrom(open.find((item) => item.id === event.target.value)?.assignedAgentId ?? ''); }}><option value="">Choose a task</option>{open.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>}
        <Field label="From"><select required value={from} onChange={(event) => setFrom(event.target.value)}><option value="">Choose an agent</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select></Field>
        <Field label="To"><select name="to"><option value="">Any agent</option>{agents.filter((agent) => agent.id !== from).map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select></Field>
        <Field label="In one sentence" wide><input name="summary" required minLength={2} maxLength={1000} /></Field>
        <Field label="Done so far" wide><textarea name="workCompleted" required minLength={2} /></Field>
        <Field label="Still to do" wide><textarea name="remainingWork" /></Field>
        <details className="more"><summary>More for the next agent</summary><div className="form-body">
          {PARTS.slice(2).map(([key, title]) => <Field key={key} label={title}><textarea name={key} /></Field>)}
          <Field label="Changed files" wide hint="One path per line."><textarea name="files" className="mono" spellCheck={false} /></Field>
        </div></details>
        <Check name="transfer" defaultChecked label="Move the task to the next agent" />
      </Form>
    </Dialog>
  );
}
