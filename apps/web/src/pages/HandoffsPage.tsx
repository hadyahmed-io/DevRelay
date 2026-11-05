import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Plus,
  CheckCircle2,
  FileCode2,
  FlaskConical,
  AlertTriangle,
  Compass,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { DemoBadge, formatRelativeTime } from '../components/ui/Badges';

export const HandoffsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const addToast = useAppStore((s) => s.addToast);

  const [selectedHandoffId, setSelectedHandoffId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');

  // Form state
  const [taskId, setTaskId] = useState('');
  const [fromAgentId, setFromAgentId] = useState('');
  const [toAgentId, setToAgentId] = useState('');
  const [summary, setSummary] = useState('');
  const [workCompleted, setWorkCompleted] = useState('');
  const [filesModifiedInput, setFilesModifiedInput] = useState('src/api/users.ts');
  const [decisions, setDecisions] = useState('');
  const [assumptions, setAssumptions] = useState('');
  const [testsExecuted, setTestsExecuted] = useState('vitest run');
  const [testResults, setTestResults] = useState('All unit tests passing');
  const [remainingWork, setRemainingWork] = useState('');
  const [knownIssues, setKnownIssues] = useState('');
  const [blockers, setBlockers] = useState('');
  const [nextSteps, setNextSteps] = useState('');
  const [transferOwnership, setTransferOwnership] = useState(true);

  const { data: handoffsData, isLoading } = useQuery({
    queryKey: ['handoffs', activeWorkspaceId, statusFilter],
    queryFn: () =>
      api.listHandoffs(activeWorkspaceId!, {
        status: statusFilter || undefined,
      }),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: tasksData } = useQuery({
    queryKey: ['tasks', activeWorkspaceId],
    queryFn: () => api.listTasks(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: agentsData } = useQuery({
    queryKey: ['agents', activeWorkspaceId],
    queryFn: () => api.listAgents(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const handoffs = handoffsData?.handoffs ?? [];
  const tasks = tasksData?.tasks ?? [];
  const agents = agentsData?.agents ?? [];

  const activeHandoff =
    handoffs.find((h) => h.id === selectedHandoffId) || handoffs[0] || null;

  const createMutation = useMutation({
    mutationFn: () =>
      api.createHandoff(activeWorkspaceId!, taskId || tasks[0]?.id || '', {
        fromAgentId: fromAgentId || agents[0]?.id || '',
        toAgentId: toAgentId || null,
        summary: summary.trim(),
        workCompleted: workCompleted.trim(),
        filesModified: filesModifiedInput
          .split(',')
          .map((f) => f.trim())
          .filter(Boolean),
        implementationDecisions: decisions.trim(),
        technicalAssumptions: assumptions.trim(),
        testsExecuted: testsExecuted.trim(),
        testResults: testResults.trim(),
        remainingWork: remainingWork.trim(),
        knownIssues: knownIssues.trim(),
        blockers: blockers.trim(),
        recommendedNextSteps: nextSteps.trim(),
        transferTaskOwnership: transferOwnership,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['handoffs', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      setSelectedHandoffId(res.handoff.id);
      setShowCreateForm(false);
      setSummary('');
      setWorkCompleted('');
      addToast({
        type: 'success',
        title: `Handoff v${res.handoff.version} Submitted`,
        message: `Recorded structured context for "${res.handoff.taskTitle}".`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to submit handoff', message: err.message });
    },
  });

  const acknowledgeMutation = useMutation({
    mutationFn: (handoffId: string) => api.acknowledgeHandoff(activeWorkspaceId!, handoffId),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['handoffs', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
      addToast({
        type: 'success',
        title: 'Handoff Acknowledged',
        message: `Handoff v${res.handoff.version} marked as acknowledged.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Could not acknowledge handoff', message: err.message });
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Structured Context & Task Handoffs
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Preserve implementation decisions, modified files, test outcomes, and next steps when
            tasks move between agents.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter Handoffs by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-midnight-900 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="superseded">Superseded (Historical)</option>
          </select>

          <button
            type="button"
            onClick={() => {
              if (!taskId && tasks[0]) setTaskId(tasks[0].id);
              if (!fromAgentId && agents[0]) setFromAgentId(agents[0].id);
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            Submit Handoff Report
          </button>
        </div>
      </div>

      {/* Create Handoff Form */}
      {showCreateForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="p-5 rounded-xl bg-midnight-900 border border-indigo-500/30 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              Submit Structured Task Handoff Report
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          {tasks.length === 0 || agents.length === 0 ? (
            <div className="text-xs text-amber-300">
              Requires at least one Task and one registered Agent in the workspace.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Task *</label>
                  <select
                    required
                    value={taskId || tasks[0]?.id || ''}
                    onChange={(e) => setTaskId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Submitting Agent *
                  </label>
                  <select
                    required
                    value={fromAgentId || agents[0]?.id || ''}
                    onChange={(e) => setFromAgentId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Receiving Agent (optional)
                  </label>
                  <select
                    value={toAgentId}
                    onChange={(e) => setToAgentId(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="">Any Available Agent</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Handoff Summary *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Concise summary of the state being handed off..."
                  className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Work Completed *
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={2}
                    value={workCompleted}
                    onChange={(e) => setWorkCompleted(e.target.value)}
                    placeholder="Detail what was implemented and verified..."
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Remaining Work & Recommended Next Steps
                  </label>
                  <textarea
                    rows={3}
                    value={nextSteps}
                    onChange={(e) => {
                      setNextSteps(e.target.value);
                      setRemainingWork(e.target.value);
                    }}
                    placeholder="What the next agent should do immediately..."
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Files Modified (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={filesModifiedInput}
                    onChange={(e) => setFilesModifiedInput(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tests Executed
                  </label>
                  <input
                    type="text"
                    value={testsExecuted}
                    onChange={(e) => setTestsExecuted(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Test Results
                  </label>
                  <input
                    type="text"
                    value={testResults}
                    onChange={(e) => setTestResults(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Implementation Decisions
                  </label>
                  <input
                    type="text"
                    value={decisions}
                    onChange={(e) => setDecisions(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Technical Assumptions
                  </label>
                  <input
                    type="text"
                    value={assumptions}
                    onChange={(e) => setAssumptions(e.target.value)}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Blockers / Known Issues
                  </label>
                  <input
                    type="text"
                    value={blockers}
                    onChange={(e) => {
                      setBlockers(e.target.value);
                      setKnownIssues(e.target.value);
                    }}
                    className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={transferOwnership}
                    onChange={(e) => setTransferOwnership(e.target.checked)}
                    className="rounded border-slate-700 bg-midnight-950"
                  />
                  Automatically transfer task ownership to the receiving agent
                </label>

                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  {createMutation.isPending ? 'Submitting...' : 'Submit Handoff'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* Main Split View: Handoff List + Structured Report */}
      {isLoading ? (
        <div className="h-60 rounded-xl bg-midnight-900 border border-slate-800 animate-pulse" />
      ) : handoffs.length === 0 ? (
        <div className="p-12 rounded-xl bg-midnight-900 border border-slate-800/80 text-center">
          <ArrowRightLeft className="w-8 h-8 text-slate-500 mx-auto mb-2" />
          <h3 className="text-sm font-semibold text-slate-200">No handoff reports recorded</h3>
          <p className="text-xs text-slate-400 mt-1">
            When an agent completes or transfers a task, its structured handoff report appears here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Handoff List */}
          <div className="lg:col-span-5 space-y-3">
            {handoffs.map((h) => {
              const isSelected = activeHandoff?.id === h.id;
              return (
                <div
                  key={h.id}
                  onClick={() => setSelectedHandoffId(h.id)}
                  className={`cursor-pointer p-4 rounded-xl border transition-colors ${
                    isSelected
                      ? 'bg-midnight-850 border-indigo-500/50'
                      : 'bg-midnight-900 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                        v{h.version}
                      </span>
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {h.taskTitle || 'Task Handoff'}
                      </span>
                      {h.isDemo && <DemoBadge />}
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                        h.status === 'acknowledged'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : h.status === 'pending'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {h.status}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 mt-2 line-clamp-2">{h.summary}</p>

                  <div className="mt-3 pt-2 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {h.fromAgentName} → {h.toAgentName || 'Open Handoff'}
                    </span>
                    <span className="font-mono text-[10px]">
                      {formatRelativeTime(h.createdAt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Detailed Handoff Report */}
          <div className="lg:col-span-7">
            {activeHandoff && (
              <div className="rounded-xl bg-midnight-900 border border-slate-800/80 p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded text-xs font-mono font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                        Version {activeHandoff.version}
                      </span>
                      <h3 className="text-base font-semibold text-slate-100">
                        {activeHandoff.taskTitle}
                      </h3>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      From <strong className="text-slate-200">{activeHandoff.fromAgentName}</strong>{' '}
                      to{' '}
                      <strong className="text-slate-200">
                        {activeHandoff.toAgentName || 'Next Claiming Agent'}
                      </strong>{' '}
                      • Project: {activeHandoff.projectName}
                    </div>
                  </div>

                  {activeHandoff.status === 'pending' ? (
                    <button
                      type="button"
                      onClick={() => acknowledgeMutation.mutate(activeHandoff.id)}
                      disabled={acknowledgeMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Acknowledge Handoff
                    </button>
                  ) : (
                    <div className="text-right text-xs text-emerald-300 font-mono">
                      <div>Status: {activeHandoff.status.toUpperCase()}</div>
                      {activeHandoff.acknowledgedAt && (
                        <div className="text-[10px] text-slate-400">
                          {formatRelativeTime(activeHandoff.acknowledgedAt)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Summary & Work Completed */}
                <div className="space-y-3">
                  <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300 mb-1">
                      Executive Summary
                    </div>
                    <p className="text-xs text-slate-100 leading-relaxed">
                      {activeHandoff.summary}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300 mb-1">
                      Work Completed
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {activeHandoff.workCompleted}
                    </p>
                  </div>
                </div>

                {/* Files Modified */}
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                    <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
                    Files Modified ({activeHandoff.filesModified.length})
                  </div>
                  {activeHandoff.filesModified.length === 0 ? (
                    <div className="text-xs text-slate-500">No modified files listed.</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {activeHandoff.filesModified.map((file) => (
                        <code
                          key={file}
                          className="px-2 py-1 rounded bg-midnight-950 border border-slate-800 text-xs font-mono text-amber-300"
                        >
                          {file}
                        </code>
                      ))}
                    </div>
                  )}
                </div>

                {/* Implementation Decisions & Technical Assumptions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1">
                      Implementation Decisions
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {activeHandoff.implementationDecisions || 'None specified.'}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1">
                      Technical Assumptions
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {activeHandoff.technicalAssumptions || 'None specified.'}
                    </p>
                  </div>
                </div>

                {/* Tests Executed & Test Results */}
                <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300 mb-1.5">
                    <FlaskConical className="w-3.5 h-3.5" />
                    Verification & Test Results
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Command Executed:</span>
                      <code className="font-mono text-slate-200">
                        {activeHandoff.testsExecuted || 'Not recorded'}
                      </code>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Outcome:</span>
                      <span className="text-emerald-300 font-medium">
                        {activeHandoff.testResults || 'Not recorded'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Remaining Work, Blockers, and Recommended Next Steps */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300 mb-1">
                      <Compass className="w-3.5 h-3.5" />
                      Recommended Next Steps
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {activeHandoff.recommendedNextSteps ||
                        activeHandoff.remainingWork ||
                        'Continue implementation.'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg bg-midnight-850 border border-slate-800">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300 mb-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Blockers & Known Issues
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {activeHandoff.blockers || activeHandoff.knownIssues || 'No active blockers.'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
