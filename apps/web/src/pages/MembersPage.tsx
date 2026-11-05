import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, UserPlus, Trash2, Shield } from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { api } from '../services/api';
import { WorkspaceRole } from '../types';
import { formatRelativeTime, RoleBadge } from '../components/ui/Badges';

export const MembersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const currentUser = useAppStore((s) => s.user);
  const addToast = useAppStore((s) => s.addToast);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('Member');

  const { data: membersData, isLoading } = useQuery({
    queryKey: ['members', activeWorkspaceId],
    queryFn: () => api.listMembers(activeWorkspaceId!),
    enabled: Boolean(activeWorkspaceId),
  });

  const members = membersData?.members ?? [];

  const addMemberMutation = useMutation({
    mutationFn: () => api.addMember(activeWorkspaceId!, { email: email.trim(), role }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members', activeWorkspaceId] });
      setEmail('');
      addToast({
        type: 'success',
        title: 'Member Added',
        message: `Granted ${role} access to ${email}.`,
      });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Could not add member', message: err.message });
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: (payload: { userId: string; role: WorkspaceRole }) =>
      api.updateMemberRole(activeWorkspaceId!, payload.userId, payload.role),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members', activeWorkspaceId] });
      addToast({ type: 'info', title: 'Member Role Updated' });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to update role', message: err.message });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => api.removeMember(activeWorkspaceId!, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members', activeWorkspaceId] });
      addToast({ type: 'info', title: 'Member Removed' });
    },
    onError: (err: Error) => {
      addToast({ type: 'error', title: 'Failed to remove member', message: err.message });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">
          Workspace Members & Permissions
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Manage developer access and role-based authorization (Owner, Admin, Member, Viewer).
        </p>
      </div>

      {/* Role Reference Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            role: 'Owner' as WorkspaceRole,
            desc: 'Full workspace control, manage members, settings, and delete workspace.',
          },
          {
            role: 'Admin' as WorkspaceRole,
            desc: 'Manage projects, tasks, agent credentials, and workspace members.',
          },
          {
            role: 'Member' as WorkspaceRole,
            desc: 'Create and update projects, tasks, file claims, handoffs, and messages.',
          },
          {
            role: 'Viewer' as WorkspaceRole,
            desc: 'Read-only access to projects, tasks, agents, activity, and handoffs.',
          },
        ].map((item) => (
          <div
            key={item.role}
            className="p-3.5 rounded-lg bg-midnight-900 border border-slate-800/80 space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <RoleBadge role={item.role} />
              <Shield className="w-3.5 h-3.5 text-slate-500" />
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </div>

      {/* Add Member Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) {
            addMemberMutation.mutate();
          }
        }}
        className="p-5 rounded-xl bg-midnight-900 border border-slate-800/80 flex flex-col sm:flex-row items-end gap-4"
      >
        <div className="flex-1 w-full">
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Add Registered Developer by Email
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="colleague@engineering.dev"
            className="w-full bg-midnight-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
          />
        </div>

        <div className="w-full sm:w-44">
          <label className="block text-xs font-medium text-slate-300 mb-1">Role</label>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as WorkspaceRole)}
            className="w-full bg-midnight-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="Member">Member</option>
            <option value="Admin">Admin</option>
            <option value="Viewer">Viewer</option>
            <option value="Owner">Owner</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={addMemberMutation.isPending}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shrink-0"
        >
          <UserPlus className="w-3.5 h-3.5" />
          Add Member
        </button>
      </form>

      {/* Members Table */}
      <div className="rounded-xl bg-midnight-900 border border-slate-800/80 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-200">
          <Users className="w-4 h-4 text-indigo-400" />
          Workspace Members ({members.length})
        </div>

        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-midnight-950/50">
              <th className="py-2.5 px-4">Member</th>
              <th className="py-2.5 px-4">Email</th>
              <th className="py-2.5 px-4">Role</th>
              <th className="py-2.5 px-4">Joined</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-400">
                  Loading workspace members...
                </td>
              </tr>
            ) : (
              members.map((m) => (
                <tr key={m.id} className="hover:bg-midnight-850/60">
                  <td className="py-3 px-4 font-medium text-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold text-white shrink-0"
                        style={{ backgroundColor: m.userAvatarColor || '#6366f1' }}
                      >
                        {m.userName.charAt(0).toUpperCase()}
                      </div>
                      <span>{m.userName}</span>
                      {m.userId === currentUser?.id && (
                        <span className="text-[10px] font-mono text-indigo-400">(You)</span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-300 font-mono text-[11px]">
                    {m.userEmail}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      aria-label={`Role for ${m.userName}`}
                      value={m.role}
                      onChange={(e) =>
                        updateRoleMutation.mutate({
                          userId: m.userId,
                          role: e.target.value as WorkspaceRole,
                        })
                      }
                      className="bg-midnight-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="Owner">Owner</option>
                      <option value="Admin">Admin</option>
                      <option value="Member">Member</option>
                      <option value="Viewer">Viewer</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                    {formatRelativeTime(m.joinedAt)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Remove ${m.userName} from workspace?`)) {
                            removeMemberMutation.mutate(m.userId);
                          }
                        }}
                        className="p-1.5 rounded hover:bg-rose-500/20 text-rose-400"
                        title="Remove member"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
