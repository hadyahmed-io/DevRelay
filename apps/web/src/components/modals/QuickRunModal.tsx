import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Play,
  X,
  FolderOpen,
  ShieldCheck,
  AlertTriangle,
  Bot,
  FileLock2,
  Sparkles,
  Clock,
} from 'lucide-react';
import { useAppStore } from '../../stores/app-store';
import { api } from '../../services/api';
import { ProviderId } from '../../types';
import { ProviderAuthBadge, ProviderBadge } from '../ui/Badges';

export const QuickRunModal: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const isOpen = useAppStore((s) => s.quickRunModalOpen);
  const defaults = useAppStore((s) => s.quickRunDefaults);
  const closeModal = useAppStore((s) => s.closeQuickRunModal);
  const addToast = useAppStore((s) => s.addToast);

  const { data: projectsData } = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () => api.listProjects(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId && isOpen),
  });

  const { data: tasksData } = useQuery({
    queryKey: ['tasks', activeWorkspaceId],
    queryFn: () => api.listTasks(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId && isOpen),
  });

  const { data: agentsData } = useQuery({
    queryKey: ['agents', activeWorkspaceId],
    queryFn: () => api.listAgents(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId && isOpen),
  });

  const { data: providersData } = useQuery({
    queryKey: ['providers', activeWorkspaceId],
    queryFn: () => api.listProviders(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId && isOpen),
  });

  const projects = projectsData?.projects ?? [];
  const tasks = tasksData?.tasks ?? [];
  const agents = agentsData?.agents ?? [];
  const providers = providersData?.providers ?? [];

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState<ProviderId>('google-antigravity-cli');
  const [workingDirectory, setWorkingDirectory] = useState('');
  const [customPrompt, setCustomPrompt] = useState('');
  const [execMode, setExecMode] = useState<'accept-edits' | 'auto' | 'plan' | 'read-only'>('accept-edits');
  const [autoClaimFiles, setAutoClaimFiles] = useState(true);
  const [timeoutSeconds, setTimeoutSeconds] = useState(180);

  useEffect(() => {
    if (!isOpen) return;
    const initialTask = defaults.taskId ? tasks.find((t) => t.id === defaults.taskId) : undefined;
    const projId =
      defaults.projectId || initialTask?.projectId || projects[0]?.id || '';
    const proj = projects.find((p) => p.id === projId);

    setSelectedProjectId(projId);
    setSelectedTaskId(defaults.taskId || '');

    const agtId =
      defaults.agentId || initialTask?.assignedAgentId || agents[0]?.id || '';
    setSelectedAgentId(agtId);

    const agt = agents.find((a) => a.id === agtId);
    if (defaults.providerId) {
      setSelectedProviderId(defaults.providerId);
    } else if (
      agt?.providerId === 'google-antigravity-cli' ||
      agt?.providerId === 'openai-codex-cli'
    ) {
      setSelectedProviderId(agt.providerId);
    } else {
      setSelectedProviderId('google-antigravity-cli');
    }

    setWorkingDirectory(proj?.workspacePath || '');
    setCustomPrompt('');
  }, [isOpen, defaults, projects, tasks, agents]);

  const handleProjectChange = (projectId: string) => {
    setSelectedProjectId(projectId);
    const proj = projects.find((p) => p.id === projectId);
    if (proj?.workspacePath) {
      setWorkingDirectory(proj.workspacePath);
    }
  };

  const handleAgentChange = (agentId: string) => {
    setSelectedAgentId(agentId);
    const agt = agents.find((a) => a.id === agentId);
    if (
      agt?.providerId === 'google-antigravity-cli' ||
      agt?.providerId === 'openai-codex-cli'
    ) {
      setSelectedProviderId(agt.providerId);
    }
  };

  const handleBrowseFolder = async () => {
    try {
      const res = await api.selectFolderDialog(workingDirectory || undefined);
      if (!res.cancelled && res.path) {
        setWorkingDirectory(res.path);
      }
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Folder Selection Failed',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const startExecMutation = useMutation({
    mutationFn: () =>
      api.startExecution(activeWorkspaceId!, {
        projectId: selectedProjectId,
        taskId: selectedTaskId || null,
        agentId: selectedAgentId || null,
        providerId: selectedProviderId,
        workingDirectory: workingDirectory.trim() || null,
        customPrompt: customPrompt.trim() || undefined,
        permissions: {
          mode: execMode,
          sandbox: execMode === 'read-only',
          allowFileEdits: execMode !== 'read-only' && execMode !== 'plan',
          autoClaimFiles,
          timeoutSeconds,
        },
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['executions', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['agents', activeWorkspaceId] });
      addToast({
        type: 'info',
        title: 'Agent Execution Started',
        message: `Spawned ${selectedProviderId} (PID ${res.execution.pid ?? 'starting'}).`,
      });
      closeModal();
      navigate(`/executions?executionId=${res.execution.id}`);
    },
    onError: (err: Error) => {
      addToast({
        type: 'error',
        title: 'Could Not Launch Agent Execution',
        message: err.message,
      });
    },
  });

  if (!isOpen) return null;

  const selectedTask = tasks.find((t) => t.id === selectedTaskId);
  const selectedProvider = providers.find((p) => p.id === selectedProviderId);
  const projectTasks = tasks.filter(
    (t) => !selectedProjectId || t.projectId === selectedProjectId
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-xl bg-midnight-900 border border-slate-700/90 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-midnight-950/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Play className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Launch Real AI Agent Execution
              </h2>
              <p className="text-xs text-slate-400">
                Spawns a verified local CLI process with DevRelay task context, file claim guards, and live output streaming.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Project */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Project *
              </label>
              <select
                value={selectedProjectId}
                onChange={(e) => handleProjectChange(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Task */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Target Task (Injects Context & Locks)
              </label>
              <select
                value={selectedTaskId}
                onChange={(e) => setSelectedTaskId(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="">Ad-hoc Prompt Execution (No Task Bound)</option>
                {projectTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.status}] {t.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Agent & Provider */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Assigned Agent Identity
              </label>
              <div className="relative">
                <select
                  value={selectedAgentId}
                  onChange={(e) => handleAgentChange(e.target.value)}
                  className="w-full bg-midnight-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="">Unbound Provider Execution</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName} ({a.status})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                CLI Execution Provider *
              </label>
              <select
                value={selectedProviderId}
                onChange={(e) => setSelectedProviderId(e.target.value as ProviderId)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="google-antigravity-cli">
                  Google Antigravity CLI (agy.exe)
                </option>
                <option value="openai-codex-cli">
                  OpenAI Codex CLI (codex.exe)
                </option>
              </select>
            </div>
          </div>

          {/* Provider Live Status Banner */}
          {selectedProvider && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                selectedProvider.installed && selectedProvider.authStatus === 'authenticated'
                  ? 'bg-emerald-500/5 border-emerald-500/25 text-slate-200'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <ProviderBadge providerId={selectedProvider.id} />
                  <ProviderAuthBadge
                    installed={selectedProvider.installed}
                    authStatus={selectedProvider.authStatus}
                  />
                  {selectedProvider.version && (
                    <span className="font-mono text-[11px] text-slate-400">
                      v{selectedProvider.version}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-300">{selectedProvider.authDetails}</p>
                {selectedProvider.errorMessage && (
                  <p className="text-[11px] text-amber-300 flex items-center gap-1 mt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{selectedProvider.errorMessage}</span>
                  </p>
                )}
              </div>
              <div className="text-right font-mono text-[10px] text-slate-400 shrink-0 max-w-[220px] truncate">
                {selectedProvider.binaryPath || 'Not detected'}
              </div>
            </div>
          )}

          {/* Working Directory */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Local Windows Working Directory *
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={workingDirectory}
                onChange={(e) => setWorkingDirectory(e.target.value)}
                placeholder="C:\Users\...\your-project"
                className="flex-1 bg-midnight-950 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleBrowseFolder}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-midnight-800 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
                Browse Folder
              </button>
            </div>
          </div>

          {/* Selected Task Context Preview */}
          {selectedTask && (
            <div className="p-3 rounded-lg bg-midnight-950/90 border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Injected Task Context Preview
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  Priority: {selectedTask.priority}
                </span>
              </div>
              <div className="text-xs font-medium text-slate-100">{selectedTask.title}</div>
              {selectedTask.description && (
                <p className="text-xs text-slate-400 line-clamp-2">{selectedTask.description}</p>
              )}
              {selectedTask.relevantFiles.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <FileLock2 className="w-3 h-3 text-indigo-400" /> Target files:
                  </span>
                  {selectedTask.relevantFiles.map((f) => (
                    <span
                      key={f}
                      className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[10px] text-slate-200"
                    >
                      {f}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Additional Instructions / Prompt */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              {selectedTask
                ? 'Additional Execution Instructions (Appended to Task Context)'
                : 'Execution Prompt *'}
            </label>
            <textarea
              rows={3}
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder={
                selectedTask
                  ? 'Optional extra instructions for the agent on this run...'
                  : 'Describe what the coding agent should inspect, implement, or verify...'
              }
              className="w-full bg-midnight-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Permissions & Guardrails */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Permission Mode
              </label>
              <select
                value={execMode}
                onChange={(e) =>
                  setExecMode(
                    e.target.value as 'accept-edits' | 'auto' | 'plan' | 'read-only'
                  )
                }
                className="w-full bg-midnight-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="accept-edits">Accept Edits (Workspace Write)</option>
                <option value="auto">Auto Mode (Headless Tool Use)</option>
                <option value="plan">Plan / Read-Only Analysis</option>
                <option value="read-only">Strict Sandbox (Read-Only)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-indigo-400" />
                Execution Timeout
              </label>
              <select
                value={timeoutSeconds}
                onChange={(e) => setTimeoutSeconds(Number(e.target.value))}
                className="w-full bg-midnight-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value={60}>60 seconds</option>
                <option value={120}>2 minutes</option>
                <option value={180}>3 minutes</option>
                <option value={300}>5 minutes</option>
                <option value={600}>10 minutes</option>
              </select>
            </div>

            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoClaimFiles}
                  onChange={(e) => setAutoClaimFiles(e.target.checked)}
                  className="rounded border-slate-700 bg-midnight-950 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Auto-claim target files</span>
              </label>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-midnight-950/60 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <Bot className="w-3.5 h-3.5 text-indigo-400" />
            <span>Spawns with shell: false & streams real stdout/stderr</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeModal}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                startExecMutation.isPending ||
                !selectedProjectId ||
                (!selectedTaskId && !customPrompt.trim())
              }
              onClick={() => startExecMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              {startExecMutation.isPending ? 'Spawning Process...' : 'Launch Agent Execution'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
