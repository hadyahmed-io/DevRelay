import { Router } from 'express';
import { requireUserAuth } from '../auth/auth-middleware';
import { WorkspaceController } from '../controllers/workspace-controller';
import { OrchestrationController } from '../controllers/orchestration-controller';

export const workspaceRouter = Router();

workspaceRouter.use(requireUserAuth);

// Workspaces & Demo Workspace management
workspaceRouter.get('/', WorkspaceController.listWorkspaces);
workspaceRouter.post('/', WorkspaceController.createWorkspace);
workspaceRouter.post('/demo/load', WorkspaceController.loadDemoWorkspace);
workspaceRouter.delete('/demo/reset', WorkspaceController.resetDemoWorkspaces);
workspaceRouter.post('/:workspaceId/demo/run-scenario', WorkspaceController.runLiveDemoScenario);

workspaceRouter.get('/:workspaceId', WorkspaceController.getWorkspace);
workspaceRouter.patch('/:workspaceId', WorkspaceController.updateWorkspace);
workspaceRouter.delete('/:workspaceId', WorkspaceController.deleteWorkspace);
workspaceRouter.get('/:workspaceId/dashboard', WorkspaceController.getDashboard);
workspaceRouter.get('/:workspaceId/events', WorkspaceController.streamEvents);

// Workspace Members
workspaceRouter.get('/:workspaceId/members', WorkspaceController.listMembers);
workspaceRouter.post('/:workspaceId/members', WorkspaceController.addMember);
workspaceRouter.patch('/:workspaceId/members/:userId', WorkspaceController.updateMemberRole);
workspaceRouter.delete('/:workspaceId/members/:userId', WorkspaceController.removeMember);

// Projects
workspaceRouter.get('/:workspaceId/projects', WorkspaceController.listProjects);
workspaceRouter.post('/:workspaceId/projects', WorkspaceController.createProject);
workspaceRouter.get('/:workspaceId/projects/:projectId', WorkspaceController.getProjectDetails);
workspaceRouter.patch('/:workspaceId/projects/:projectId', WorkspaceController.updateProject);
workspaceRouter.delete('/:workspaceId/projects/:projectId', WorkspaceController.deleteProject);

// Agents & API Keys
workspaceRouter.get('/:workspaceId/agents', WorkspaceController.listAgents);
workspaceRouter.post('/:workspaceId/agents', WorkspaceController.createAgent);
workspaceRouter.get('/:workspaceId/agents/:agentId', WorkspaceController.getAgentDetails);
workspaceRouter.patch('/:workspaceId/agents/:agentId', WorkspaceController.updateAgent);
workspaceRouter.delete('/:workspaceId/agents/:agentId', WorkspaceController.deleteAgent);

workspaceRouter.get('/:workspaceId/api-keys', WorkspaceController.listApiKeys);
workspaceRouter.post('/:workspaceId/api-keys', WorkspaceController.createApiKey);
workspaceRouter.delete('/:workspaceId/api-keys/:keyId', WorkspaceController.revokeApiKey);

// Tasks
workspaceRouter.get('/:workspaceId/tasks', WorkspaceController.listTasks);
workspaceRouter.post('/:workspaceId/tasks', WorkspaceController.createTask);
workspaceRouter.get('/:workspaceId/tasks/:taskId', WorkspaceController.getTask);
workspaceRouter.patch('/:workspaceId/tasks/:taskId', WorkspaceController.updateTask);
workspaceRouter.delete('/:workspaceId/tasks/:taskId', WorkspaceController.deleteTask);
workspaceRouter.patch('/:workspaceId/tasks/:taskId/status', WorkspaceController.transitionTaskStatus);
workspaceRouter.post('/:workspaceId/tasks/:taskId/claim', WorkspaceController.claimTask);
workspaceRouter.post('/:workspaceId/tasks/:taskId/comments', WorkspaceController.addTaskComment);

