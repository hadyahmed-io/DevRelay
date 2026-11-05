import { create } from 'zustand';
import { User, Workspace } from '../types';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}

export interface QuickRunOptions {
  projectId?: string | null;
  taskId?: string | null;
  agentId?: string | null;
  providerId?: 'google-antigravity-cli' | 'openai-codex-cli' | null;
}

interface AppState {
  user: User | null;
  sessionToken: string | null;
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  authChecked: boolean;
  sseConnected: boolean;
  backendStatus: 'connecting' | 'connected' | 'unreachable';
  backendError: string | null;
  theme: 'dark' | 'light';
  toasts: ToastItem[];
  quickRunModalOpen: boolean;
  quickRunDefaults: QuickRunOptions;
  setAuth: (user: User | null, sessionToken: string | null, workspaces?: Workspace[]) => void;
  setWorkspaces: (workspaces: Workspace[], selectId?: string) => void;
  setActiveWorkspaceId: (id: string) => void;
  setAuthChecked: (checked: boolean) => void;
  setSseConnected: (connected: boolean) => void;
  setBackendStatus: (status: 'connecting' | 'connected' | 'unreachable', error?: string | null) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  toggleTheme: () => void;
  openQuickRunModal: (defaults?: QuickRunOptions) => void;
  closeQuickRunModal: () => void;
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  removeToast: (id: string) => void;
  clearAuth: () => void;
}

const STORAGE_TOKEN_KEY = 'devrelay_session_token';
const STORAGE_WS_KEY = 'devrelay_active_workspace_id';
const STORAGE_THEME_KEY = 'devrelay_theme';

function getStoredToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_TOKEN_KEY);
  } catch {
    return null;
  }
}

function getStoredWorkspaceId(): string | null {
  try {
    return localStorage.getItem(STORAGE_WS_KEY);
  } catch {
    return null;
  }
}

function getStoredTheme(): 'dark' | 'light' {
  try {
    const val = localStorage.getItem(STORAGE_THEME_KEY);
    if (val === 'light' || val === 'dark') {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = val;
      }
      return val;
    }
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = 'dark';
  }
  return 'dark';
}

export const useAppStore = create<AppState>((set, get) => ({
  user: null,
  sessionToken: getStoredToken(),
  workspaces: [],
  activeWorkspaceId: getStoredWorkspaceId(),
  authChecked: false,
  sseConnected: false,
  backendStatus: 'connecting',
  backendError: null,
  theme: getStoredTheme(),
  toasts: [],
  quickRunModalOpen: false,
  quickRunDefaults: {},

  setAuth: (user, sessionToken, workspaces) => {
    try {
      if (sessionToken) {
        localStorage.setItem(STORAGE_TOKEN_KEY, sessionToken);
      } else {
        localStorage.removeItem(STORAGE_TOKEN_KEY);
      }
    } catch {
      // ignore storage errors
    }

    const wsList = workspaces ?? get().workspaces;
    const storedWsId = get().activeWorkspaceId;
    const validActiveId =
      wsList.find((w) => w.id === storedWsId)?.id ?? wsList[0]?.id ?? null;

    if (validActiveId) {
      try {
        localStorage.setItem(STORAGE_WS_KEY, validActiveId);
      } catch {
        // ignore
      }
    }

    set({
      user,
      sessionToken,
      workspaces: wsList,
      activeWorkspaceId: validActiveId,
      authChecked: true,
    });
  },

  setWorkspaces: (workspaces, selectId) => {
    const currentId = selectId ?? get().activeWorkspaceId;
    const validId = workspaces.find((w) => w.id === currentId)?.id ?? workspaces[0]?.id ?? null;
    if (validId) {
      try {
        localStorage.setItem(STORAGE_WS_KEY, validId);
      } catch {
        // ignore
      }
    }
    set({ workspaces, activeWorkspaceId: validId });
  },

  setActiveWorkspaceId: (id) => {
    try {
      localStorage.setItem(STORAGE_WS_KEY, id);
    } catch {
      // ignore
    }
    set({ activeWorkspaceId: id });
  },

  setAuthChecked: (checked) => set({ authChecked: checked }),

  setSseConnected: (connected) => set({ sseConnected: connected }),

  setBackendStatus: (backendStatus, backendError = null) =>
    set({ backendStatus, backendError }),

  setTheme: (theme) => {
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore
    }
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
    }
    set({ theme });
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  openQuickRunModal: (defaults = {}) => {
    set({ quickRunModalOpen: true, quickRunDefaults: defaults });
  },

  closeQuickRunModal: () => {
    set({ quickRunModalOpen: false, quickRunDefaults: {} });
  },

  addToast: (toast) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-4), { ...toast, id }],
    }));
    setTimeout(() => {
      get().removeToast(id);
    }, 4500);
  },

  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  clearAuth: () => {
    try {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      localStorage.removeItem(STORAGE_WS_KEY);
    } catch {
      // ignore
    }
    set({
      user: null,
      sessionToken: null,
      workspaces: [],
      activeWorkspaceId: null,
      sseConnected: false,
      authChecked: true,
    });
  },
}));
