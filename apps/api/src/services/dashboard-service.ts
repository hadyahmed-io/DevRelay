import { AppDatabase } from '../db/database';
import { mapWorkspaceRow, WorkspaceRepository } from '../repositories/workspace-repository';
import { mapProjectRow, ProjectRepository } from '../repositories/project-repository';
import { AgentRepository, mapAgentRow } from '../repositories/agent-repository';
import { TaskDTO, TaskRepository } from '../repositories/task-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import {
  CoordinationRepository,
  mapActivityEventRow,
  mapHandoffRow,
} from '../repositories/coordination-repository';
import { LocalAgentRunner } from '../runner/local-runner';
import { ProviderRegistryService } from '../providers/provider-registry';
import { TaskStatusEnum } from '../validation/schemas';
import { AgentService } from './agent-service';
import { FileClaimService } from './file-claim-service';
import { WorkspaceService } from './workspace-service';

export interface CoordinationIssue {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  type: 'task_blocked' | 'offline_agent_task' | 'pending_handoff' | 'file_conflict' | 'run_needs_review' | 'run_failed';
  title: string;
  description: string;
  taskId: string | null;
  agentId: string | null;
  handoffId?: string;
}

const CONFLICT_WINDOW_MS = 24 * 3600 * 1000;

export class DashboardService {
  constructor(private readonly db: AppDatabase) {}

