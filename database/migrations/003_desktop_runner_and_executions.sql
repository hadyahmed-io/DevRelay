-- DevRelay Desktop, Local Agent Runner, Providers, Executions & MCP Schema (Migration 003)

ALTER TABLE projects ADD COLUMN workspace_path TEXT;
ALTER TABLE agents ADD COLUMN provider_id TEXT;
ALTER TABLE agents ADD COLUMN role_description TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN relevant_files TEXT NOT NULL DEFAULT '[]';
ALTER TABLE tasks ADD COLUMN instructions TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  executable TEXT NOT NULL,
  installed INTEGER NOT NULL DEFAULT 0 CHECK (installed IN (0, 1)),
  executable_path TEXT,
  version TEXT,
  authenticated INTEGER NOT NULL DEFAULT 0 CHECK (authenticated IN (0, 1)),
  auth_status_message TEXT NOT NULL DEFAULT 'Not verified',
  supports_headless INTEGER NOT NULL DEFAULT 0 CHECK (supports_headless IN (0, 1)),
  supports_structured_output INTEGER NOT NULL DEFAULT 0 CHECK (supports_structured_output IN (0, 1)),
  supports_mcp INTEGER NOT NULL DEFAULT 0 CHECK (supports_mcp IN (0, 1)),
  sandbox_modes_json TEXT NOT NULL DEFAULT '[]',
  diagnostics_json TEXT NOT NULL DEFAULT '{}',
  last_verified_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_verification_history (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  installed INTEGER NOT NULL CHECK (installed IN (0, 1)),
  authenticated INTEGER NOT NULL CHECK (authenticated IN (0, 1)),
  version TEXT,
  executable_path TEXT,
  summary TEXT NOT NULL,
  diagnostics_json TEXT NOT NULL DEFAULT '{}',
  verified_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runners (
  id TEXT PRIMARY KEY,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  platform TEXT NOT NULL,
  arch TEXT NOT NULL,
  version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'busy', 'offline', 'shutting_down')),
  pid INTEGER,
  active_executions_count INTEGER NOT NULL DEFAULT 0,
  shutdown_policy TEXT NOT NULL DEFAULT 'prompt' CHECK (shutdown_policy IN ('prompt', 'cancel_running', 'wait_for_completion')),
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  last_heartbeat_at TEXT NOT NULL,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS executions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
  provider_id TEXT NOT NULL,
  runner_id TEXT REFERENCES runners(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'starting', 'running', 'completed', 'failed', 'cancelled', 'timed_out', 'interrupted')),
  command TEXT NOT NULL,
  args_json TEXT NOT NULL DEFAULT '[]',
  working_directory TEXT NOT NULL,
  permissions_json TEXT NOT NULL DEFAULT '{}',
  pid INTEGER,
  exit_code INTEGER,
  error_message TEXT,
  prompt_context TEXT NOT NULL DEFAULT '',
  result_summary TEXT NOT NULL DEFAULT '',
  files_modified_json TEXT NOT NULL DEFAULT '[]',
  stdout_log TEXT NOT NULL DEFAULT '',
  stderr_log TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  completed_at TEXT,
  duration_ms INTEGER,
  timeout_seconds INTEGER NOT NULL DEFAULT 300,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS execution_events (
  id TEXT PRIMARY KEY,
  execution_id TEXT NOT NULL REFERENCES executions(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  stream TEXT NOT NULL CHECK (stream IN ('stdout', 'stderr', 'system', 'structured', 'coordination')),
  event_type TEXT NOT NULL,
  line TEXT NOT NULL,
  structured_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_audit_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
  tool_name TEXT NOT NULL,
  arguments_json TEXT NOT NULL DEFAULT '{}',
  result_summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('success', 'error')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS desktop_preferences (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_executions_workspace_status ON executions(workspace_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_executions_project ON executions(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_executions_task ON executions(task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_executions_agent ON executions(agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_execution_events_exec_seq ON execution_events(execution_id, seq ASC);
CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_workspace ON mcp_audit_logs(workspace_id, created_at DESC);
