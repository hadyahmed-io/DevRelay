import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { send } from '../lib/api';
import { useAgents, useData } from '../lib/data';
import { commas, lines } from '../lib/format';
import { Project, Task, TASK_PRIORITIES } from '../lib/types';
import { Check, Dialog, Field, Form } from '../ui/controls';
import { Empty } from '../ui/marks';

/** Creates a task, or edits the one it is given. */
export function TaskDialog({ projects, projectId = '', task, onClose }: { projects: Project[]; projectId?: string; task?: Task; onClose(): void }) {
  const navigate = useNavigate();
  const agents = useAgents();
  const others = useData<{ tasks: Task[] }>('/tasks').data?.tasks ?? [];
  const open = projects.filter((project) => project.status !== 'archived' || project.id === task?.projectId);
  const [project, setProject] = useState(task?.projectId || projectId || open[0]?.id || '');
  const [needs, setNeeds] = useState<string[]>(task?.dependencies.map((dependency) => dependency.dependsOnTaskId) ?? []);
  const choices = others.filter((other) => other.projectId === project && other.id !== task?.id);

  if (open.length === 0) {
    return <Dialog title="New task" onClose={onClose}><Empty title="Add a project first">Every task belongs to a project. Add one on the Projects page, then come back.</Empty></Dialog>;
  }
  return (
    <Dialog title={task ? 'Edit task' : 'New task'} onClose={onClose}>
      <Form submit={task ? 'Save task' : 'Create task'} done={task ? 'Task saved' : 'Task created'} onCancel={onClose}
        onSubmit={async (values) => {
          const body = {
            title: values.title,
            description: values.description,
            priority: values.priority,
            assignedAgentId: values.agent || null,
            dueDate: values.due ? new Date(`${values.due}T23:59:59`).toISOString() : null,
            acceptanceCriteria: lines(values.criteria),
            relevantFiles: lines(values.files),
            instructions: values.instructions,
            labels: commas(values.labels),
            dependencyTaskIds: needs,
            allowSharedAssignment: values.shared === 'on',
          };
          if (task) await send('PATCH', `/tasks/${task.id}`, body);
          else {
            const created = await send<{ task: Task }>('POST', '/tasks', { ...body, projectId: project });
            navigate(`/tasks/${created.task.id}`);
          }
          onClose();
        }}>
        <Field label="Title" wide><input name="title" required minLength={2} maxLength={200} defaultValue={task?.title} data-autofocus /></Field>
        <Field label="What needs doing" wide><textarea name="description" rows={4} maxLength={5000} defaultValue={task?.description} /></Field>
        <Field label="Project"><select value={project} disabled={Boolean(task)} onChange={(event) => { setProject(event.target.value); setNeeds([]); }}>
          {open.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
        <Field label="Priority"><select name="priority" defaultValue={task?.priority ?? 'Medium'}>{TASK_PRIORITIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
        <Field label="Agent"><select name="agent" defaultValue={task?.assignedAgentId ?? ''}>
          <option value="">Any agent can claim it</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}
        </select></Field>
        <Field label="Due"><input name="due" type="date" defaultValue={task?.dueDate ? localDate(task.dueDate) : ''} /></Field>
        <details className="more" open={Boolean(task)}>
          <summary>More detail for the agent</summary>
          <div className="form-body">
            <Field label="Done when" wide hint="One condition per line."><textarea name="criteria" defaultValue={task?.acceptanceCriteria.join('\n')} /></Field>
            <Field label="Files involved" wide hint="One path per line, from the project folder."><textarea name="files" className="mono" spellCheck={false} defaultValue={task?.relevantFiles.join('\n')} /></Field>
            <Field label="Instructions" wide><textarea name="instructions" maxLength={5000} defaultValue={task?.instructions} /></Field>
            <Field label="Labels" wide hint="Separate them with commas."><input name="labels" defaultValue={task?.labels.join(', ')} /></Field>
            {choices.length > 0 && (
              <fieldset className="choices"><legend>Wait until these are completed</legend>
                {choices.map((other) => <Check key={other.id} label={other.title} checked={needs.includes(other.id)} onChange={(event) => setNeeds(event.target.checked ? [...needs, other.id] : needs.filter((id) => id !== other.id))} />)}
              </fieldset>
            )}
            <Check name="shared" label="Several agents may work on it" defaultChecked={task?.allowSharedAssignment} />
          </div>
        </details>
      </Form>
    </Dialog>
  );
}

function localDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
