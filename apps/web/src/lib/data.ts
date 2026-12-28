import { useCallback, useEffect, useRef, useState } from 'react';
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, errorText, inWorkspace, request } from './api';
import { useApp } from './store';
import type { Agent, Run, RunEvent } from './types';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: (count, err) => count < 2 && err instanceof ApiError && err.status === 0,
    },
  },
});

/** Loads something from the open workspace, for example `useData<{ tasks: Task[] }>('/tasks')`. */
export function useData<T>(path: string | null) {
  const workspaceId = useApp((state) => state.workspaceId);
  const resource = path?.split(/[/?]/)[1] ?? '';
  return useQuery<T>({
    queryKey: [workspaceId, resource, path],
    queryFn: () => request<T>('GET', inWorkspace(path!)),
    enabled: Boolean(path && workspaceId),
  });
}

export function useAgents(): Agent[] {
  return useData<{ agents: Agent[] }>('/agents').data?.agents ?? NO_AGENTS;
}
const NO_AGENTS: Agent[] = [];

/** Reloads everything shown from the open workspace. */
export function refresh(resource?: string): Promise<void> {
  const workspaceId = useApp.getState().workspaceId;
  return queryClient.invalidateQueries({ queryKey: resource ? [workspaceId, resource] : [workspaceId] });
}

/** Runs a change, shows its error, and reloads the page's data afterwards. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async <T,>(work: () => Promise<T>, done?: string): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    try {
      const result = await work();
      if (done) useApp.getState().toast(done);
      await refresh();
      return result;
    } catch (err) {
      useApp.getState().toast(errorText(err), true);
      return undefined;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy };
}

type RunDetail = { execution: Run; events: RunEvent[] };

/** Keeps the page current while it is open. */
export function useLiveUpdates(): void {
  const workspaceId = useApp((state) => state.workspaceId);
  const client = useQueryClient();

  useEffect(() => {
    if (!workspaceId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    // Several changes often arrive together, so they share one reload.
    const reload = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === workspaceId && queryKey[1] !== 'providers' });
      }, 300);
    };

    const source = new EventSource(`/api/workspaces/${workspaceId}/events`);
    source.addEventListener('connected', (event) => {
      useApp.getState().setReachable(true);
      if (JSON.parse(event.data).resync) reload();
    });
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as { type: string; payload: Record<string, any> };
      if (event.type === 'execution.event') {
        const { executionId, event: line } = event.payload as { executionId: string; event: RunEvent };
        client.setQueryData<RunDetail>([workspaceId, 'executions', `/executions/${executionId}`], (old) =>
          !old || old.events.some((known) => known.seq === line.seq) ? old : { ...old, events: [...old.events, line] }
        );
      } else if (event.type === 'agent.heartbeat') {
        heartbeat ??= setTimeout(() => {
          heartbeat = undefined;
          void client.invalidateQueries({ queryKey: [workspaceId, 'agents'] });
        }, 15_000);
      } else {
        reload();
      }
    };
    return () => {
      source.close();
      clearTimeout(timer);
      clearTimeout(heartbeat);
    };
  }, [workspaceId, client]);
}

/** Checks every few seconds whether a server that stopped answering is back. */
export function useReconnect(): void {
  const reachable = useApp((state) => state.reachable);
  useEffect(() => {
    if (reachable) return;
    const timer = setInterval(() => {
      request('GET', '/health').then(() => queryClient.invalidateQueries(), () => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [reachable]);
}
