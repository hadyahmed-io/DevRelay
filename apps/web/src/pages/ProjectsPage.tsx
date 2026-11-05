import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FolderGit2,
  Plus,
  Search,
  GitBranch,
  ExternalLink,
  Archive,
  Trash2,
  Edit3,
  FileLock2,
  Bot,
  KanbanSquare,
  FolderOpen,
  Play,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { Project, ProjectStatus } from '../types';
import {
  AgentStatusBadge,
  DemoBadge,
  formatRelativeTime,
  TaskPriorityBadge,
  TaskStatusBadge,
} from '../components/ui/Badges';

export const ProjectsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);
  const addToast = useAppStore((s) => s.addToast);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [workspacePath, setWorkspacePath] = useState('');
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [techTagsInput, setTechTagsInput] = useState('TypeScript, React, Node.js');
  const [status, setStatus] = useState<ProjectStatus>('active');

  const { data, isLoading } = useQuery({
    queryKey: ['projects', activeWorkspaceId, statusFilter, search, tagFilter],
    queryFn: () =>
      api.listProjects(activeWorkspaceId!, {
        status: statusFilter || undefined,
        search: search || undefined,
        tag: tagFilter || undefined,
      }),
    enabled: Boolean(activeWorkspaceId),
  });

  const projects = data?.projects ?? [];
  const activeSelectedId = selectedProjectId || projects[0]?.id || null;

  const { data: detailsData } = useQuery({
    queryKey: ['project-details', activeWorkspaceId, activeSelectedId],
    queryFn: () => api.getProjectDetails(activeWorkspaceId!, activeSelectedId!),
    enabled: Boolean(activeWorkspaceId && activeSelectedId),
  });

  const allTags = Array.from(new Set(projects.flatMap((p) => p.techTags)));

  const handleBrowseFolder = async () => {
    try {
      const res = await api.selectFolderDialog(workspacePath || undefined);
      if (!res.cancelled && res.path) {
        setWorkspacePath(res.path);
      }
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Folder Selection Failed',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const createMutation = useMutation({
    mutationFn: () =>
      api.createProject(activeWorkspaceId!, {
        name: name.trim(),
        description: description.trim(),
        workspacePath: workspacePath.trim() || null,
        repositoryUrl: repositoryUrl.trim() || null,
        defaultBranch: defaultBranch.trim() || 'main',
        techTags: techTagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        status,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['projects', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      setSelectedProjectId(res.project.id);
      setShowCreateForm(false);
      setName('');
      setDescription('');
      setWorkspacePath('');
      setRepositoryUrl('');
      addToast({
        type: 'success',
        title: 'Project Created',
        message: `"${res.project.name}" added to workspace.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to create project', message: err.message });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; updates: Record<string, unknown> }) =>
      api.updateProject(activeWorkspaceId!, payload.id, payload.updates),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['projects', activeWorkspaceId] });
      queryClient.invalidateQueries({
        queryKey: ['project-details', activeWorkspaceId, res.project.id],
      });
      setEditingProject(null);
      addToast({
        type: 'success',
        title: 'Project Updated',
        message: `"${res.project.name}" saved.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to update project', message: err.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (projectId: string) => api.deleteProject(activeWorkspaceId!, projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      setSelectedProjectId(null);
      addToast({ type: 'info', title: 'Project Deleted' });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to delete project', message: err.message });
    },
  });

  const openEditForm = (proj: Project) => {
    setEditingProject(proj);
    setName(proj.name);
    setDescription(proj.description);
    setWorkspacePath(proj.workspacePath || '');
    setRepositoryUrl(proj.repositoryUrl || '');
    setDefaultBranch(proj.defaultBranch || 'main');
    setTechTagsInput(proj.techTags.join(', '));
    setStatus(proj.status);
    setShowCreateForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Software Projects</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Manage local Windows workspace folders, repositories, project tasks, and active file locks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingProject(null);
            setName('');
            setDescription('');
            setWorkspacePath('');
            setRepositoryUrl('');
            setDefaultBranch('main');
            setTechTagsInput('TypeScript, React, Node.js');
            setStatus('active');
            setShowCreateForm((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
        >
          <Plus className="w-4 h-4" />
          New Project
        </button>
      </div>

      {/* Create / Edit Project Form */}
      {(showCreateForm || editingProject) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editingProject) {
              updateMutation.mutate({
                id: editingProject.id,
                updates: {
                  name: name.trim(),
                  description: description.trim(),
                  workspacePath: workspacePath.trim() || null,
                  repositoryUrl: repositoryUrl.trim() || null,
                  defaultBranch: defaultBranch.trim() || 'main',
                  techTags: techTagsInput
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean),
                  status,
                },
              });
            } else {
              createMutation.mutate();
            }
          }}
          className="p-5 rounded-xl bg-midnight-900 border border-indigo-500/30 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              {editingProject ? `Edit Project: ${editingProject.name}` : 'Create Software Project'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setEditingProject(null);
              }}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="project-name-input"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Project Name *
              </label>
              <input
                id="project-name-input"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Portfolio Website"
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="project-tags-input"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Technology Tags (comma-separated)
              </label>
              <input
                id="project-tags-input"
                type="text"
                value={techTagsInput}
                onChange={(e) => setTechTagsInput(e.target.value)}
                placeholder="TypeScript, Node.js, SQLite"
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="project-workspace-path-input"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Local Windows Workspace Directory (Used by AI Coding Agents)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="project-workspace-path-input"
                  type="text"
                  value={workspacePath}
                  onChange={(e) => setWorkspacePath(e.target.value)}
                  placeholder="C:\Users\...\your-repository"
                  className="flex-1 bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleBrowseFolder}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-midnight-800 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
                  Browse Folder
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="project-repo-input"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Repository URL (optional)
              </label>
              <input
                id="project-repo-input"
                type="text"
                value={repositoryUrl}
                onChange={(e) => setRepositoryUrl(e.target.value)}
                placeholder="https://github.com/org/repo"
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="project-branch-input"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Default Branch
                </label>
                <input
                  id="project-branch-input"
                  type="text"
                  value={defaultBranch}
                  onChange={(e) => setDefaultBranch(e.target.value)}
                  placeholder="main"
                  className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label
                  htmlFor="project-status-select"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Status
                </label>
                <select
                  id="project-status-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="completed">Completed</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="project-description-input"
              className="block text-xs font-medium text-slate-300 mb-1"
            >
              Description
            </label>
            <textarea
              id="project-description-input"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the project architecture and coordination scope..."
              className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
            >
              {editingProject ? 'Save Project Changes' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 bg-midnight-900 p-3 rounded-lg border border-slate-800/80">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects by name or description..."
            className="w-full bg-midnight-950 border border-slate-800 rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <select
          aria-label="Filter by Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
          <option value="archived">Archived</option>
        </select>

        <select
          aria-label="Filter by Technology"
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="bg-midnight-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Technologies</option>
          {allTags.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>
      </div>

      {/* Main Split View: Project Cards + Selected Project Details */}
      {isLoading ? (
        <div className="h-48 rounded-lg bg-midnight-900 border border-slate-800 animate-pulse" />
      ) : projects.length === 0 ? (
        <div className="p-10 rounded-xl bg-midnight-900 border border-slate-800/80 text-center">
          <FolderGit2 className="w-8 h-8 text-slate-500 mx-auto mb-2" />
          <h3 className="text-sm font-semibold text-slate-200">No projects found</h3>
          <p className="text-xs text-slate-400 mt-1">
            Create a software project above to start assigning tasks and coordinating file claims.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Project List */}
          <div className="lg:col-span-5 space-y-3">
            {projects.map((proj) => {
              const isSelected = proj.id === activeSelectedId;
              return (
                <div
                  key={proj.id}
                  onClick={() => setSelectedProjectId(proj.id)}
                  className={`cursor-pointer p-4 rounded-lg border transition-colors ${
                    isSelected
                      ? 'bg-midnight-850 border-indigo-500/50'
                      : 'bg-midnight-900 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderGit2 className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {proj.name}
                      </span>
                      {proj.isDemo && <DemoBadge />}
                    </div>
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-midnight-950 text-slate-300 border border-slate-800">
                      {proj.status}
                    </span>
                  </div>

                  {proj.description && (
                    <p className="text-xs text-slate-400 mt-1.5 line-clamp-2">
                      {proj.description}
                    </p>
                  )}

                  {proj.workspacePath && (
                    <div className="mt-2 px-2 py-1 rounded bg-midnight-950 border border-slate-800 font-mono text-[10px] text-slate-300 truncate">
                      {proj.workspacePath}
                    </div>
                  )}

                  {proj.techTags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {proj.techTags.map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 pt-2.5 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-400">
                    <div className="flex items-center gap-3">
                      <span>
                        {proj.completedTaskCount}/{proj.taskCount} tasks
                      </span>
                      <span>•</span>
                      <span>{proj.activeClaimCount} locks</span>
                      <span>•</span>
                      <span>{proj.agentCount} agents</span>
                    </div>
                    {proj.defaultBranch && (
                      <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                        <GitBranch className="w-3 h-3" />
                        {proj.defaultBranch}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Column: Selected Project Details */}
          <div className="lg:col-span-7">
            {detailsData ? (
              <div className="rounded-xl bg-midnight-900 border border-slate-800/80 p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-100">
                        {detailsData.project.name}
                      </h3>
                      {detailsData.project.isDemo && <DemoBadge />}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      {detailsData.project.description || 'No description provided.'}
                    </p>
                    {detailsData.project.workspacePath && (
                      <div className="flex items-center gap-2 mt-2">
                        <code className="px-2 py-0.5 rounded bg-midnight-950 border border-slate-800 text-[11px] font-mono text-emerald-300 truncate">
                          {detailsData.project.workspacePath}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            api.openInExplorer(detailsData.project.workspacePath!).catch(() => {})
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:underline shrink-0"
                        >
                          <FolderOpen className="w-3 h-3" /> Open Folder
                        </button>
                      </div>
                    )}
                    {detailsData.project.repositoryUrl && (
                      <a
                        href={detailsData.project.repositoryUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-mono text-indigo-400 hover:underline mt-1.5"
                      >
                        {detailsData.project.repositoryUrl}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        openQuickRunModal({ projectId: detailsData.project.id })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                    >
                      <Play className="w-3 h-3 fill-current" /> Run Agent
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(detailsData.project)}
                      className="p-1.5 rounded bg-midnight-850 hover:bg-midnight-800 border border-slate-700 text-slate-300"
                      title="Edit project"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateMutation.mutate({
                          id: detailsData.project.id,
                          updates: {
                            status:
                              detailsData.project.status === 'archived' ? 'active' : 'archived',
                          },
                        })
                      }
                      className="p-1.5 rounded bg-midnight-850 hover:bg-midnight-800 border border-slate-700 text-slate-300"
                      title={
                        detailsData.project.status === 'archived'
                          ? 'Unarchive project'
                          : 'Archive project'
                      }
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete project "${detailsData.project.name}" and all associated tasks and file claims?`
                          )
                        ) {
                          deleteMutation.mutate(detailsData.project.id);
                        }
                      }}
                      className="p-1.5 rounded bg-midnight-850 hover:bg-rose-500/20 border border-slate-700 text-rose-400"
                      title="Delete project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Associated Tasks */}
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2.5">
                    <KanbanSquare className="w-3.5 h-3.5 text-indigo-400" />
                    Project Tasks ({detailsData.tasks.length})
                  </div>
                  {detailsData.tasks.length === 0 ? (
                    <div className="p-3 rounded bg-midnight-950/60 border border-slate-800/60 text-xs text-slate-500">
                      No tasks created for this project yet.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {detailsData.tasks.map((t) => (
                        <div
                          key={t.id}
                          className="p-2.5 rounded bg-midnight-850 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-100 truncate">{t.title}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {t.assignedAgentName
                                ? `Assigned to ${t.assignedAgentName}`
                                : 'Unassigned'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                openQuickRunModal({
                                  projectId: detailsData.project.id,
                                  taskId: t.id,
                                  agentId: t.assignedAgentId,
                                })
                              }
                              className="p-1 rounded bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30"
                              title="Run Agent on Task"
                            >
                              <Play className="w-3 h-3" />
                            </button>
                            <TaskPriorityBadge priority={t.priority} />
                            <TaskStatusBadge status={t.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Project Agents & Active Claims */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                      <Bot className="w-3.5 h-3.5 text-emerald-400" />
                      Project Agents ({detailsData.agents.length})
                    </div>
                    {detailsData.agents.length === 0 ? (
                      <div className="p-3 rounded bg-midnight-950/60 border border-slate-800/60 text-xs text-slate-500">
                        No agents scoped specifically to this project.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {detailsData.agents.map((a) => (
                          <div
                            key={a.id}
                            className="p-2 rounded bg-midnight-850 border border-slate-800 flex items-center justify-between text-xs"
                          >
                            <span className="font-medium text-slate-200 truncate">
                              {a.displayName}
                            </span>
                            <AgentStatusBadge status={a.status} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                      <FileLock2 className="w-3.5 h-3.5 text-amber-400" />
                      Active File Claims ({detailsData.fileClaims.length})
                    </div>
                    {detailsData.fileClaims.length === 0 ? (
                      <div className="p-3 rounded bg-midnight-950/60 border border-slate-800/60 text-xs text-slate-500">
                        No active file claims in this project.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {detailsData.fileClaims.map((fc) => (
                          <div
                            key={fc.id}
                            className="p-2 rounded bg-midnight-850 border border-slate-800 text-xs"
                          >
                            <code className="font-mono text-amber-300">{fc.filePath}</code>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Locked by {fc.agentName}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Recent Project Activity */}
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                    Recent Project Activity
                  </div>
                  {detailsData.recentActivity.length === 0 ? (
                    <div className="text-xs text-slate-500">No project events yet.</div>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {detailsData.recentActivity.slice(0, 8).map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between text-xs py-1 border-b border-slate-800/50"
                        >
                          <span className="text-slate-300 truncate">{ev.title}</span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0 ml-2">
                            {formatRelativeTime(ev.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-8 rounded-xl bg-midnight-900 border border-slate-800 text-center text-xs text-slate-400">
                Select a project on the left to inspect its tasks, agents, file claims, and activity.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
