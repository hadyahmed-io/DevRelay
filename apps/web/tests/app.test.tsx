// @vitest-environment jsdom
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../api/src/app';
import { AppDatabase, setDb } from '../../api/src/db/database';
import { runMigrations } from '../../api/src/db/migrator';
import { App } from '../src/App';
import { queryClient } from '../src/lib/data';
import { useApp } from '../src/lib/store';

/** The real pages talking to the real API; only cookies and the event stream are stood in for. */
class SilentEvents {
  onmessage = null;
  addEventListener() {}
  close() {}
}

let db: AppDatabase;
let server: http.Server;
const realFetch = globalThis.fetch;

beforeEach(async () => {
  db = new AppDatabase(':memory:');
  runMigrations(db);
  setDb(db);
  server = await new Promise((resolve) => {
    const s = createApp().listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let cookie = '';
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const res = await realFetch(base + url, { ...init, headers: { ...(init.headers as object), ...(cookie ? { cookie } : {}) } });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return res;
  });
  vi.stubGlobal('EventSource', SilentEvents);
  window.scrollTo = () => undefined;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  localStorage.clear();
  queryClient.clear();
  useApp.setState({ user: null, workspaces: [], workspaceId: '', ready: false, reachable: true, toasts: [] });
  window.history.pushState({}, '', '/');
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  setDb(null);
  db.close();
});

async function createAccount(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Create an account' }));
  await user.type(screen.getByLabelText('Name'), 'Test Person');
  await user.type(screen.getByLabelText('Email'), 'person@example.test');
  await user.type(screen.getByLabelText('Password'), 'a-long-test-password');
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await screen.findByRole('heading', { name: 'Set up this workspace' });
}

describe('DevRelay pages with the real API', () => {
  it('refuses a wrong password without signing anyone in', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByLabelText('Email'), 'nobody@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/password/i);
    expect(useApp.getState().user).toBeNull();
  });

  it('says the server is not answering instead of inventing an offline account', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('failed')));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'DevRelay is not answering' })).toBeInTheDocument();
    expect(useApp.getState().user).toBeNull();
  });

  it('keeps no session token where page scripts could read it', async () => {
    render(<App />);
    await createAccount(userEvent.setup());
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/token|session/i);
  });

  it('goes from an empty workspace to a task that an agent has', async () => {
    const user = userEvent.setup();
    render(<App />);
    await createAccount(user);

    await user.click(screen.getByRole('link', { name: 'Add a project' }));
    let dialog = await screen.findByRole('dialog', { name: 'Add a project' });
    await user.type(within(dialog).getByLabelText('Name'), 'Shop');
    await user.click(within(dialog).getByRole('button', { name: 'Add project' }));
    await screen.findByRole('heading', { name: 'Shop' });

    const pages = screen.getByRole('navigation', { name: 'Pages' });
    await user.click(within(pages).getByRole('link', { name: 'Agents' }));
    await user.click((await screen.findAllByRole('button', { name: 'Add an agent' }))[0]);
    dialog = await screen.findByRole('dialog', { name: 'Add an agent' });
    await user.type(await within(dialog).findByLabelText('Name'), 'Reviewer');
    await user.click(within(dialog).getByRole('button', { name: 'Add agent' }));
    expect(await screen.findByLabelText('Agent key')).toHaveTextContent(/\S{20,}/);
    await user.click(screen.getByRole('button', { name: 'I have copied it' }));

    await user.click(within(pages).getByRole('link', { name: 'Tasks' }));
    await user.click((await screen.findAllByRole('button', { name: 'New task' }))[0]);
    dialog = await screen.findByRole('dialog', { name: 'New task' });
    await user.type(within(dialog).getByLabelText('Title'), 'Check the basket total');
    await user.click(within(dialog).getByRole('button', { name: 'Create task' }));
    await screen.findByRole('heading', { name: 'Check the basket total' });

    await user.click(screen.getByRole('button', { name: 'Give to an agent' }));
    dialog = await screen.findByRole('dialog', { name: 'Give to an agent' });
    await within(dialog).findByRole('option', { name: /Reviewer/ });
    await user.click(within(dialog).getByRole('button', { name: 'Give task' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('Claimed'));
    expect(screen.getAllByRole('link', { name: 'Reviewer' }).length).toBeGreaterThan(0);
  });
});
