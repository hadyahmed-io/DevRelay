# DevRelay — Database Schema & Persistence Reference

DevRelay uses **SQLite** with Write-Ahead Logging (`PRAGMA journal_mode = WAL`) and strict Foreign Key enforcement (`PRAGMA foreign_keys = ON`) for a self-contained, zero-infrastructure development and demonstration environment.

---

## 1. Versioned Migrations

Migrations reside in `database/migrations/` and are tracked in `schema_migrations`:

| Version | File | Summary |
| :--- | :--- | :--- |
| `001_initial_schema.sql` | `database/migrations/001_initial_schema.sql` | Creates the 16 foundational coordination tables with foreign keys, check constraints, and UTC timestamps. |
| `002_indexes_and_constraints.sql` | `database/migrations/002_indexes_and_constraints.sql` | Creates the partial unique index `idx_file_claims_active_unique` and performance indexes across all relational lookup columns. |
| `003_desktop_runner_and_executions.sql` | `database/migrations/003_desktop_runner_and_executions.sql` | Adds desktop runner, provider registry, provider verification history, real CLI executions, execution event streams, MCP audit logs, and desktop preferences tables, plus `projects.workspace_path` and `agents.provider_id`. |

Run migrations anytime with:
```bash
npm run db:migrate
```

---

## 2. Core Tables (16 Tables)

1. **`users`** — Registered developer accounts (`id`, `email`, `name`, `password_hash`, `avatar_url`, `created_at`, `updated_at`).
2. **`sessions`** — Persistent user sessions (`id`, `user_id`, `token_hash`, `expires_at`, `ip_address`, `user_agent`, `created_at`).
3. **`workspaces`** — Multi-tenant development workspaces (`id`, `name`, `slug`, `description`, `status`, `is_demo`, `settings_json`, `created_by`, `created_at`, `updated_at`).
4. **`workspace_members`** — Role-based access control (`Owner`, `Admin`, `Member`, `Viewer`) per `(workspace_id, user_id)`.
5. **`projects`** — Software projects (`id`, `workspace_id`, `name`, `description`, `repository_url`, `default_branch`, `tech_tags_json`, `status`, `is_demo`, `created_at`, `updated_at`).
6. **`agents`** — Registered external AI coding agents (`id`, `workspace_id`, `project_id`, `display_name`, `agent_type`, `capabilities_json`, `status`, `last_heartbeat_at`, `current_task_id`, `connection_info_json`, `is_demo`, `registered_at`, `updated_at`).
7. **`agent_api_keys`** — SHA-256 hashed agent API keys (`id`, `workspace_id`, `agent_id`, `name`, `key_prefix`, `key_hash`, `scopes_json`, `last_used_at`, `revoked_at`, `expires_at`, `created_by`, `created_at`).
8. **`tasks`** — Coordinated tasks (`id`, `workspace_id`, `project_id`, `title`, `description`, `priority`, `status`, `assigned_agent_id`, `allow_shared_assignment`, `created_by_user_id`, `created_by_agent_id`, `acceptance_criteria_json`, `labels_json`, `due_date`, `is_demo`, `created_at`, `updated_at`).
9. **`task_assignments`** — Audit history of task assignments (`id`, `task_id`, `agent_id`, `assigned_by_user_id`, `assigned_by_agent_id`, `role`, `status`, `assigned_at`, `released_at`).
10. **`task_dependencies`** — Directed acyclic dependency links (`task_id`, `depends_on_task_id`, `created_at`).
11. **`task_comments`** — Developer and agent task comments (`id`, `task_id`, `author_user_id`, `author_agent_id`, `body`, `metadata_json`, `created_at`).
12. **`file_claims`** — Exclusive file locks (`id`, `workspace_id`, `project_id`, `task_id`, `agent_id`, `file_path`, `status`, `reason`, `claimed_at`, `renewed_at`, `expires_at`, `released_at`, `release_reason`, `is_demo`).
13. **`messages`** — Agent-to-agent, broadcast, task-scoped, and system messages (`id`, `workspace_id`, `project_id`, `task_id`, `thread_id`, `sender_user_id`, `sender_agent_id`, `recipient_agent_id`, `message_type`, `body`, `structured_payload_json`, `is_pinned`, `is_important`, `is_demo`, `created_at`).
14. **`handoffs`** — Versioned structured context handoffs (`id`, `workspace_id`, `project_id`, `task_id`, `from_agent_id`, `from_user_id`, `to_agent_id`, `version`, `title`, `summary`, `completed_work_json`, `remaining_work_json`, `files_touched_json`, `risks_and_blockers_json`, `known_issues_json`, `decisions_made_json`, `recommended_next_steps_json`, `test_results_json`, `environment_notes`, `status`, `acknowledged_by_agent_id`, `acknowledged_at`, `is_demo`, `created_at`).
15. **`activity_events`** — Immutable workspace audit log (`id`, `workspace_id`, `project_id`, `task_id`, `agent_id`, `user_id`, `event_type`, `severity`, `title`, `description`, `metadata_json`, `is_demo`, `created_at`).
16. **`notifications`** — User and agent alerts (`id`, `workspace_id`, `recipient_user_id`, `recipient_agent_id`, `type`, `title`, `body`, `link`, `is_read`, `created_at`).
17. **`providers`** — Detected AI coding CLI providers (`id`, `name`, `executable`, `installed`, `executable_path`, `version`, `authenticated`, `auth_status_message`, `supports_headless`, `supports_structured_output`, `supports_mcp`, `sandbox_modes_json`, `diagnostics_json`, `last_verified_at`, `updated_at`).
18. **`provider_verification_history`** — Historical provider verification checks (`id`, `provider_id`, `installed`, `authenticated`, `version`, `executable_path`, `summary`, `diagnostics_json`, `verified_at`).
19. **`runners`** — Local execution runner status and active process counters (`id`, `workspace_id`, `name`, `host`, `platform`, `arch`, `version`, `status`, `pid`, `active_executions_count`, `shutdown_policy`, `capabilities_json`, `last_heartbeat_at`, `started_at`, `updated_at`).
20. **`executions`** — Real CLI agent execution runs (`id`, `workspace_id`, `project_id`, `task_id`, `agent_id`, `provider_id`, `runner_id`, `status`, `command`, `args_json`, `working_directory`, `permissions_json`, `pid`, `exit_code`, `error_message`, `prompt_context`, `result_summary`, `files_modified_json`, `stdout_log`, `stderr_log`, `started_at`, `completed_at`, `duration_ms`, `timeout_seconds`, `created_by_user_id`, `created_at`, `updated_at`).
21. **`execution_events`** — Ordered execution stream lines and structured events (`id`, `execution_id`, `workspace_id`, `seq`, `stream`, `event_type`, `line`, `structured_json`, `created_at`).
22. **`mcp_audit_logs`** — Audit trail of all Model Context Protocol tool invocations (`id`, `workspace_id`, `agent_id`, `tool_name`, `arguments_json`, `result_summary`, `status`, `created_at`).
23. **`desktop_preferences`** — Persistent desktop shell preferences (`key`, `value_json`, `updated_at`).
