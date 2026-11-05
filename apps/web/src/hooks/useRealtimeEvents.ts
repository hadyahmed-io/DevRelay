import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '../stores/app-store';
import { resolveApiBaseUrl } from '../services/api';

const API_BASE = resolveApiBaseUrl();

export function useRealtimeEvents() {
  const queryClient = useQueryClient();
  const activeWorkspaceId = useAppStore((s) => s.activeWorkspaceId);
  const sessionToken = useAppStore((s) => s.sessionToken);
  const setSseConnected = useAppStore((s) => s.setSseConnected);
  const addToast = useAppStore((s) => s.addToast);
  const lastEventIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activeWorkspaceId || !sessionToken || typeof EventSource === 'undefined') {
      setSseConnected(false);
      return;
    }

    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;

      const params = new URLSearchParams({ token: sessionToken });
      if (lastEventIdRef.current) {
        params.set('lastEventId', lastEventIdRef.current);
      }

      const url = `${API_BASE}/api/workspaces/${activeWorkspaceId}/events?${params.toString()}`;
      es = new EventSource(url, { withCredentials: true });

      es.addEventListener('connected', () => {
        setSseConnected(true);
      });

      es.onmessage = (event) => {
        if (event.lastEventId) {
          lastEventIdRef.current = event.lastEventId;
        }
        try {
          const parsed = JSON.parse(event.data) as {
            type?: string;
            payload?: {
              executionId?: string;
              status?: string;
              exitCode?: number | null;
              activity?: { title?: string; description?: string };
            };
          };
          const evType = parsed.type || '';

          if (evType.startsWith('execution.')) {
            queryClient.invalidateQueries({ queryKey: ['executions', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['execution', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['runner', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['agents', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });

            if (evType === 'execution.completed') {
              const status = parsed.payload?.status;
              if (status === 'completed') {
                addToast({
                  type: 'success',
                  title: 'Agent Execution Completed',
                  message: `Process exited with code ${parsed.payload?.exitCode ?? 0}.`,
                });
              } else if (status === 'failed' || status === 'timed_out') {
                addToast({
                  type: 'error',
                  title: `Agent Execution ${status === 'timed_out' ? 'Timed Out' : 'Failed'}`,
                  message: `Exit code: ${parsed.payload?.exitCode ?? 'N/A'}`,
                });
              }
            }
            return;
          }

          if (evType.startsWith('provider.')) {
            queryClient.invalidateQueries({ queryKey: ['providers', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
            return;
          }

          if (evType.startsWith('mcp.')) {
            queryClient.invalidateQueries({ queryKey: ['mcp', activeWorkspaceId] });
            return;
          }

          queryClient.invalidateQueries({ queryKey: ['dashboard', activeWorkspaceId] });
          queryClient.invalidateQueries({ queryKey: ['activity', activeWorkspaceId] });

          if (evType.startsWith('agent.')) {
            queryClient.invalidateQueries({ queryKey: ['agents', activeWorkspaceId] });
          } else if (evType.startsWith('task.')) {
            queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['projects', activeWorkspaceId] });
          } else if (evType.startsWith('file.')) {
            queryClient.invalidateQueries({ queryKey: ['file-claims', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['projects', activeWorkspaceId] });
            if (evType === 'file.conflict' && parsed.payload?.activity?.title) {
              addToast({
                type: 'warning',
                title: 'File Claim Conflict Prevented',
                message: parsed.payload.activity.title,
              });
            }
          } else if (evType.startsWith('message.')) {
            queryClient.invalidateQueries({ queryKey: ['messages', activeWorkspaceId] });
          } else if (evType.startsWith('handoff.')) {
            queryClient.invalidateQueries({ queryKey: ['handoffs', activeWorkspaceId] });
            queryClient.invalidateQueries({ queryKey: ['tasks', activeWorkspaceId] });
            if (evType === 'handoff.created' && parsed.payload?.activity?.title) {
              addToast({
                type: 'info',
                title: 'New Task Handoff',
                message: parsed.payload.activity.title,
              });
            }
          } else if (evType.startsWith('project.')) {
            queryClient.invalidateQueries({ queryKey: ['projects', activeWorkspaceId] });
          } else if (evType.startsWith('notification.')) {
            queryClient.invalidateQueries({ queryKey: ['notifications', activeWorkspaceId] });
          }
        } catch {
          // ignore malformed SSE frame
        }
      };

      es.onerror = () => {
        setSseConnected(false);
        es?.close();
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 3500);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      setSseConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [activeWorkspaceId, sessionToken, queryClient, setSseConnected, addToast]);
}
