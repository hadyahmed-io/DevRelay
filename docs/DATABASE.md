# Database

DevRelay uses one SQLite file through Node's built-in `node:sqlite`, with write-ahead logging and foreign keys on. Times are UTC text in ISO format. Columns ending in `_json` hold JSON.

## Migrations

The files in `database/migrations` are applied in order when the server starts, and recorded in `schema_migrations`. `npm run db:migrate` does the same without starting the server. Add a new file for a change; never edit one that has been released.

| File | Adds |
| :--- | :--- |
| `001_initial_schema.sql` | Accounts, workspaces, projects, agents, tasks, claims, messages, handoffs and the log |
| `002_indexes_and_constraints.sql` | Indexes, and the rule that a file has one active claim at most |
| `003_desktop_runner_and_executions.sql` | Tools, the runner, runs and their output, the MCP log |
| `004_per_reader_message_state.sql` | Read state for each reader, so one person opening a message no longer marks it read for everyone |

## Tables

| Table | Columns |
| :--- | :--- |
| `users` | id, email, name, password_hash, avatar_color, notification_preferences, created_at, updated_at |
| `sessions` | id, user_id, token_hash, expires_at, ip_address, user_agent, created_at |
| `workspaces` | id, name, slug, description, status, heartbeat_timeout_seconds, default_claim_lease_seconds, is_demo, created_by, created_at, updated_at |
| `workspace_members` | id, workspace_id, user_id, role, joined_at |
| `projects` | id, workspace_id, name, description, repository_url, default_branch, tech_tags, status, is_demo, created_by, created_at, updated_at, workspace_path |
| `agents` | id, workspace_id, project_id, display_name, agent_type, capabilities, status, current_task_id, last_heartbeat_at, connection_info, is_demo, registered_at, updated_at, provider_id, role_description |
| `agent_api_keys` | id, workspace_id, agent_id, name, key_prefix, key_hash, scopes, last_used_at, expires_at, revoked_at, created_by, created_at |
| `tasks` | id, workspace_id, project_id, title, description, priority, status, assigned_agent_id, allow_shared_assignment, acceptance_criteria, labels, due_date, archived, is_demo, created_by_user_id, created_by_agent_id, created_at, updated_at, relevant_files, instructions |
| `task_assignments` | id, task_id, agent_id, workspace_id, role, status, assigned_by_user_id, assigned_at, released_at |
| `task_dependencies` | id, workspace_id, task_id, depends_on_task_id, created_at |
| `task_comments` | id, workspace_id, task_id, author_user_id, author_agent_id, content, created_at, updated_at |
| `file_claims` | id, workspace_id, project_id, agent_id, task_id, file_path, raw_path, reason, status, claimed_at, renewed_at, expires_at, released_at, is_demo |
| `messages` | id, workspace_id, project_id, task_id, thread_id, sender_user_id, sender_agent_id, recipient_agent_id, recipient_user_id, message_type, content, metadata, is_read, read_at, is_demo, created_at |
| `handoffs` | id, workspace_id, project_id, task_id, version, from_agent_id, to_agent_id, summary, work_completed, files_modified, implementation_decisions, technical_assumptions, tests_executed, test_results, remaining_work, known_issues, blockers, recommended_next_steps, status, acknowledged_by_agent_id, acknowledged_by_user_id, acknowledged_at, is_demo, created_at |
| `activity_events` | id, workspace_id, project_id, task_id, agent_id, user_id, event_type, title, description, metadata, is_demo, created_at |
| `notifications` | id, workspace_id, recipient_user_id, recipient_agent_id, type, title, message, link, metadata, is_read, read_at, created_at |
| `providers` | id, name, executable, installed, executable_path, version, authenticated, auth_status_message, supports_headless, supports_structured_output, supports_mcp, sandbox_modes_json, diagnostics_json, last_verified_at, updated_at |
| `provider_verification_history` | id, provider_id, installed, authenticated, version, executable_path, summary, diagnostics_json, verified_at |
| `runners` | id, workspace_id, name, host, platform, arch, version, status, pid, active_executions_count, shutdown_policy, capabilities_json, last_heartbeat_at, started_at, updated_at |
| `executions` | id, workspace_id, project_id, task_id, agent_id, provider_id, runner_id, status, command, args_json, working_directory, permissions_json, pid, exit_code, error_message, prompt_context, result_summary, files_modified_json, stdout_log, stderr_log, started_at, completed_at, duration_ms, timeout_seconds, created_by_user_id, created_at, updated_at |
| `execution_events` | id, execution_id, workspace_id, seq, stream, event_type, line, structured_json, created_at |
| `mcp_audit_logs` | id, workspace_id, agent_id, tool_name, arguments_json, result_summary, status, created_at |
| `desktop_preferences` | key, value_json, updated_at |
| `message_reads` | message_id, reader_id, read_at |

Passwords, session tokens and agent keys are stored only as hashes.
