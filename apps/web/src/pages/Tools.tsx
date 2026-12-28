import { useState } from 'react';
import { send } from '../lib/api';
import { useAction, useAgents, useData } from '../lib/data';
import { count, duration, fullTime } from '../lib/format';
import { useCan } from '../lib/store';
import { McpInfo, McpTool, Provider, PROVIDER_NAMES, Runner, RunnerPolicy } from '../lib/types';
import { Button, Confirm, CopyText, Dialog, Field, Form } from '../ui/controls';
import { AgentName, Loading, PageHead, Problem, Section, When } from '../ui/marks';

export function Tools() {
  const providers = useData<{ providers: Provider[] }>('/providers');
  const canUse = useCan('Member');
  const { run, busy } = useAction();
  return (
    <>
      <PageHead title="Tools">{canUse && <Button busy={busy} onClick={() => run(async () => { await send('POST', '/providers/verify-all'); await providers.refetch(); }, 'Tools checked')}>Check again</Button>}</PageHead>
      <div className="stack">
        {providers.error && !providers.data ? <Problem error={providers.error} what="tools" retry={() => providers.refetch()} /> : !providers.data ? <Loading what="tools" />
          : <div className="halves">{providers.data.providers.map((provider) => <Tool key={provider.id} provider={provider} reload={() => providers.refetch()} />)}</div>}
        <RunnerPanel />
        <Connect />
      </div>
    </>
  );
}

interface Reply { ok: boolean; reply: string; durationMs: number; error: string | null }
function Tool({ provider, reload }: { provider: Provider; reload(): Promise<unknown> }) {
  const canUse = useCan('Member');
  const canManage = useCan('Admin');
  const { run, busy } = useAction();
  const [asking, setAsking] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [reply, setReply] = useState<Reply | null>(null);
  const name = PROVIDER_NAMES[provider.id];
  const ready = provider.installed && provider.authenticated;
  const connected = provider.mcpServers.some((server) => server.name.toLowerCase() === 'devrelay');
  return (
    <Section title={name} aside={<strong className={`tone-${ready ? 'good' : 'warn'}`}>{ready ? 'Ready' : provider.installed ? 'Not signed in' : 'Not installed'}</strong>}>
      {!ready && <div className="section-body"><p>{provider.errorMessage || provider.authStatusMessage}</p>
        {Boolean(provider.remediationSteps?.length) && <ol className="steps">{provider.remediationSteps!.map((step) => <li key={step}>{step}</li>)}</ol>}</div>}
      <dl className="facts">
        {provider.version && <><dt>Version</dt><dd>{provider.version}</dd></>}
        {provider.executablePath && <><dt>Program</dt><dd><code>{provider.executablePath}</code></dd></>}
        <dt>Reaches DevRelay</dt><dd>{connected ? 'Yes, it can claim tasks and files itself' : 'Not connected yet'}</dd>
        {provider.lastVerifiedAt && <><dt>Checked</dt><dd><When iso={provider.lastVerifiedAt} /></dd></>}
      </dl>
      {reply && <p className={`section-body tone-${reply.ok ? 'good' : 'bad'}`} role="status">{reply.ok ? `It answered in ${duration(reply.durationMs)}: ${reply.reply}` : reply.error}</p>}
      {ready && <div className="section-body actions">
        {canUse && <Button busy={busy} onClick={() => setAsking(true)}>Send a test question</Button>}
        {canManage && <Button onClick={() => setConnecting(true)}>{connected ? 'Connect as another agent' : 'Connect to DevRelay'}</Button>}
      </div>}
      {asking && <Confirm title={`Ask ${name} a test question?`} action="Send question" text="This is a real request, so it uses a little of your account's allowance. It changes no files." onClose={() => setAsking(false)}
        onConfirm={async () => setReply(await send<Reply>('POST', `/providers/${provider.id}/test-execution`, {}))} />}
      {connecting && <ConnectDialog provider={provider} onClose={() => { setConnecting(false); void run(reload); }} />}
    </Section>
  );
}

function ConnectDialog({ provider, onClose }: { provider: Provider; onClose(): void }) {
  const agents = useAgents().filter((agent) => agent.providerId === provider.id);
  const name = PROVIDER_NAMES[provider.id];
  const [result, setResult] = useState<{ message: string; backupPath: string | null } | null>(null);
  return (
    <Dialog title={`Connect ${name} to DevRelay`} onClose={onClose}>
      {result ? <><div className="form-body"><p>{result.message}</p>{result.backupPath && <p className="muted">Your earlier settings are saved in <code>{result.backupPath}</code></p>}</div><footer className="form-foot"><Button kind="solid" onClick={onClose}>Done</Button></footer></>
        : <Form submit="Connect" disabled={!agents.length} onCancel={onClose} onSubmit={async (values) => setResult(await send('POST', '/mcp/register-provider', { providerId: provider.id, agentId: values.agent }))}>
            <p>This adds DevRelay to {name}'s own settings file, after saving a copy of it. {name} can then claim tasks and files in every project you open with it.</p>
            <Field label="It acts as" wide hint={agents.length ? 'A new key is made for this agent.' : `Add an agent that works through ${name} first.`}><select name="agent" required>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select></Field>
          </Form>}
    </Dialog>
  );
}

