import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Terminal, ShieldCheck, Cpu, GitBranch, Lock, MonitorPlay } from 'lucide-react';
import { api } from '../services/api';
import { useAppStore } from '../stores/app-store';

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const setAuth = useAppStore((s) => s.setAuth);
  const addToast = useAppStore((s) => s.addToast);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [desktopLoading, setDesktopLoading] = useState(false);

  const handleDesktopQuickStart = async () => {
    setError(null);
    setDesktopLoading(true);
    try {
      const res = await api.desktopBootstrap();
      setAuth(res.user, res.sessionToken, res.workspaces);
      addToast({
        type: 'success',
        title: 'Desktop Session Ready',
        message: `Connected to ${res.workspaces[0]?.name || 'Local Workspace'}.`,
      });
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize desktop session.');
    } finally {
      setDesktopLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mode === 'register') {
        const res = await api.register({ name: name.trim(), email: email.trim(), password });
        setAuth(res.user, res.sessionToken, res.workspaces);
        addToast({
          type: 'success',
          title: 'Account Created',
          message: `Welcome to DevRelay, ${res.user.name}.`,
        });
      } else {
        const res = await api.login({ email: email.trim(), password });
        setAuth(res.user, res.sessionToken, res.workspaces);
        addToast({
          type: 'success',
          title: 'Signed In',
          message: `Welcome back, ${res.user.name}.`,
        });
      }
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-midnight-950 text-slate-200 flex flex-col lg:flex-row">
      {/* Left Product Identity Column */}
      <div className="lg:w-1/2 p-8 lg:p-16 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-midnight-900">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <span className="text-lg font-semibold text-slate-100 tracking-tight">DevRelay</span>
              <span className="ml-2 text-xs font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/25">
                Desktop v2.0
              </span>
            </div>
          </div>

          <h1 className="mt-10 text-2xl lg:text-3xl font-semibold text-slate-100 tracking-tight leading-snug">
            One development workspace. Multiple agents. Zero coordination chaos.
          </h1>
          <p className="mt-3 text-sm text-slate-400 leading-relaxed max-w-xl">
            DevRelay is the native Windows desktop platform for launching real AI coding agents
            (Google Antigravity CLI &amp; OpenAI Codex CLI), assigning development tasks, acquiring
            atomic file locks, exchanging structured handoffs, and streaming live CLI executions.
          </p>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
            <div className="p-4 rounded-lg bg-midnight-850 border border-slate-800/80">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Cpu className="w-4 h-4 text-indigo-400" />
                Real CLI Agent Execution
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Launch Google Antigravity CLI and OpenAI Codex CLI processes directly against local
                Windows project directories with live stdout/stderr streaming.
              </p>
            </div>
            <div className="p-4 rounded-lg bg-midnight-850 border border-slate-800/80">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Lock className="w-4 h-4 text-emerald-400" />
                Atomic File Claims
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Prevent two agents from editing the same file simultaneously with SQLite-backed
                exclusive leases and automatic target file reservation.
              </p>
            </div>
            <div className="p-4 rounded-lg bg-midnight-850 border border-slate-800/80">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <GitBranch className="w-4 h-4 text-sky-400" />
                Structured Handoffs &amp; MCP
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Preserve implementation decisions, modified files, and test results via the built-in
                DevRelay Model Context Protocol (MCP) server.
              </p>
            </div>
            <div className="p-4 rounded-lg bg-midnight-850 border border-slate-800/80">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <ShieldCheck className="w-4 h-4 text-violet-400" />
                Native Windows Desktop
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Built with Tauri 2, React 19, and SQLite WAL for fast local startup, native folder
                dialogs, and verified process tree management.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-slate-800/80 text-xs text-slate-500 flex items-center justify-between">
          <span>DevRelay Native Desktop Control Center</span>
          <span className="font-mono">Tauri 2 + MCP + SQLite WAL</span>
        </div>
      </div>

      {/* Right Authentication Form Column */}
      <div className="lg:w-1/2 p-8 lg:p-16 flex items-center justify-center">
        <div className="w-full max-w-md bg-midnight-900 border border-slate-800 rounded-xl p-6 sm:p-8 shadow-2xl">
          {/* Instant Local Desktop Quick Start */}
          <div className="mb-6 pb-5 border-b border-slate-800">
            <button
              type="button"
              onClick={handleDesktopQuickStart}
              disabled={desktopLoading}
              className="w-full py-2.5 px-4 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <MonitorPlay className="w-4 h-4 text-emerald-400" />
              {desktopLoading
                ? 'Initializing Local Desktop Workspace...'
                : 'Enter Local Desktop Workspace (1-Click)'}
            </button>
            <p className="text-[11px] text-slate-400 text-center mt-1.5">
              Automatically configures local developer session, project workspace, and CLI providers.
            </p>
          </div>

          <div className="flex items-center justify-between pb-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                {mode === 'login' ? 'Sign in to DevRelay' : 'Create Developer Account'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {mode === 'login'
                  ? 'Access your agent coordination workspaces'
                  : 'Starts with a clean workspace ready for your projects and agents'}
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-midnight-950 border border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'login'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'register'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full bg-midnight-950 border border-slate-700/80 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@engineering.dev"
                className="w-full bg-midnight-950 border border-slate-700/80 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full bg-midnight-950 border border-slate-700/80 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
            >
              {loading
                ? 'Authenticating...'
                : mode === 'login'
                ? 'Sign In to Workspace'
                : 'Create Account & Workspace'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