// File Claims
workspaceRouter.get('/:workspaceId/file-claims', WorkspaceController.listFileClaims);
workspaceRouter.post('/:workspaceId/file-claims', WorkspaceController.createFileClaim);
workspaceRouter.post('/:workspaceId/file-claims/:claimId/renew', WorkspaceController.renewFileClaim);
workspaceRouter.delete('/:workspaceId/file-claims/:claimId', WorkspaceController.releaseFileClaim);

// Messages
workspaceRouter.get('/:workspaceId/messages', WorkspaceController.listMessages);
workspaceRouter.post('/:workspaceId/messages', WorkspaceController.sendMessage);
workspaceRouter.patch('/:workspaceId/messages/:messageId/read', WorkspaceController.markMessageRead);
workspaceRouter.post('/:workspaceId/messages/read-all', WorkspaceController.markAllMessagesRead);

// Handoffs
workspaceRouter.get('/:workspaceId/handoffs', WorkspaceController.listHandoffs);
workspaceRouter.get('/:workspaceId/handoffs/:handoffId', WorkspaceController.getHandoff);
workspaceRouter.post('/:workspaceId/tasks/:taskId/handoffs', WorkspaceController.createHandoff);
workspaceRouter.post('/:workspaceId/handoffs/:handoffId/acknowledge', WorkspaceController.acknowledgeHandoff);

// Activity & Notifications
workspaceRouter.get('/:workspaceId/activity', WorkspaceController.listActivity);
workspaceRouter.get('/:workspaceId/notifications', WorkspaceController.listNotifications);
workspaceRouter.patch('/:workspaceId/notifications/:notificationId/read', WorkspaceController.markNotificationRead);
workspaceRouter.post('/:workspaceId/notifications/read-all', WorkspaceController.markAllNotificationsRead);

// Providers (Google Antigravity CLI & OpenAI Codex CLI)
workspaceRouter.get('/:workspaceId/providers', OrchestrationController.listProviders);
workspaceRouter.post('/:workspaceId/providers/verify-all', OrchestrationController.verifyAllProviders);
workspaceRouter.post('/:workspaceId/providers/:providerId/verify', OrchestrationController.verifyProvider);
workspaceRouter.post('/:workspaceId/providers/:providerId/test-execution', OrchestrationController.testProviderExecution);

// Local Agent Runner
workspaceRouter.get('/:workspaceId/runner', OrchestrationController.getRunnerStatus);
workspaceRouter.patch('/:workspaceId/runner/policy', OrchestrationController.updateRunnerPolicy);
workspaceRouter.post('/:workspaceId/runner/shutdown', OrchestrationController.shutdownRunnerExecutions);

// Real Agent Executions
workspaceRouter.get('/:workspaceId/executions', OrchestrationController.listExecutions);
workspaceRouter.post('/:workspaceId/executions', OrchestrationController.startExecution);
workspaceRouter.get('/:workspaceId/executions/:executionId', OrchestrationController.getExecution);
workspaceRouter.post('/:workspaceId/executions/:executionId/cancel', OrchestrationController.cancelExecution);

// DevRelay MCP Server Management
workspaceRouter.get('/:workspaceId/mcp', OrchestrationController.getMcpStatus);
workspaceRouter.get('/:workspaceId/mcp/status', OrchestrationController.getMcpStatus);
workspaceRouter.get('/:workspaceId/runner/mcp-info', OrchestrationController.getMcpStatus);
workspaceRouter.post('/:workspaceId/mcp/call-tool', OrchestrationController.callMcpTool);
workspaceRouter.post('/:workspaceId/runner/mcp-call', OrchestrationController.callMcpTool);
workspaceRouter.post('/:workspaceId/mcp/register-provider', OrchestrationController.registerMcpWithProvider);
workspaceRouter.post('/:workspaceId/runner/mcp-register', OrchestrationController.registerMcpWithProvider);
