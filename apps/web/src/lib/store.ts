import { create } from 'zustand';
import type { User, Workspace, WorkspaceRole } from './types';

export interface Toast {
  id: number;
  text: string;
  isError: boolean;
}

interface AppState {
  user: User | null;
  workspaces: Workspace[];
  workspaceId: string;
  /** False until the first answer about who is signed in. */
  ready: boolean;
  reachable: boolean;
  toasts: Toast[];
  signedIn(user: User, workspaces: Workspace[]): void;
  signedOut(): void;
  setUser(user: User): void;
  setWorkspaces(workspaces: Workspace[]): void;
  openWorkspace(id: string): void;
  setReady(): void;
  setReachable(reachable: boolean): void;
  toast(text: string, isError?: boolean): void;
  dismiss(id: number): void;
}

const LAST_WORKSPACE = 'devrelay.workspace';
let nextToast = 1;

function pick(workspaces: Workspace[], wanted: string | null): string {
  return (workspaces.find((ws) => ws.id === wanted) ?? workspaces.find((ws) => ws.status === 'active') ?? workspaces[0])?.id ?? '';
}

export const useApp = create<AppState>((set, get) => ({
  user: null,
  workspaces: [],
  workspaceId: '',
  ready: false,
  reachable: true,
  toasts: [],
  signedIn: (user, workspaces) =>
    set({ user, workspaces, workspaceId: pick(workspaces, localStorage.getItem(LAST_WORKSPACE)), ready: true }),
  signedOut: () => set({ user: null, workspaces: [], workspaceId: '', ready: true }),
  setUser: (user) => set({ user }),
  setWorkspaces: (workspaces) => set({ workspaces, workspaceId: pick(workspaces, get().workspaceId) }),
  openWorkspace: (id) => {
    localStorage.setItem(LAST_WORKSPACE, id);
    set({ workspaceId: id });
  },
  setReady: () => set({ ready: true }),
  setReachable: (reachable) => {
    if (get().reachable !== reachable) set({ reachable });
  },
  toast: (text, isError = false) => {
    const id = nextToast++;
    set({ toasts: [...get().toasts.slice(-3), { id, text, isError }] });
    // Errors stay until they are closed.
    if (!isError) setTimeout(() => get().dismiss(id), 5000);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((toast) => toast.id !== id) }),
}));

export function useWorkspace(): Workspace | undefined {
  return useApp((state) => state.workspaces.find((ws) => ws.id === state.workspaceId));
}

const RANK: Record<WorkspaceRole, number> = { Viewer: 0, Member: 1, Admin: 2, Owner: 3 };
/** Whether the signed-in person may do something here. Nobody changes an archived workspace. */
export function useCan(role: WorkspaceRole): boolean {
  const workspace = useWorkspace();
  return Boolean(workspace && workspace.status === 'active' && RANK[workspace.role ?? 'Viewer'] >= RANK[role]);
}
