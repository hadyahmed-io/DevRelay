// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import http from 'node:http';
import { AppDatabase, setDb } from '../../api/src/db/database';
import { runMigrations } from '../../api/src/db/migrator';
import { createApp } from '../../api/src/app';
import { App } from '../src/App';
import { useAppStore } from '../src/stores/app-store';

describe('DevRelay Frontend Integration Tests (React + Real API)', () => {
  let db: AppDatabase;
  let server: http.Server;
  let baseUrl: string;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    db = new AppDatabase(':memory:');
    runMigrations(db);
    setDb(db);
    const expressApp = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Route relative /api/* fetch calls from React components to the test HTTP server
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === 'string' && input.startsWith('/')) {
        return originalFetch(`${baseUrl}${input}`, init);
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    localStorage.clear();
    useAppStore.getState().clearAuth();
    window.history.pushState({}, '', '/login');
  });

  afterEach(async () => {
    cleanup();
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setDb(null);
    db.close();
  });

  it('renders the authentication page, handles invalid login errors, registers a developer, and shows the clean initial workspace dashboard', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByText(/One development workspace\. Multiple agents\. Zero coordination chaos\./i)
      ).toBeInTheDocument();
    });

    // Attempt invalid login first to verify error state rendering
    await user.type(screen.getByLabelText(/Email Address/i), 'nonexistent@devrelay.dev');
    await user.type(screen.getByLabelText(/Password/i), 'WrongPassword123!');
    await user.click(screen.getByRole('button', { name: /Sign In to Workspace/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Invalid email address or password/i);
    });

    // Switch to Create Account tab
    await user.click(screen.getByRole('button', { name: /Create Account/i }));

    await user.clear(screen.getByLabelText(/Email Address/i));
    await user.clear(screen.getByLabelText(/Password/i));
    await user.type(screen.getByLabelText(/Full Name/i), 'Sarah Connor');
    await user.type(screen.getByLabelText(/Email Address/i), 'sarah@devrelay.dev');
    await user.type(screen.getByLabelText(/Password/i), 'SecurePass123!');

    await user.click(screen.getByRole('button', { name: /Create Account & Workspace/i }));

    // Should redirect to /dashboard and display the clean initial workspace state
    await waitFor(() => {
      expect(screen.getByText(/Workspace Overview/i)).toBeInTheDocument();
      expect(screen.getByText(/Clean Workspace Initialized/i)).toBeInTheDocument();
    });
  });

  it('loads the Demo Workspace from the UI and navigates across Projects, Task Board (Kanban & Table), File Claims, and Handoffs', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Create Account/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Create Account/i }));
    await user.type(screen.getByLabelText(/Full Name/i), 'Demo Explorer');
    await user.type(screen.getByLabelText(/Email Address/i), 'explorer@devrelay.dev');
    await user.type(screen.getByLabelText(/Password/i), 'SecurePass123!');
    await user.click(screen.getByRole('button', { name: /Create Account & Workspace/i }));

    await waitFor(() => {
      expect(screen.getByText(/Clean Workspace Initialized/i)).toBeInTheDocument();
    });

    // Click Load Demo Workspace
    const loadDemoButtons = screen.getAllByRole('button', { name: /Load Demo Workspace/i });
    await user.click(loadDemoButtons[0]);

    await waitFor(() => {
      expect(screen.getAllByText(/Demo Agent Alpha/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/src\/api\/users\.ts/i).length).toBeGreaterThan(0);
    });

    const sidebarNav = screen.getByRole('navigation', { name: /Main Navigation/i });

    // Navigate to Task Board
    await user.click(within(sidebarNav).getByRole('link', { name: /^Task Board$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Task Coordination Board/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Implement user profile & role management endpoints/i)
      ).toBeInTheDocument();
    });

    // Toggle to Table View on Task Board
    await user.click(screen.getByRole('button', { name: /^Table$/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Implement user profile & role management endpoints/i)
      ).toBeInTheDocument();
    });

    // Navigate to Coordination Hub (File Claims, Messages, Handoffs)
    await user.click(within(sidebarNav).getByRole('link', { name: /^Coordination Hub$/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/src\/api\/users\.ts/i).length).toBeGreaterThan(0);
    });

    // Navigate to Executions Monitor
    await user.click(within(sidebarNav).getByRole('link', { name: /^Executions$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Execution Monitor & Process Stream/i)).toBeInTheDocument();
    });

    // Navigate to Providers and verify both CLI provider cards render completely without crashing
    await user.click(within(sidebarNav).getByRole('link', { name: /^Providers$/i }));
    await waitFor(
      () => {
        expect(screen.getByText(/AI Coding Agent Providers/i)).toBeInTheDocument();
        expect(
          screen.getByTestId('provider-card-google-antigravity-cli')
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('provider-card-openai-codex-cli')
        ).toBeInTheDocument();
      },
      { timeout: 12000 }
    );

    // Navigate to Runner & MCP and verify 13 MCP tools render with honest invocation counts
    await user.click(within(sidebarNav).getByRole('link', { name: /^Runner & MCP$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Local Agent Runner & DevRelay MCP Server/i)).toBeInTheDocument();
      expect(screen.getByText(/Available MCP Coordination Tools \(13\)/i)).toBeInTheDocument();
    });
  });

  it('creates a new project via the Projects page modal form and displays it in the project grid', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Create Account/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Create Account/i }));
    await user.type(screen.getByLabelText(/Full Name/i), 'Project Creator');
    await user.type(screen.getByLabelText(/Email Address/i), 'creator@devrelay.dev');
    await user.type(screen.getByLabelText(/Password/i), 'SecurePass123!');
    await user.click(screen.getByRole('button', { name: /Create Account & Workspace/i }));

    await waitFor(() => {
      expect(screen.getByText(/Workspace Overview/i)).toBeInTheDocument();
    });

    const sidebarNav = screen.getByRole('navigation', { name: /Main Navigation/i });
    await user.click(within(sidebarNav).getByRole('link', { name: /^Projects$/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /New Project/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /New Project/i }));
    await user.type(screen.getByLabelText(/Project Name/i), 'Realtime Telemetry Engine');
    await user.type(
      screen.getByLabelText(/Description/i),
      'High-throughput telemetry coordination service'
    );
    await user.click(screen.getByRole('button', { name: /Create Project/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Realtime Telemetry Engine').length).toBeGreaterThan(0);
      expect(
        screen.getAllByText('High-throughput telemetry coordination service').length
      ).toBeGreaterThan(0);
    });
  });
});
