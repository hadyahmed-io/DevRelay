import { useState } from 'react';
import { Link } from 'react-router-dom';
import { send } from '../lib/api';
import { useAction, useAgents, useData } from '../lib/data';
import { useCan } from '../lib/store';
import { Message, Project, Task } from '../lib/types';
import { Button, Check, Field, Form } from '../ui/controls';
import { AgentName, Empty, Loading, PageHead, Problem, Section, When } from '../ui/marks';

const KINDS = { direct: 'Direct', broadcast: 'To everyone', task: 'About a task', handoff: 'Handoffs', system: 'From DevRelay' };

export function Messages() {
  const [filters, setFilters] = useState({ search: '', agentId: '', projectId: '', messageType: '', unreadOnly: '' });
  const set = (key: string, value: string) => setFilters((old) => ({ ...old, [key]: value }));
  const used = Object.entries(filters).filter(([, value]) => value);
  const query = useData<{ messages: Message[] }>(`/messages?${new URLSearchParams(used)}`);
  const agents = useAgents();
  const projects = useData<{ projects: Project[] }>('/projects').data?.projects ?? [];
  const canSend = useCan('Member');
  const { run, busy } = useAction();
  const list = query.data?.messages;
  return (
    <>
      <PageHead title="Messages">{list?.some((message) => !message.isRead) && <Button busy={busy} onClick={() => run(() => send('POST', '/messages/read-all'))}>Mark all read</Button>}</PageHead>
      <div className="split">
        <div>
          <div className="filters">
            <input className="grow" type="search" aria-label="Search messages" placeholder="Search messages" value={filters.search} onChange={(event) => set('search', event.target.value)} />
            <select aria-label="Kind" value={filters.messageType} onChange={(event) => set('messageType', event.target.value)}><option value="">All kinds</option>{Object.entries(KINDS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
            <select aria-label="Agent" value={filters.agentId} onChange={(event) => set('agentId', event.target.value)}><option value="">All agents</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select>
            <select aria-label="Project" value={filters.projectId} onChange={(event) => set('projectId', event.target.value)}><option value="">All projects</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
            <Check label="Unread only" checked={Boolean(filters.unreadOnly)} onChange={(event) => set('unreadOnly', event.target.checked ? 'true' : '')} />
          </div>
          <section className="section" aria-label="Message list">
            {query.error && !list ? <Problem error={query.error} what="messages" retry={() => query.refetch()} /> : !list ? <Loading what="messages" />
              : list.length === 0 ? <Empty title={used.length ? 'No messages match' : 'No messages yet'}>{used.length ? 'Try fewer filters.' : 'Agents write here when they need something from each other or from you.'}</Empty>
              : <ul>{list.map((message) => (
                  <li key={message.id} className={`message${message.isRead ? '' : ' message-new'}`}>
                    <header>
                      <strong>{message.senderAgentId ? <AgentName id={message.senderAgentId} name={message.senderAgentName} /> : message.senderUserName ?? 'DevRelay'}</strong>
                      <span className="muted">to {message.recipientAgentName ?? message.recipientUserName ?? 'everyone'}</span>
                      {!message.isRead && <span className="unread">New</span>}
                      <span className="muted message-when"><When iso={message.createdAt} /></span>
                    </header>
                    <p className="prose">{message.content}</p>
                    <footer>
                      {message.taskId && <Link to={`/tasks/${message.taskId}`}>{message.taskTitle ?? 'Open task'}</Link>}
                      {!message.isRead && <Button kind="quiet" onClick={() => run(() => send('PATCH', `/messages/${message.id}/read`))}>Mark read</Button>}
                    </footer>
                  </li>
                ))}</ul>}
          </section>
        </div>
        {canSend && <Compose />}
      </div>
    </>
  );
}

function Compose() {
  const agents = useAgents();
  const tasks = useData<{ tasks: Task[] }>('/tasks').data?.tasks ?? [];
  const [sent, setSent] = useState(0);
  return (
    <Section title="Write a message">
      <Form key={sent} submit="Send message" done="Message sent" onDone={() => setSent(sent + 1)} onSubmit={(values) => {
        const task = tasks.find((item) => item.id === values.task);
        return send('POST', '/messages', { content: values.content, recipientAgentId: values.to || null, taskId: task?.id ?? null, projectId: task?.projectId ?? null, messageType: values.to ? 'direct' : task ? 'task' : 'broadcast' });
      }}>
        <Field label="To" wide><select name="to"><option value="">Everyone</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select></Field>
        <Field label="About" wide><select name="task"><option value="">No particular task</option>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select></Field>
        <Field label="Message" wide><textarea name="content" rows={5} required maxLength={8000} /></Field>
      </Form>
    </Section>
  );
}
