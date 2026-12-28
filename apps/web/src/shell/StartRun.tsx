import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { request, send } from '../lib/api';
import { useAgents, useData } from '../lib/data';
import { useApp } from '../lib/store';
import { Project, Provider, ProviderId, PROVIDER_NAMES, Run, Runtime, Task } from '../lib/types';
import { Check, Dialog, Field, Form } from '../ui/controls';
import { Loading, Problem } from '../ui/marks';
import { FolderInput } from '../ui/FolderInput';

const OPEN = ['Backlog', 'Ready', 'Claimed', 'In Progress', 'Blocked', 'In Review'];

export function StartRun({ taskId = '', agentId = '', projectId = '', onClose }: {
  taskId?: string; agentId?: string; projectId?: string; onClose(): void;
}) {
  const projects = useData<{ projects: Project[] }>('/projects');
  const tasks = useData<{ tasks: Task[] }>('/tasks');
  const providers = useData<{ providers: Provider[] }>('/providers');
  const runtime = useRuntime();
  const failed = [projects, tasks, providers].find((query) => query.error);
  return (
    <Dialog title="Start a run" onClose={onClose}>
      {failed ? <Problem error={failed.error} what="what a run needs" retry={() => failed.refetch()} />
        : projects.data && tasks.data && providers.data && runtime !== undefined
          ? <RunForm projects={projects.data.projects} tasks={tasks.data.tasks} providers={providers.data.providers} runtime={runtime}
              preset={{ taskId, agentId, projectId }} onClose={onClose} />
          : <Loading what="projects and tools" />}
    </Dialog>
  );
}

/** Undefined while loading; null when it could not be read, which only costs the saved defaults. */
function useRuntime(): Runtime | null | undefined {
  const query = useQuery({ queryKey: ['runtime'], queryFn: () => request<Runtime>('GET', '/desktop/runtime') });
  return query.data ?? (query.error ? null : undefined);
}