  public getSummary(workspaceId: string, userId: string) {
    const role = new WorkspaceService(this.db).requireMembership(workspaceId, userId, 'Viewer');
    const now = new Date();
    new FileClaimService(this.db).sweepExpiredClaims(now.toISOString(), workspaceId);
    new AgentService(this.db).sweepStaleAgents(now.toISOString());

    const taskRepo = new TaskRepository(this.db);
    const coordRepo = new CoordinationRepository(this.db);
    const runner = new LocalAgentRunner(this.db);

    const workspace = mapWorkspaceRow({ ...new WorkspaceRepository(this.db).findById(workspaceId)!, role });
    const projects = new ProjectRepository(this.db).listByWorkspace(workspaceId).map(mapProjectRow);
    const agents = new AgentRepository(this.db).listByWorkspace(workspaceId).map(mapAgentRow);
    const tasks = taskRepo.listByWorkspace(workspaceId).map((row) => taskRepo.hydrateTaskDTO(row));
    const activeClaims = new FileClaimRepository(this.db)
      .listByWorkspace(workspaceId, { status: 'active' })
      .map(mapFileClaimRow);
    const recentActivity = coordRepo.listActivityEvents(workspaceId, { limit: 25 }).map(mapActivityEventRow);
    const handoffs = coordRepo.listHandoffs(workspaceId).map(mapHandoffRow);
    const pendingHandoffs = handoffs.filter((handoff) => handoff.status === 'pending');
    const conflicts = coordRepo
      .listActivityEvents(workspaceId, {
        eventType: 'file.conflict',
        fromDate: new Date(now.getTime() - CONFLICT_WINDOW_MS).toISOString(),
        limit: 5,
      })
      .map(mapActivityEventRow);
    const activeExecutions = runner.listExecutions(workspaceId, { activeOnly: true, limit: 50 });
    const recentExecutions = runner.listExecutions(workspaceId, { limit: 12 });

    const isOpen = (task: TaskDTO): boolean => task.status !== 'Completed' && task.status !== 'Cancelled';
    const blockedTasks = tasks.filter(
      (task) => task.status === 'Blocked' || (isOpen(task) && task.isBlockedByDependencies)
    );
    const tasksInProgress = tasks.filter((task) => ['Claimed', 'In Progress', 'In Review'].includes(task.status));
    const activeAgents = agents.filter((agent) => agent.status !== 'Offline');

    const issues: CoordinationIssue[] = [
      ...blockedTasks.map((task): CoordinationIssue => {
        const waiting = task.dependencies.filter((dep) => dep.dependsOnStatus !== 'Completed');
        return {
          id: `blocked_${task.id}`,
          severity: task.priority === 'Critical' || task.priority === 'High' ? 'critical' : 'warning',
          type: 'task_blocked',
          title: task.title,
          description: waiting.length
            ? `Waiting for ${waiting.map((dep) => `"${dep.dependsOnTitle}"`).join(', ')}.`
            : `Marked as blocked${task.assignedAgentName ? ` by ${task.assignedAgentName}` : ''}.`,
          taskId: task.id,
          agentId: task.assignedAgentId,
        };
      }),
      ...tasksInProgress
        .filter((task) => task.assignedAgentId && task.assignedAgentStatus === 'Offline')
        .map((task): CoordinationIssue => ({
          id: `offline_${task.id}`,
          severity: 'warning',
          type: 'offline_agent_task',
          title: task.title,
          description: `${task.assignedAgentName} is offline while this task is ${task.status.toLowerCase()}.`,
          taskId: task.id,
          agentId: task.assignedAgentId,
        })),
      ...pendingHandoffs.map((handoff): CoordinationIssue => ({
        id: `handoff_${handoff.id}`,
        severity: 'info',
        type: 'pending_handoff',
        title: handoff.taskTitle ?? 'Handoff',
        description: `${handoff.fromAgentName ?? 'An agent'} handed this over${handoff.toAgentName ? ` to ${handoff.toAgentName}` : ''}; nobody has accepted it yet.`,
        taskId: handoff.taskId,
        agentId: handoff.toAgentId ?? handoff.fromAgentId,
        handoffId: handoff.id,
      })),
      ...tasks
        .filter((task) => task.status === 'In Review' && task.latestExecutionStatus === 'completed')
        .map((task): CoordinationIssue => ({
          id: `review_${task.id}`,
          severity: 'info',
          type: 'run_needs_review',
          title: task.title,
          description: 'The agent finished. Check its changes, then complete the task.',
          taskId: task.id,
          agentId: task.assignedAgentId,
        })),
      ...tasks
        .filter((task) => ['Ready', 'Claimed'].includes(task.status) && ['failed', 'timed_out', 'interrupted'].includes(task.latestExecutionStatus ?? ''))
        .map((task): CoordinationIssue => ({
          id: `failed_${task.id}`,
          severity: 'warning',
          type: 'run_failed',
          title: task.title,
          description: 'Its last run did not finish. Open the task to see why, then start it again.',
          taskId: task.id,
          agentId: task.assignedAgentId,
        })),
      ...conflicts.map((event): CoordinationIssue => ({
        id: `conflict_${event.id}`,
        severity: 'info',
        type: 'file_conflict',
        title: event.title,
        description: event.description,
        taskId: event.taskId,
        agentId: event.agentId,
      })),
    ];

    const statusBreakdown = Object.fromEntries(
      TaskStatusEnum.options.map((status) => [status, tasks.filter((task) => task.status === status).length])
    );

    return {
      workspace,
      metrics: {
        totalProjects: projects.length,
        activeAgentsCount: activeAgents.length,
        totalAgentsCount: agents.length,
        activeExecutionsCount: activeExecutions.length,
        tasksInProgressCount: tasksInProgress.length,
        blockedTasksCount: blockedTasks.length,
        activeFileClaimsCount: activeClaims.length,
        completedTasksCount: statusBreakdown.Completed,
        totalTasksCount: tasks.length,
        pendingHandoffsCount: pendingHandoffs.length,
        statusBreakdown,
      },
      projects,
      agents,
      activeAgents,
      activeExecutions,
      recentExecutions,
      providers: new ProviderRegistryService(this.db).getCachedProviders(),
      runner: runner.getRunnerStatus(),
      tasksInProgress,
      blockedTasks,
      activeClaims,
      recentlyCompletedTasks: tasks.filter((task) => task.status === 'Completed').slice(0, 8),
      recentActivity,
      recentHandoffs: handoffs.slice(0, 10),
      coordinationIssues: issues,
    };
  }
}