const POLICIES: Record<RunnerPolicy, string> = { prompt: 'Ask what to do', cancel_running: 'Stop them', wait_for_completion: 'Let them finish first' };
function RunnerPanel() {
  const query = useData<{ runner: Runner }>('/runner');
  const canManage = useCan('Admin');
  const canUse = useCan('Member');
  const { run, busy } = useAction();
  const [stopping, setStopping] = useState(false);
  if (query.error && !query.data) return <Problem error={query.error} what="runs on this computer" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="runs on this computer" />;
  const { runner } = query.data;
  return (
    <Section title="Runs on this computer" aside={<span className="muted">{runner.activeExecutionsCount} of {runner.maxConcurrentExecutions} in progress</span>}>
      <div className="section-body runner">
        <Field label="If DevRelay closes while runs are in progress">
          <select value={runner.shutdownPolicy} disabled={!canManage || busy} onChange={(event) => run(() => send('PATCH', '/runner/policy', { shutdownPolicy: event.target.value }), 'Saved')}>{Object.entries(POLICIES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        </Field>
        {canUse && <Button kind="danger" disabled={!runner.activeExecutionsCount} onClick={() => setStopping(true)}>Stop all runs</Button>}
        <p className="muted">{runner.host}, running since {fullTime(runner.startedAt)}</p>
      </div>
      {stopping && <Confirm title="Stop all runs in this workspace?" action="Stop all runs" done="Runs stopped" text="The agents stop at once. Changes they already made to files stay." onClose={() => setStopping(false)} onConfirm={() => send('POST', '/runner/shutdown')} />}
    </Section>
  );
}

function Connect() {
  const query = useData<McpInfo>('/mcp');
  const canUse = useCan('Member');
  const [trying, setTrying] = useState<McpTool | null>(null);
  if (query.error && !query.data) return <Problem error={query.error} what="connection details" retry={() => query.refetch()} />;
  if (!query.data) return <Loading what="connection details" />;
  const info = query.data;
  return (
    <>
      <Section title="Connect any other assistant"><div className="section-body stack-tight">
        <p className="prose">Assistants that support MCP, a common way to give them tools, can use DevRelay too. Add an agent on the Agents page, then give the assistant one of these and the agent's key.</p>
        <div><h3>Address</h3><CopyText text={info.httpEndpoint} label="MCP address" /><p className="hint">Send the key as <code>Authorization: Bearer</code> followed by the key.</p></div>
        {info.stdioCommand && <div><h3>Command, for assistants that start a program instead</h3><CopyText text={info.stdioCommand} label="MCP command" /><p className="hint">Put the key in <code>DEVRELAY_AGENT_API_KEY</code>.</p></div>}
      </div></Section>
      <div className="halves">
        <Section title="What agents can do" aside={<span className="muted">{count(info.tools.length, 'tool')}</span>}><ul>{info.tools.map((tool) => (
          <li key={tool.name} className="row key-row"><span><code className="row-title">{tool.name}</code><span className="muted block">{tool.description}</span></span>{canUse && <Button kind="quiet" onClick={() => setTrying(tool)} aria-label={`Try ${tool.name}`}>Try</Button>}</li>
        ))}</ul></Section>
        <Section title="Latest calls">{info.auditLogs.length === 0 ? <p className="section-body muted">No agent has used these tools yet.</p> : <ul>{info.auditLogs.map((call) => (
          <li key={call.id} className="row key-row"><span><code className="row-title">{call.toolName}</code>{call.status === 'error' ? <span className="block tone-bad">{call.resultSummary.slice(0, 160)}</span> : <span className="block muted">Answered</span>}</span><span className="call-who">{call.agentId ? <AgentName id={call.agentId} name={call.agentName} /> : <span className="muted">You</span>}<span className="muted"><When iso={call.createdAt} /></span></span></li>
        ))}</ul>}</Section>
      </div>
      {trying && <TryTool tool={trying} onClose={() => setTrying(null)} />}
    </>
  );
}

function TryTool({ tool, onClose }: { tool: McpTool; onClose(): void }) {
  const agents = useAgents();
  const [result, setResult] = useState('');
  const fields = Object.entries(tool.inputSchema.properties ?? {});
  return (
    <Dialog title={`Try ${tool.name}`} wide onClose={onClose}>
      <Form submit="Run tool" onCancel={onClose} onSubmit={async (values) => {
        const args: Record<string, unknown> = {};
        for (const [key, schema] of fields) {
          const text = String(values[`arg.${key}`] ?? '').trim();
          if (text) args[key] = schema.type === 'number' || schema.type === 'integer' ? Number(text) : schema.type === 'boolean' ? text === 'true' : schema.type === 'array' ? text.split('\n').map((line) => line.trim()).filter(Boolean) : text;
        }
        const output = await send<{ result: unknown }>('POST', '/mcp/call-tool', { toolName: tool.name, arguments: args, agentId: values.agent || null });
        setResult(JSON.stringify(output.result, null, 2));
      }}>
        <p className="note">This is not a rehearsal. Whatever the tool changes stays changed.</p>
        <Field label="As" wide><select name="agent"><option value="">You</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select></Field>
        {fields.map(([key, schema]) => (
          <Field key={key} label={key} hint={[schema.description, schema.type === 'array' && 'One per line.'].filter(Boolean).join(' ') || undefined}>
            {schema.enum || schema.type === 'boolean'
              ? <select name={`arg.${key}`} required={tool.inputSchema.required?.includes(key)}><option value="">Not set</option>{(schema.enum ?? ['true', 'false']).map((value) => <option key={value}>{value}</option>)}</select>
              : schema.type === 'array' ? <textarea name={`arg.${key}`} required={tool.inputSchema.required?.includes(key)} />
              : <input name={`arg.${key}`} type={['number', 'integer'].includes(schema.type ?? '') ? 'number' : 'text'} required={tool.inputSchema.required?.includes(key)} />}
          </Field>
        ))}
        {result && <pre className="told" role="status" tabIndex={0} aria-label="Result">{result}</pre>}
      </Form>
    </Dialog>
  );
}
