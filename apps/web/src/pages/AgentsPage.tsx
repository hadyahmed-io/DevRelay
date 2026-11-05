import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  Plus,
  KeyRound,
  Copy,
  Check,
  Trash2,
  ShieldOff,
  Radio,
  Cpu,
  FileLock2,
  Play,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import {
  AgentStatusBadge,
  DemoBadge,
  formatRelativeTime,
  ProviderBadge,
  TaskStatusBadge,
} from '../components/ui/Badges';

export const AgentsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const openQuickRunModal = useAppStore((s) => s.openQuickRunModal);
  const addToast = useAppStore((s) => s.addToast);

  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    name: string;
    rawKey: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Create Agent Form
  const [displayName, setDisplayName] = useState('');
  const [agentType, setAgentType] = useState('google-antigravity-cli');
  const [providerId, setProviderId] = useState('google-antigravity-cli');
  const [roleDescription, setRoleDescription] = useState(
    'Full-stack implementation & test verification specialist'
  );
  const [projectId, setProjectId] = useState('');
  const [capabilitiesInput, setCapabilitiesInput] = useState(
    'typescript, backend-api, unit-testing'
  );

  // Create Standalone API Key Form
  const [keyName, setKeyName] = useState('');
  const [keyAgentId, setKeyAgentId] = useState('');

  const { data: agentsData, isLoading } = useQuery({
    queryKey: ['agents', activeWorkspaceId],
    queryFn: () => api.listAgents(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
    refetchInterval: 10000,
  });

  const { data: projectsData } = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () => api.listProjects(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: apiKeysData } = useQuery({
    queryKey: ['api-keys', activeWorkspaceId],
    queryFn: () => api.listApiKeys(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const agents = agentsData?.agents ?? [];
  const projects = projectsData?.projects ?? [];
  const apiKeys = apiKeysData?.apiKeys ?? [];
  const activeAgentId = selectedAgentId || agents[0]?.id || null;

  const { data: agentDetails } = useQuery({
    queryKey: ['agent-details', activeWorkspaceId, activeAgentId],
    queryFn: () => api.getAgentDetails(activeWorkspaceId!, activeAgentId!),
    enabled: Boolean(activeWorkspaceId && activeAgentId),
  });

  const createAgentMutation = useMutation({
    mutationFn: () =>
      api.createAgent(activeWorkspaceId!, {
        displayName: displayName.trim(),
        agentType,
        providerId: providerId || null,
        roleDescription: roleDescription.trim(),
        projectId: projectId || null,
        capabilities: capabilitiesInput
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['agents', activeWorkspaceId] });
      queryClient.invalidateQueries({ queryKey: ['api-keys', activeWorkspaceId] });
      setNewlyCreatedKey({
        name: `${res.agent.displayName} API Key`,
        rawKey: res.rawApiKey,
      });
      setSelectedAgentId(res.agent.id);
      setShowCreateForm(false);
      setDisplayName('');
      addToast({
        type: 'success',
        title: 'Agent Provisioned',
        message: `Save the API key for "${res.agent.displayName}" — it will only be shown once.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to provision agent', message: err.message });
    },
  });

  const createKeyMutation = useMutation({
    mutationFn: () =>
      api.createApiKey(activeWorkspaceId!, {
        name: keyName.trim(),
        agentId: keyAgentId || null,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['api-keys', activeWorkspaceId] });
      setNewlyCreatedKey({
        name: res.apiKey.name,
        rawKey: res.rawApiKey,
      });
      setShowKeyForm(false);
      setKeyName('');
      addToast({
        type: 'success',
        title: 'API Key Generated',
        message: 'Copy the secret key now; only its SHA-256 hash is stored.',
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to create API key', message: err.message });
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (keyId: string) => api.revokeApiKey(activeWorkspaceId!, keyId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys', activeWorkspaceId] });
      addToast({ type: 'info', title: 'API Key Revoked' });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to revoke key', message: err.message });
    },
  });

  const deleteAgentMutation = useMutation({
    mutationFn: (agentId: string) => api.deleteAgent(activeWorkspaceId!, agentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents', activeWorkspaceId] });
      setSelectedAgentId(null);
      addToast({ type: 'info', title: 'Agent Removed' });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to remove agent', message: err.message });
    },
  });

  const handleCopyKey = (raw: string) => {
    navigator.clipboard?.writeText(raw);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Agent Registry & Credentials</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Monitor external agent presence, heartbeats, capabilities, and SHA-256 hashed API keys.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowKeyForm((v) => !v);
              setShowCreateForm(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-midnight-850 hover:bg-midnight-800 border border-slate-700 text-xs font-medium text-slate-200"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-400" />
            Generate API Key
          </button>

          <button
            type="button"
            onClick={() => {
              setShowCreateForm((v) => !v);
              setShowKeyForm(false);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            Provision Agent
          </button>
        </div>
      </div>

      {/* One-Time API Key Reveal Banner */}
      {newlyCreatedKey && (
        <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-emerald-300 flex items-center gap-2">
              <KeyRound className="w-4 h-4" />
              New Agent API Credential Created: {newlyCreatedKey.name}
            </div>
            <button
              type="button"
              onClick={() => setNewlyCreatedKey(null)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-slate-300">
            Copy this API key now. For security, DevRelay stores only a SHA-256 digest and will
            never display the full key again.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 bg-midnight-950 border border-emerald-500/30 rounded-md px-3 py-2 text-xs font-mono text-emerald-300 select-all">
              {newlyCreatedKey.rawKey}
            </code>
            <button
              type="button"
              onClick={() => handleCopyKey(newlyCreatedKey.rawKey)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey ? 'Copied' : 'Copy Key'}
            </button>
          </div>
          <div className="pt-2">
            <div className="text-[11px] font-mono text-slate-400 mb-1">
              Quickstart with @devrelay/agent-client:
            </div>
            <pre className="p-3 rounded bg-midnight-950 border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto">
{`const agent = new DevRelayAgentClient({
  baseUrl: "http://127.0.0.1:3001",
  apiKey: process.env.DEVRELAY_API_KEY!
});
await agent.heartbeat({ status: "Online" });`}
            </pre>
          </div>
        </div>
      )}

      {/* Provision Agent Form */}
      {showCreateForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createAgentMutation.mutate();
          }}
          className="p-5 rounded-xl bg-midnight-900 border border-indigo-500/30 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              Provision External Coding Agent
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Agent Display Name *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Agent Alpha (Backend Specialist)"
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Linked CLI Provider
              </label>
              <select
                value={providerId}
                onChange={(e) => {
                  setProviderId(e.target.value);
                  if (e.target.value) setAgentType(e.target.value);
                }}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="google-antigravity-cli">
                  Google Antigravity CLI (agy.exe)
                </option>
                <option value="openai-codex-cli">
                  OpenAI Codex CLI (codex.exe)
                </option>
                <option value="">External HTTP/MCP Agent</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Agent Role & Specialization
              </label>
              <input
                type="text"
                value={roleDescription}
                onChange={(e) => setRoleDescription(e.target.value)}
                placeholder="e.g. Frontend architecture, UI components, and integration tests"
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Default Project Scope (optional)
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="">All Workspace Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Capabilities (comma-separated)
              </label>
              <input
                type="text"
                value={capabilitiesInput}
                onChange={(e) => setCapabilitiesInput(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createAgentMutation.isPending}
              className="px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
            >
              {createAgentMutation.isPending
                ? 'Provisioning...'
                : 'Provision Agent & Generate Key'}
            </button>
          </div>
        </form>
      )}

      {/* Standalone API Key Form */}
      {showKeyForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createKeyMutation.mutate();
          }}
          className="p-5 rounded-xl bg-midnight-900 border border-amber-500/30 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
              Generate Workspace Agent API Key
            </h3>
            <button
              type="button"
              onClick={() => setShowKeyForm(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Key Label *</label>
              <input
                type="text"
                required
                minLength={2}
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="e.g. CI Runner Key or Agent Self-Registration Key"
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Bind to Existing Agent (or leave unbound for POST /api/agent/register)
              </label>
              <select
                value={keyAgentId}
                onChange={(e) => setKeyAgentId(e.target.value)}
                className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="">Unbound (Self-Register via API)</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createKeyMutation.isPending}
              className="px-4 py-1.5 rounded-md bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white"
            >
              Generate Secret Key
            </button>
          </div>
        </form>
      )}

      {/* Agent Registry Grid */}
      {isLoading ? (
        <div className="h-48 rounded-xl bg-midnight-900 border border-slate-800 animate-pulse" />
      ) : agents.length === 0 ? (
        <div className="p-10 rounded-xl bg-midnight-900 border border-slate-800/80 text-center">
          <Bot className="w-8 h-8 text-slate-500 mx-auto mb-2" />
          <h3 className="text-sm font-semibold text-slate-200">No agents registered yet</h3>
          <p className="text-xs text-slate-400 mt-1">
            Provision an agent above or run the 2-Agent Scenario to see live agent registration and
            heartbeats.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-3">
            {agents.map((agent) => {
              const isSelected = agent.id === activeAgentId;
              return (
                <div
                  key={agent.id}
                  onClick={() => setSelectedAgentId(agent.id)}
                  className={`cursor-pointer p-4 rounded-xl border transition-colors ${
                    isSelected
                      ? 'bg-midnight-850 border-indigo-500/50'
                      : 'bg-midnight-900 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <Cpu className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {agent.displayName}
                      </span>
                      <ProviderBadge providerId={agent.providerId || agent.agentType} />
                      {agent.isDemo && <DemoBadge />}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openQuickRunModal({
                            agentId: agent.id,
                            projectId: agent.projectId,
                            taskId: agent.currentTaskId,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/35 text-[11px] font-semibold"
                        title="Launch execution with this agent"
                      >
                        <Play className="w-2.5 h-2.5 fill-current" /> Run
                      </button>
                      <AgentStatusBadge status={agent.status} />
                    </div>
                  </div>

                  {agent.roleDescription && (
                    <p className="mt-1.5 text-xs text-slate-300 line-clamp-2">
                      {agent.roleDescription}
                    </p>
                  )}

                  <div className="mt-2 text-xs text-slate-400">
                    {agent.currentTaskTitle ? (
                      <span>
                        Current task: <strong className="text-slate-200">{agent.currentTaskTitle}</strong>
                      </span>
                    ) : (
                      <span>No active task assigned</span>
                    )}
                  </div>

                  {agent.capabilities.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {agent.capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 pt-2.5 border-t border-slate-800/70 flex items-center justify-between text-[11px] font-mono text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Radio className="w-3 h-3" />
                      Last heartbeat: {formatRelativeTime(agent.lastHeartbeatAt)}
                    </span>
                    <span>{agent.activeClaimsCount} active lock(s)</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Agent Details Panel */}
          <div className="lg:col-span-6">
            {agentDetails && (
              <div className="rounded-xl bg-midnight-900 border border-slate-800/80 p-5 space-y-5">
                <div className="flex items-start justify-between border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-100">
                        {agentDetails.agent.displayName}
                      </h3>
                      <AgentStatusBadge status={agentDetails.agent.status} />
                    </div>
                    <div className="text-xs font-mono text-slate-400 mt-1">
                      ID: {agentDetails.agent.id} • Registered:{' '}
                      {formatRelativeTime(agentDetails.agent.registeredAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Remove agent "${agentDetails.agent.displayName}" from this workspace?`
                        )
                      ) {
                        deleteAgentMutation.mutate(agentDetails.agent.id);
                      }
                    }}
                    className="p-1.5 rounded hover:bg-rose-500/20 text-rose-400"
                    title="Remove agent"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Assigned Tasks */}
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                    Assigned Tasks ({agentDetails.tasks.length})
                  </div>
                  {agentDetails.tasks.length === 0 ? (
                    <div className="text-xs text-slate-500">No tasks assigned to this agent.</div>
                  ) : (
                    <div className="space-y-2">
                      {agentDetails.tasks.map((t) => (
                        <div
                          key={t.id}
                          className="p-2.5 rounded bg-midnight-850 border border-slate-800 flex items-center justify-between text-xs"
                        >
                          <span className="text-slate-200 truncate">{t.title}</span>
                          <TaskStatusBadge status={t.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Active File Claims */}
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                    <FileLock2 className="w-3.5 h-3.5 text-amber-400" />
                    Active File Claims ({agentDetails.activeClaims.length})
                  </div>
                  {agentDetails.activeClaims.length === 0 ? (
                    <div className="text-xs text-slate-500">
                      This agent holds no active file locks.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {agentDetails.activeClaims.map((fc) => (
                        <div
                          key={fc.id}
                          className="p-2.5 rounded bg-midnight-850 border border-slate-800 flex items-center justify-between text-xs"
                        >
                          <code className="font-mono text-amber-300">{fc.filePath}</code>
                          <span className="text-slate-400">{fc.projectName}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Agent Activity */}
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                    Recent Agent Activity
                  </div>
                  {agentDetails.recentActivity.length === 0 ? (
                    <div className="text-xs text-slate-500">No events recorded for this agent.</div>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {agentDetails.recentActivity.slice(0, 10).map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between text-xs py-1 border-b border-slate-800/60"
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
            )}
          </div>
        </div>
      )}

      {/* API Keys Table */}
      <section className="rounded-xl bg-midnight-900 border border-slate-800/80 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
            <KeyRound className="w-4 h-4 text-amber-400" />
            Workspace Agent API Keys ({apiKeys.length})
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            SHA-256 hashed at rest
          </span>
        </div>

        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-midnight-950/50">
              <th className="py-2.5 px-4">Key Name</th>
              <th className="py-2.5 px-4">Prefix</th>
              <th className="py-2.5 px-4">Bound Agent</th>
              <th className="py-2.5 px-4">Last Used</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {apiKeys.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-400">
                  No API keys provisioned yet.
                </td>
              </tr>
            ) : (
              apiKeys.map((k) => (
                <tr key={k.id} className="hover:bg-midnight-850/60">
                  <td className="py-2.5 px-4 font-medium text-slate-200">{k.name}</td>
                  <td className="py-2.5 px-4 font-mono text-amber-300">{k.keyPrefix}...</td>
                  <td className="py-2.5 px-4 text-slate-300">
                    {k.agentDisplayName || 'Unbound (Registration Key)'}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400">
                    {formatRelativeTime(k.lastUsedAt)}
                  </td>
                  <td className="py-2.5 px-4">
                    {k.revokedAt ? (
                      <span className="px-2 py-0.5 rounded text-[11px] bg-rose-500/15 text-rose-300 border border-rose-500/30">
                        Revoked
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        Active
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {!k.revokedAt && (
                      <button
                        type="button"
                        onClick={() => revokeKeyMutation.mutate(k.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-[11px]"
                      >
                        <ShieldOff className="w-3 h-3" /> Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
};
