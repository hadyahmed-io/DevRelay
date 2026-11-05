-- DevRelay Indexes & Concurrency Constraints (Migration 002)

-- Partial unique index guaranteeing at most one active exclusive file claim per (project_id, normalized file_path)
CREATE UNIQUE INDEX IF NOT EXISTS idx_file_claims_active_unique
  ON file_claims(project_id, file_path)
  WHERE status = 'active';

-- Workspace & Membership Indexes
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace_id ON workspace_members(workspace_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id ON workspace_members(user_id);

-- Project Indexes
CREATE INDEX IF NOT EXISTS idx_projects_workspace_id ON projects(workspace_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(workspace_id, status);

-- Agent & API Key Indexes
CREATE INDEX IF NOT EXISTS idx_agents_workspace_id ON agents(workspace_id);
CREATE INDEX IF NOT EXISTS idx_agents_project_id ON agents(project_id);
CREATE INDEX IF NOT EXISTS idx_agents_status ON agents(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_agent_api_keys_workspace_id ON agent_api_keys(workspace_id);
CREATE INDEX IF NOT EXISTS idx_agent_api_keys_agent_id ON agent_api_keys(agent_id);

-- Task Indexes
CREATE INDEX IF NOT EXISTS idx_tasks_workspace_id ON tasks(workspace_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_agent_id ON tasks(assigned_agent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_task_assignments_task_id ON task_assignments(task_id);
CREATE INDEX IF NOT EXISTS idx_task_assignments_agent_id ON task_assignments(agent_id);
CREATE INDEX IF NOT EXISTS idx_task_dependencies_task_id ON task_dependencies(task_id);
CREATE INDEX IF NOT EXISTS idx_task_dependencies_depends_on ON task_dependencies(depends_on_task_id);
CREATE INDEX IF NOT EXISTS idx_task_comments_task_id ON task_comments(task_id);

-- File Claim Indexes
CREATE INDEX IF NOT EXISTS idx_file_claims_workspace_id ON file_claims(workspace_id);
CREATE INDEX IF NOT EXISTS idx_file_claims_project_id ON file_claims(project_id);
CREATE INDEX IF NOT EXISTS idx_file_claims_agent_id ON file_claims(agent_id);
CREATE INDEX IF NOT EXISTS idx_file_claims_expires_at ON file_claims(status, expires_at);

-- Messaging, Handoff, Activity & Notification Indexes
CREATE INDEX IF NOT EXISTS idx_messages_workspace_id ON messages(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_project_id ON messages(project_id);
CREATE INDEX IF NOT EXISTS idx_messages_task_id ON messages(task_id);
CREATE INDEX IF NOT EXISTS idx_messages_recipient_agent ON messages(recipient_agent_id, is_read);
CREATE INDEX IF NOT EXISTS idx_handoffs_workspace_id ON handoffs(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_handoffs_task_id ON handoffs(task_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_activity_events_workspace_id ON activity_events(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_events_project_id ON activity_events(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(recipient_user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_agent_id ON notifications(recipient_agent_id, is_read, created_at DESC);
