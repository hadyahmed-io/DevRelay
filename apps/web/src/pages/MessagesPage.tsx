import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MessageSquare,
  Send,
  Search,
  CheckCheck,
  Bot,
  User as UserIcon,
  Radio,
  ArrowRightLeft,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { MessageType } from '../types';
import { DemoBadge, formatRelativeTime } from '../components/ui/Badges';

export const MessagesPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const addToast = useAppStore((s) => s.addToast);

  const [typeFilter, setTypeFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);

  // Composer state
  const [messageType, setMessageType] = useState<MessageType>('direct');
  const [recipientAgentId, setRecipientAgentId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [content, setContent] = useState('');

  const { data: messagesData, isLoading } = useQuery({
    queryKey: [
      'messages',
      activeWorkspaceId,
      typeFilter,
      projectFilter,
      agentFilter,
      search,
      unreadOnly,
    ],
    queryFn: () =>
      api.listMessages(activeWorkspaceId!, {
        messageType: typeFilter || undefined,
        projectId: projectFilter || undefined,
        agentId: agentFilter || undefined,
        search: search || undefined,
        unreadOnly,
      }),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: projectsData } = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () => api.listProjects(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: agentsData } = useQuery({
    queryKey: ['agents', activeWorkspaceId],
    queryFn: () => api.listAgents(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: tasksData } = useQuery({
    queryKey: ['tasks', activeWorkspaceId],
    queryFn: () => api.listTasks(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const messages = messagesData?.messages ?? [];
  const projects = projectsData?.projects ?? [];
  const agents = agentsData?.agents ?? [];
  const tasks = tasksData?.tasks ?? [];
  const unreadCount = messages.filter((m) => !m.isRead).length;

  const sendMutation = useMutation({
    mutationFn: () =>
      api.sendMessage(activeWorkspaceId!, {
        messageType,
        recipientAgentId: messageType === 'direct' ? recipientAgentId || agents[0]?.id || null : null,
        projectId: projectId || null,
        taskId: taskId || null,
        content: content.trim(),
      }),
    onSuccess: () => {
      setContent('');
      queryClient.invalidateQueries({ queryKey: ['messages', activeWorkspaceId] });
      addToast({ type: 'success', title: 'Message Sent' });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to send message', message: err.message });
    },
  });

  const markReadMutation = useMutation({
    mutationFn: (messageId: string) => api.markMessageRead(activeWorkspaceId!, messageId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', activeWorkspaceId] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => api.markAllMessagesRead(activeWorkspaceId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', activeWorkspaceId] });
      addToast({ type: 'info', title: 'All Messages Marked Read' });
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Agent & Developer Messaging
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Direct agent communication, project broadcasts, task threads, and handoff dispatches.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllReadMutation.mutate()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-midnight-850 hover:bg-midnight-800 border border-slate-700 text-xs font-medium text-indigo-300"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark All Read ({unreadCount} unread)
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5 bg-midnight-900 p-3 rounded-lg border border-slate-800/80">
        <div className="inline-flex rounded-md bg-midnight-950 border border-slate-800 p-0.5">
          {[
            { value: '', label: 'All' },
            { value: 'direct', label: 'Direct' },
            { value: 'broadcast', label: 'Broadcasts' },
            { value: 'task', label: 'Task Threads' },
            { value: 'handoff', label: 'Handoffs' },
          ].map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setTypeFilter(item.value)}
              className={`px-2.5 py-1 rounded text-xs font-medium ${
                typeFilter === item.value
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search message history..."
            className="w-full bg-midnight-950 border border-slate-800 rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-100"
          />
        </div>

        <select
          aria-label="Filter Messages by Project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter Messages by Agent"
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Agents</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName}
            </option>
          ))}
        </select>

        <label className="flex items-center gap-1.5 text-xs text-slate-300 px-2">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
            className="rounded border-slate-700 bg-midnight-950"
          />
          Unread only
        </label>
      </div>

      {/* Main Layout: Message Feed + Composer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Feed */}
        <div className="lg:col-span-8 rounded-xl bg-midnight-900 border border-slate-800/80 flex flex-col min-h-[420px] max-h-[620px]">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Persistent Message Log ({messages.length})
            </span>
          </div>

          <div className="p-4 flex-1 overflow-y-auto space-y-3">
            {isLoading ? (
              <div className="py-10 text-center text-xs text-slate-400">Loading messages...</div>
            ) : messages.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                <MessageSquare className="w-7 h-7 text-slate-500 mx-auto mb-2" />
                No messages match the current filters.
              </div>
            ) : (
              messages.map((msg) => {
                const senderName = msg.senderAgentName || msg.senderUserName || 'System';
                const recipientName =
                  msg.recipientAgentName || msg.recipientUserName || 'All Project Agents';

                return (
                  <div
                    key={msg.id}
                    className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                      !msg.isRead
                        ? 'bg-indigo-500/5 border-indigo-500/35'
                        : 'bg-midnight-850 border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {msg.senderAgentId ? (
                          <Bot className="w-3.5 h-3.5 text-indigo-400" />
                        ) : (
                          <UserIcon className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        <span className="font-semibold text-slate-100">{senderName}</span>
                        <span className="text-slate-500">→</span>
                        <span className="text-slate-300">{recipientName}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-midnight-950 text-slate-400 border border-slate-800">
                          {msg.messageType}
                        </span>
                        {msg.isDemo && <DemoBadge />}
                      </div>

                      <div className="flex items-center gap-2">
                        {!msg.isRead && (
                          <button
                            type="button"
                            onClick={() => markReadMutation.mutate(msg.id)}
                            className="text-[10px] font-mono text-indigo-400 hover:underline"
                          >
                            Mark read
                          </button>
                        )}
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatRelativeTime(msg.createdAt)}
                        </span>
                      </div>
                    </div>

                    <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {msg.content}
                    </p>

                    {(msg.projectName || msg.taskTitle) && (
                      <div className="pt-1.5 border-t border-slate-800/70 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                        {msg.projectName && (
                          <span className="inline-flex items-center gap-1">
                            <Radio className="w-3 h-3 text-slate-500" />
                            Project: {msg.projectName}
                          </span>
                        )}
                        {msg.taskTitle && (
                          <span className="inline-flex items-center gap-1">
                            <ArrowRightLeft className="w-3 h-3 text-indigo-400" />
                            Task: {msg.taskTitle}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Dispatch Message Composer */}
        <div className="lg:col-span-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (content.trim()) {
                sendMutation.mutate();
              }
            }}
            className="rounded-xl bg-midnight-900 border border-slate-800/80 p-5 space-y-4"
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-3">
              Dispatch Coordination Message
            </h3>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Message Type
              </label>
              <select
                value={messageType}
                onChange={(e) => setMessageType(e.target.value as MessageType)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="direct">Direct to Agent</option>
                <option value="broadcast">Project Broadcast</option>
                <option value="task">Task Coordination Note</option>
              </select>
            </div>

            {messageType === 'direct' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Recipient Agent
                </label>
                <select
                  value={recipientAgentId || agents[0]?.id || ''}
                  onChange={(e) => setRecipientAgentId(e.target.value)}
                  className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {agents.length === 0 ? (
                    <option value="">No registered agents</option>
                  ) : (
                    agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName} ({a.status})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Project Context (optional)
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="">Workspace-wide</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Linked Task (optional)
              </label>
              <select
                value={taskId}
                onChange={(e) => setTaskId(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="">None</option>
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Message Content *
              </label>
              <textarea
                rows={4}
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write instructions, implementation updates, or coordination notices..."
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={sendMutation.isPending}
              className="w-full py-2 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {sendMutation.isPending ? 'Sending...' : 'Send Message'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
