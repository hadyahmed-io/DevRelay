import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  KanbanSquare,
  List,
  Plus,
  Search,
  MessageSquare,
  ArrowRightLeft,
  AlertCircle,
  Trash2,
  X,
  CheckSquare,
  Bot,
  Send,
  FileLock2,
  Play,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  TaskPriority,
  TaskStatus,
  VALID_TASK_TRANSITIONS,
} from '../types';
import {
  DemoBadge,
  formatRelativeTime,
  TaskPriorityBadge,
  TaskStatusBadge,
} from '../components/ui/Badges';

const BOARD_COLUMNS: TaskStatus[] = [
  'Backlog',
  'Ready',
  'Claimed',
  'In Progress',
  'Blocked',
  'In Review',
  'Completed',
];

export const TaskBoardPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);
  const addToast = useAppStore((s) => s.addToast);

  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [projectFilter, setProjectFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  // Create form state
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('Medium');
  const [initialStatus, setInitialStatus] = useState<TaskStatus>('Ready');
  const [assignedAgentId, setAssignedAgentId] = useState('');
  const [allowShared, setAllowShared] = useState(false);
  const [criteriaInput, setCriteriaInput] = useState('');
  const [relevantFilesInput, setRelevantFilesInput] = useState('');
  const [instructionsInput, setInstructionsInput] = useState('');
  const [labelsInput, setLabelsInput] = useState('api, backend');
  const [dependencyIds, setDependencyIds] = useState<string[]>([]);

  // Detail drawer comment state
  const [commentText, setCommentText] = useState('');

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

  const { data: tasksData, isLoading } = useQuery({
    queryKey: [
      'tasks',
      activeWorkspaceId,
      projectFilter,
      agentFilter,
      priorityFilter,
      statusFilter,
      search,
    ],
    queryFn: () =>
      api.listTasks(activeWorkspaceId!, {
        projectId: projectFilter || undefined,
        assignedAgentId: agentFilter || undefined,
        priority: priorityFilter || undefined,
        status: statusFilter || undefined,
        search: search || undefined,
      }),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: taskDetailData } = useQuery({
    queryKey: ['task-detail', activeWorkspaceId, selectedTaskId],
    queryFn: () => api.getTaskDetails(activeWorkspaceId!, selectedTaskId!),
    enabled: Boolean(activeWorkspaceId && selectedTaskId),
  });

  const projects = projectsData?.projects ?? [];
  const agents = agentsData?.agents ?? [];
  const tasks = tasksData?.tasks ?? [];

  const createTaskMutation = useMutation({
    mutationFn: () =>
      api.createTask(activeWorkspaceId!, {
        projectId: projectId || projects[0]?.id || '',
        title: title.trim(),
        description: description.trim(),
        priority,
        status: initialStatus,
        assignedAgentId: assignedAgentId || null,
        allowSharedAssignment: allowShared,
        acceptanceCriteria: criteriaInput
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        relevantFiles: relevantFilesInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        instructions: instructionsInput.trim(),
        labels: labelsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        dependencyTaskIds: dependencyIds,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      setShowCreateForm(false);
      setTitle('');
      setDescription('');
      setCriteriaInput('');
      setRelevantFilesInput('');
      setInstructionsInput('');
      setDependencyIds([]);
      addToast({
        type: 'success',
        title: 'Task Created',
        message: `"${res.task.title}" added to ${res.task.status}.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to create task', message: err.message });
    },
  });

  const transitionMutation = useMutation({
    mutationFn: (payload: { taskId: string; status: TaskStatus }) =>
      api.transitionTaskStatus(activeWorkspaceId!, payload.taskId, payload.status),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
      queryClient.invalidateQueries({
        queryKey: ['task-detail', activeWorkspaceId, res.task.id],
      });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      addToast({
        type: 'info',
        title: 'Task Status Updated',
        message: `"${res.task.title}" → ${res.task.status}`,
      });
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'Invalid Status Transition',
        message: err.message,
      });
    },
  });

  const claimTaskMutation = useMutation({
    mutationFn: (payload: { taskId: string; agentId: string }) =>
      api.claimTask(activeWorkspaceId!, payload.taskId, {
        agentId: payload.agentId,
        startImmediately: false,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
      queryClient.invalidateQueries({
        queryKey: ['task-detail', activeWorkspaceId, res.task.id],
      });
      queryClient.invalidateQueries({ queryKey: ['agents', activeWorkspaceId] });
      addToast({
        type: 'success',
        title: 'Task Assigned',
        message: `Assigned to ${res.task.assignedAgentName}.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Task Assignment Rejected', message: err.message });
    },
  });

  const addCommentMutation = useMutation({
    mutationFn: () =>
      api.addTaskComment(activeWorkspaceId!, selectedTaskId!, commentText.trim()),
    onSuccess: () => {
      setCommentText('');
      queryClient.invalidateQueries({
        queryKey: ['task-detail', activeWorkspaceId, selectedTaskId],
      });
      queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to add comment', message: err.message });
    },
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (taskId: string) => api.deleteTask(activeWorkspaceId!, taskId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
      setSelectedTaskId(null);
      addToast({ type: 'info', title: 'Task Deleted' });
    },
  });

  const handleDropOnColumn = (targetStatus: TaskStatus) => {
    if (!draggedTaskId) return;
    const task = tasks.find((t) => t.id === draggedTaskId);
    setDraggedTaskId(null);
    if (!task || task.status === targetStatus) return;
    transitionMutation.mutate({ taskId: task.id, status: targetStatus });
  };

  return (
    <div className="space-y-5 relative">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Task Coordination Board</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Coordinate task ownership, status transitions, dependencies, and agent handoffs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-midnight-900 border border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium ${
                viewMode === 'kanban'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <KanbanSquare className="w-3.5 h-3.5" /> Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium ${
                viewMode === 'table'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <List className="w-3.5 h-3.5" /> Table
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!projectId && projects[0]) {
                setProjectId(projects[0].id);
              }
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            New Task
          </button>
        </div>
      </div>

      {/* Create Task Form */}
      {showCreateForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTaskMutation.mutate();
          }}
          className="p-5 rounded-xl bg-midnight-900 border border-indigo-500/30 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              Create Coordinated Task
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          {projects.length === 0 ? (
            <div className="text-xs text-amber-300">
              Please create a Project on the Projects page before creating tasks.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Task Title *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Implement atomic file lock renewal endpoint"
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Project *</label>
                  <select
                    required
                    value={projectId || projects[0]?.id || ''}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Initial Status
                  </label>
                  <select
                    value={initialStatus}
                    onChange={(e) => setInitialStatus(e.target.value as TaskStatus)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Assign Agent (optional)
                  </label>
                  <select
                    value={assignedAgentId}
                    onChange={(e) => setAssignedAgentId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="">Unassigned</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName} ({a.status})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Description & Implementation Context
                  </label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Provide implementation details for the claiming agent..."
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Acceptance Criteria (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={criteriaInput}
                    onChange={(e) => setCriteriaInput(e.target.value)}
                    placeholder={'Validate input with Zod\nAdd integration test'}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Target Files to Claim & Edit (comma-separated relative paths)
                  </label>
                  <input
                    type="text"
                    value={relevantFilesInput}
                    onChange={(e) => setRelevantFilesInput(e.target.value)}
                    placeholder="src/api/users.ts, tests/users.test.ts"
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Specific Agent Execution Instructions
                  </label>
                  <input
                    type="text"
                    value={instructionsInput}
                    onChange={(e) => setInstructionsInput(e.target.value)}
                    placeholder="Run unit tests after editing and report results..."
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Labels (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={labelsInput}
                    onChange={(e) => setLabelsInput(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 mt-4">
                  <input
                    type="checkbox"
                    checked={allowShared}
                    onChange={(e) => setAllowShared(e.target.checked)}
                    className="rounded border-slate-700 bg-midnight-950 text-indigo-600"
                  />
                  Allow shared multi-agent assignment on this task
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={createTaskMutation.isPending}
                  className="px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  {createTaskMutation.isPending ? 'Creating...' : 'Create Task'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5 bg-midnight-900 p-3 rounded-lg border border-slate-800/80">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter tasks..."
            className="w-full bg-midnight-950 border border-slate-800 rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-100"
          />
        </div>

        <select
          aria-label="Filter by Project"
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
          aria-label="Filter by Agent"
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

        <select
          aria-label="Filter by Priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Kanban Board vs Table View */}
      {isLoading ? (
        <div className="h-72 rounded-xl bg-midnight-900 border border-slate-800 animate-pulse" />
      ) : viewMode === 'kanban' ? (
        <div className="flex gap-3.5 overflow-x-auto pb-4">
          {BOARD_COLUMNS.map((colStatus) => {
            const colTasks = tasks.filter((t) => t.status === colStatus);
            return (
              <div
                key={colStatus}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnColumn(colStatus)}
                className="w-72 shrink-0 rounded-xl bg-midnight-900 border border-slate-800/80 flex flex-col max-h-[680px]"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TaskStatusBadge status={colStatus} />
                  </div>
                  <span className="text-xs font-mono text-slate-400">{colTasks.length}</span>
                </div>

                <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                  {colTasks.length === 0 ? (
                    <div className="py-8 text-center text-[11px] text-slate-500 border border-dashed border-slate-800 rounded-lg">
                      No tasks in {colStatus}
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const allowedTransitions = VALID_TASK_TRANSITIONS[task.status] || [];
                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={() => setDraggedTaskId(task.id)}
                          onClick={() => setSelectedTaskId(task.id)}
                          className="cursor-pointer p-3 rounded-lg bg-midnight-850 hover:bg-midnight-800 border border-slate-800/90 hover:border-indigo-500/40 transition-colors space-y-2"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-mono text-slate-400 truncate">
                              {task.projectName}
                            </span>
                            <div className="flex items-center gap-1">
                              {task.isDemo && <DemoBadge />}
                              <TaskPriorityBadge priority={task.priority} />
                            </div>
                          </div>

                          <div className="text-xs font-semibold text-slate-100 leading-snug">
                            {task.title}
                          </div>

                          {task.isBlockedByDependencies && task.status !== 'Completed' && (
                            <div className="inline-flex items-center gap-1 text-[10px] text-rose-300 bg-rose-500/10 border border-rose-500/25 px-1.5 py-0.5 rounded">
                              <AlertCircle className="w-3 h-3" /> Blocked by dependency
                            </div>
                          )}

                          {task.labels.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {task.labels.slice(0, 3).map((lbl) => (
                                <span
                                  key={lbl}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-midnight-950 text-slate-400 border border-slate-800"
                                >
                                  {lbl}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Bot className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                              <span className="truncate">
                                {task.assignedAgentName || 'Unassigned'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {task.handoffCount > 0 && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-violet-300"
                                  title="Handoff count"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  {task.handoffCount}
                                </span>
                              )}
                              {task.commentCount > 0 && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-slate-400"
                                  title="Comments"
                                >
                                  <MessageSquare className="w-3 h-3" />
                                  {task.commentCount}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Quick Transition Selector & Run Button */}
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="pt-1 flex items-center justify-between gap-1.5"
                          >
                            <select
                              aria-label={`Move ${task.title}`}
                              value=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  transitionMutation.mutate({
                                    taskId: task.id,
                                    status: e.target.value as TaskStatus,
                                  });
                                }
                              }}
                              className="flex-1 bg-midnight-950 border border-slate-800 rounded px-2 py-1 text-[10px] text-slate-300"
                            >
                              <option value="">Move to status...</option>
                              {allowedTransitions.map((nextSt) => (
                                <option key={nextSt} value={nextSt}>
                                  → {nextSt}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                openQuickRunModal({
                                  projectId: task.projectId,
                                  taskId: task.id,
                                  agentId: task.assignedAgentId,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/35 text-[10px] font-semibold shrink-0"
                              title="Launch real AI coding agent on this task"
                            >
                              <Play className="w-2.5 h-2.5 fill-current" /> Run
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <div className="rounded-xl bg-midnight-900 border border-slate-800/80 overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-midnight-950/50">
                <th className="py-2.5 px-4">Task</th>
                <th className="py-2.5 px-4">Project</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Priority</th>
                <th className="py-2.5 px-4">Assigned Agent</th>
                <th className="py-2.5 px-4">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {tasks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No tasks match the current filter criteria.
                  </td>
                </tr>
              ) : (
                tasks.map((task) => (
                  <tr
                    key={task.id}
                    onClick={() => setSelectedTaskId(task.id)}
                    className="cursor-pointer hover:bg-midnight-850/80"
                  >
                    <td className="py-3 px-4 font-medium text-slate-100">
                      <div className="flex items-center gap-2">
                        <span>{task.title}</span>
                        {task.isDemo && <DemoBadge />}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-400">{task.projectName}</td>
                    <td className="py-3 px-4">
                      <TaskStatusBadge status={task.status} />
                    </td>
                    <td className="py-3 px-4">
                      <TaskPriorityBadge priority={task.priority} />
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      {task.assignedAgentName || 'Unassigned'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                      {formatRelativeTime(task.updatedAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Right-Side Task Details Drawer */}
      {selectedTaskId && taskDetailData && (
        <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-midnight-900 border-l border-slate-700/80 shadow-2xl z-40 flex flex-col">
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <TaskStatusBadge status={taskDetailData.task.status} />
              <TaskPriorityBadge priority={taskDetailData.task.priority} />
              <span className="text-xs font-mono text-slate-400 truncate">
                {taskDetailData.task.projectName}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  openQuickRunModal({
                    projectId: taskDetailData.task.projectId,
                    taskId: taskDetailData.task.id,
                    agentId: taskDetailData.task.assignedAgentId,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Run Agent on Task
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Delete task "${taskDetailData.task.title}"?`)) {
                    deleteTaskMutation.mutate(taskDetailData.task.id);
                  }
                }}
                className="p-1.5 rounded hover:bg-rose-500/20 text-rose-400"
                title="Delete task"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedTaskId(null)}
                className="p-1.5 rounded hover:bg-midnight-800 text-slate-400 hover:text-slate-200"
                aria-label="Close task panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-5 overflow-y-auto flex-1 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                {taskDetailData.task.title}
              </h3>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed whitespace-pre-wrap">
                {taskDetailData.task.description || 'No description provided.'}
              </p>
            </div>

            {/* Status & Agent Assignment Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Transition Status
                </label>
                <select
                  value={taskDetailData.task.status}
                  onChange={(e) =>
                    transitionMutation.mutate({
                      taskId: taskDetailData.task.id,
                      status: e.target.value as TaskStatus,
                    })
                  }
                  className="w-full bg-midnight-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value={taskDetailData.task.status}>
                    Current: {taskDetailData.task.status}
                  </option>
                  {(VALID_TASK_TRANSITIONS[taskDetailData.task.status] || []).map((st) => (
                    <option key={st} value={st}>
                      Move to {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Claim / Assign Agent
                </label>
                <select
                  value={taskDetailData.task.assignedAgentId || ''}
                  onChange={(e) => {
                    if (e.target.value) {
                      claimTaskMutation.mutate({
                        taskId: taskDetailData.task.id,
                        agentId: e.target.value,
                      });
                    }
                  }}
                  className="w-full bg-midnight-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="">
                    {taskDetailData.task.assignedAgentName
                      ? `Assigned: ${taskDetailData.task.assignedAgentName}`
                      : 'Select agent to claim...'}
                  </option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName} ({a.status})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Acceptance Criteria */}
            {taskDetailData.task.acceptanceCriteria.length > 0 && (
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                  <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                  Acceptance Criteria
                </div>
                <ul className="space-y-1.5">
                  {taskDetailData.task.acceptanceCriteria.map((item, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 text-xs text-slate-300 bg-midnight-850/60 px-3 py-1.5 rounded border border-slate-800/70"
                    >
                      <span className="font-mono text-indigo-400">{i + 1}.</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Dependencies */}
            {taskDetailData.task.dependencies.length > 0 && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                  Task Dependencies
                </div>
                <div className="space-y-1.5">
                  {taskDetailData.task.dependencies.map((dep) => (
                    <div
                      key={dep.id}
                      className="flex items-center justify-between p-2 rounded bg-midnight-850 border border-slate-800 text-xs"
                    >
                      <span className="text-slate-200">{dep.dependsOnTitle}</span>
                      <TaskStatusBadge status={dep.dependsOnStatus} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Active File Claims for this Task */}
            {taskDetailData.activeFileClaims.length > 0 && (
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                  <FileLock2 className="w-3.5 h-3.5 text-amber-400" />
                  Locked Files ({taskDetailData.activeFileClaims.length})
                </div>
                <div className="space-y-1.5">
                  {taskDetailData.activeFileClaims.map((fc) => (
                    <div
                      key={fc.id}
                      className="p-2.5 rounded bg-midnight-850 border border-slate-800 flex items-center justify-between text-xs"
                    >
                      <code className="font-mono text-amber-300">{fc.filePath}</code>
                      <span className="text-slate-400">by {fc.agentName}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Latest Handoff Summary */}
            {taskDetailData.latestHandoff && (
              <div className="p-3.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-indigo-300">
                    Latest Handoff (v{taskDetailData.latestHandoff.version})
                  </span>
                  <span className="font-mono text-[10px] text-indigo-300 uppercase">
                    {taskDetailData.latestHandoff.status}
                  </span>
                </div>
                <p className="text-xs text-slate-200">{taskDetailData.latestHandoff.summary}</p>
                {taskDetailData.latestHandoff.recommendedNextSteps && (
                  <p className="text-[11px] text-slate-400">
                    Next steps: {taskDetailData.latestHandoff.recommendedNextSteps}
                  </p>
                )}
              </div>
            )}

            {/* Comments Thread */}
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                Task Comments ({taskDetailData.comments.length})
              </div>
              <div className="space-y-2 mb-3">
                {taskDetailData.comments.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded bg-midnight-850 border border-slate-800 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span className="font-semibold text-slate-200">
                        {c.authorAgentName || c.authorUserName || 'Participant'}
                      </span>
                      <span className="font-mono">{formatRelativeTime(c.createdAt)}</span>
                    </div>
                    <p className="text-slate-300 whitespace-pre-wrap">{c.content}</p>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (commentText.trim()) {
                    addCommentMutation.mutate();
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add implementation note or blocker comment..."
                  className="flex-1 bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  disabled={addCommentMutation.isPending}
                  className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" /> Post
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
