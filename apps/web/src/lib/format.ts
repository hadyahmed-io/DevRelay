import { useEffect, useState } from 'react';
import type { Run, RunStatus } from './types';

/** A run is named after its task, or after the first line of what the user asked for. */
export function runName(run: Pick<Run, 'taskTitle' | 'promptContext'>): string {
  const asked = run.promptContext.split('\n## Additional Execution Instructions\n')[1]?.trim().split('\n')[0];
  return run.taskTitle ?? (asked && !asked.startsWith('## ') ? asked.slice(0, 120) : 'Run without a task');
}

/** The current time, refreshed often enough for "2 minutes ago" to stay true. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });
export function ago(iso: string, now: number): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  const size = Math.abs(seconds);
  if (size < 45) return seconds > 0 ? 'in a moment' : 'just now';
  if (size < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (size < 86_400) return relative.format(Math.round(seconds / 3600), 'hour');
  if (size < 7 * 86_400) return relative.format(Math.round(seconds / 86_400), 'day');
  return day(iso);
}
export const fullTime = (iso: string): string =>
  new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
export const clock = (value: string | number): string =>
  new Date(value).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const day = (value: string | number): string =>
  new Date(value).toLocaleDateString('en', { day: 'numeric', month: 'short' });

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes} min ${seconds % 60} s` : `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export const RUN_LABEL: Record<RunStatus, string> = {
  queued: 'Waiting',
  starting: 'Starting',
  running: 'Running',
  completed: 'Finished',
  failed: 'Failed',
  cancelled: 'Stopped',
  timed_out: 'Ran out of time',
  interrupted: 'Interrupted',
};

/** Splits a text box with one entry per line. */
export const lines = (text: unknown): string[] =>
  String(text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
export const commas = (text: unknown): string[] =>
  String(text ?? '').split(',').map((part) => part.trim()).filter(Boolean);
