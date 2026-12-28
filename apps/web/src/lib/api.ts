import { useApp } from './store';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}

declare global {
  interface Window {
    /** Set by the desktop window: proves to the server that this page is running inside it. */
    readonly __DEVRELAY_DESKTOP__?: string;
  }
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(window.__DEVRELAY_DESKTOP__ ? { 'X-DevRelay-Desktop': window.__DEVRELAY_DESKTOP__ } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    useApp.getState().setReachable(false);
    throw new ApiError(0, 'UNREACHABLE', 'DevRelay is not answering. Check that it is still running, then try again.');
  }
  // The development proxy answers 502 or 504 itself when the server is down.
  const reachable = res.status !== 502 && res.status !== 504;
  useApp.getState().setReachable(reachable);

  const data = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) useApp.getState().signedOut();
    throw new ApiError(
      reachable ? res.status : 0,
      data?.error?.code ?? 'ERROR',
      data?.error?.message ?? 'DevRelay could not finish that. Try again.',
      data?.error?.details
    );
  }
  return data as T;
}

/** A path inside the open workspace. */
export function inWorkspace(path: string): string {
  return `/workspaces/${useApp.getState().workspaceId}${path}`;
}
export const send = <T = unknown>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> =>
  request<T>(method, inWorkspace(path), body);

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Something went wrong. Try again.');