function RunForm({ projects, tasks, providers, runtime, preset, onClose }: {
  projects: Project[]; tasks: Task[]; providers: Provider[]; runtime: Runtime | null;
  preset: { taskId: string; agentId: string; projectId: string }; onClose(): void;
}) {
  const navigate = useNavigate();
  const agents = useAgents().filter((agent) => agent.providerId);
  const presetTask = tasks.find((task) => task.id === preset.taskId);
  const usable = projects.filter((project) => project.status !== 'archived');
  const [projectId, setProjectId] = useState(presetTask?.projectId || preset.projectId || agents.find((a) => a.id === preset.agentId)?.projectId || usable[0]?.id || '');
  const [taskId, setTaskId] = useState(preset.taskId);
  const task = tasks.find((candidate) => candidate.id === taskId);
  const assigned = agents.find((agent) => agent.id === task?.assignedAgentId)?.id;
  const [agentId, setAgentId] = useState(preset.agentId || assigned || '');
  const agent = agents.find((candidate) => candidate.id === agentId);
  const ready = (provider: Provider) => provider.installed && provider.authenticated;
  const [toolId, setToolId] = useState<ProviderId>(providers.find(ready)?.id ?? providers[0]?.id ?? 'google-antigravity-cli');
  const tool = providers.find((provider) => provider.id === (agent?.providerId ?? toolId));
  const project = projects.find((candidate) => candidate.id === projectId);
  const [mode, setMode] = useState('auto');
  // Codex makes its changes by running commands, so it has no mode without them.
  const shownMode = mode === 'accept-edits' && tool?.id === 'openai-codex-cli' ? 'auto' : mode;

  if (usable.length === 0) {
    return <div className="empty"><h2>Add a project first</h2><p>A run needs a project, so DevRelay knows which folder the agent works in. You can add one on the Projects page.</p></div>;
  }
  return (
    <Form submit="Start run" onCancel={onClose} disabled={!tool || !ready(tool)}
      onSubmit={async (values) => {
        const { execution } = await send<{ execution: Run }>('POST', '/executions', {
          projectId,
          taskId: taskId || null,
          agentId: agentId || null,
          providerId: tool!.id,
          workingDirectory: values.folder || null,
          customPrompt: values.prompt,
          permissions: {
            mode: shownMode,
            sandbox: values.sandbox === 'on',
            allowFileEdits: shownMode !== 'plan',
            autoClaimFiles: values.claim === 'on',
            timeoutSeconds: Math.round(Number(values.minutes) * 60),
            ...(values.model ? { model: values.model } : {}),
          },
        });
        useApp.getState().toast('Run started');
        onClose();
        navigate(`/runs/${execution.id}`);
      }}>
      <Field label="Project">
        <select value={projectId} onChange={(event) => { setProjectId(event.target.value); setTaskId(''); }}>
          {usable.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      <Field label="Task">
        <select value={taskId} onChange={(event) => {
          setTaskId(event.target.value);
          const owner = tasks.find((item) => item.id === event.target.value)?.assignedAgentId;
          if (owner && agents.some((item) => item.id === owner)) setAgentId(owner);
        }}>
          <option value="">No task, only the instructions below</option>
          {tasks.filter((item) => item.projectId === projectId && (OPEN.includes(item.status) || item.id === taskId)).map((item) => (
            <option key={item.id} value={item.id}>{item.title}</option>
          ))}
        </select>
      </Field>
      <Field label="Agent" hint={agents.length === 0 ? 'Agents that use Antigravity or Codex appear here.' : undefined}>
        <select value={agentId} onChange={(event) => setAgentId(event.target.value)}>
          <option value="">None</option>
          {agents.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
        </select>
      </Field>
      <Field label="Tool" hint={agent ? `${agent.displayName} always uses this tool.` : undefined}>
        <select value={tool?.id} disabled={Boolean(agent)} onChange={(event) => setToolId(event.target.value as ProviderId)}>
          {providers.map((item) => <option key={item.id} value={item.id}>{PROVIDER_NAMES[item.id]}{item.installed ? (item.authenticated ? '' : ' (not signed in)') : ' (not installed)'}</option>)}
        </select>
      </Field>
      {tool && !ready(tool) && <p className="note">{PROVIDER_NAMES[tool.id]} is {tool.installed ? 'not signed in' : 'not installed'}. The Tools page shows what to do.</p>}
      <Field label={taskId ? 'Extra instructions' : 'Instructions'} wide>
        <textarea name="prompt" maxLength={20000} required={!taskId} data-autofocus placeholder={taskId ? 'The task text is sent already. Add anything else the agent should know.' : 'What should the agent do?'} />
      </Field>
      <Field label="What it may do" wide hint={shownMode === 'auto' ? 'The tool checks each command before it runs, and refuses those it finds unsafe.' : undefined}>
        <select value={shownMode} onChange={(event) => setMode(event.target.value)}>
          <option value="auto">Change files and run commands</option>
          {tool?.id !== 'openai-codex-cli' && <option value="accept-edits">Change files, but run no commands</option>}
          <option value="plan">Only read and answer, change nothing</option>
        </select>
      </Field>
      <details className="more" open={!project?.workspacePath}>
        <summary>Folder and limits</summary>
        <div className="form-body">
          <Field label="Folder" wide hint={project?.workspacePath ? undefined : 'This project has no folder yet. The one you choose here is saved to it.'}>
            <FolderInput key={projectId} name="folder" defaultValue={project?.workspacePath ?? ''} required />
          </Field>
          <Field label="Time limit, in minutes">
            <input name="minutes" type="number" min={1} max={60} step={1} required defaultValue={Math.max(1, Math.round((runtime?.preferences.defaultExecutionTimeoutSeconds ?? 600) / 60))} />
          </Field>
          <Field label="Model" hint="Leave empty for the tool's own choice.">
            <input name="model" list="models" maxLength={100} />
          </Field>
          <datalist id="models">{tool?.availableModels.map((model) => <option key={model} value={model} />)}</datalist>
          <Check name="sandbox" defaultChecked label="Run in the tool's sandbox" hint="Limits what commands the agent can run on this computer." />
          <Check name="claim" defaultChecked label="Claim the task's files first" hint="Other agents cannot claim them until the run ends." />
        </div>
      </details>
    </Form>
  );
}
