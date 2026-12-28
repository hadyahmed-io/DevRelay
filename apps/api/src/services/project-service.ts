import { AppDatabase } from '../db/database';
import { mapProjectRow, ProjectDTO, ProjectRepository } from '../repositories/project-repository';
import { TaskRepository } from '../repositories/task-repository';
import { AgentRepository, mapAgentRow } from '../repositories/agent-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import { CoordinationRepository, mapActivityEventRow } from '../repositories/coordination-repository';
import { assertNoActiveRuns, WorkspaceService } from './workspace-service';
import { ActivityService } from './activity-service';
import { ProjectStatus } from '../validation/schemas';
import { AppError } from '../utils/errors';
import { newId } from '../utils/crypto';
import { validateWorkspaceDirectory } from '../utils/paths';

export class ProjectService {
  private readonly projectRepo: ProjectRepository;
  private readonly taskRepo: TaskRepository;
  private readonly agentRepo: AgentRepository;
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly coordRepo: CoordinationRepository;
  private readonly workspaceService: WorkspaceService;
  private readonly activityService: ActivityService;

  constructor(private readonly db: AppDatabase) {
    this.projectRepo = new ProjectRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
    this.workspaceService = new WorkspaceService(db);
    this.activityService = new ActivityService(db);
  }

  public listProjects(
    workspaceId: string,
    userId: string,
    filters?: { status?: string; search?: string; tag?: string }
  ): ProjectDTO[] {
    this.workspaceService.requireMembership(workspaceId, userId, 'Viewer');
    return this.projectRepo.listByWorkspace(workspaceId, filters).map(mapProjectRow);
  }

  public getProjectDetails(workspaceId: string, projectId: string, userId: string) {
    this.workspaceService.requireMembership(workspaceId, userId, 'Viewer');
    const row = this.projectRepo.findById(workspaceId, projectId);
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    }

    const project = mapProjectRow(row);
    const tasks = this.taskRepo
      .listByWorkspace(workspaceId, { projectId })
      .map((t) => this.taskRepo.hydrateTaskDTO(t));
    const agents = this.agentRepo.listByWorkspace(workspaceId, { projectId }).map(mapAgentRow);
    const fileClaims = this.fileClaimRepo
      .listByWorkspace(workspaceId, { projectId, status: 'active' })
      .map(mapFileClaimRow);
    const recentActivity = this.coordRepo
      .listActivityEvents(workspaceId, { projectId, limit: 30 })
      .map(mapActivityEventRow);

    return {
      project,
      tasks,
      agents,
      fileClaims,
      recentActivity,
    };
  }

  public createProject(
    workspaceId: string,
    userId: string,
    input: {
      name: string;
      description?: string;
      workspacePath?: string | null;
      repositoryUrl?: string | null;
      defaultBranch?: string | null;
      techTags?: string[];
      status?: ProjectStatus;
    }
  ): ProjectDTO {
    this.workspaceService.requireMembership(workspaceId, userId, 'Member');
    const nowIso = new Date().toISOString();
    const projectId = newId('prj');

    const created = this.projectRepo.createProject({
      id: projectId,
      workspace_id: workspaceId,
      name: input.name,
      description: input.description ?? '',
      workspace_path: input.workspacePath ? validateWorkspaceDirectory(input.workspacePath) : null,
      repository_url: input.repositoryUrl ?? null,
      default_branch: input.defaultBranch ?? 'main',
      tech_tags: JSON.stringify(input.techTags ?? []),
      status: input.status ?? 'active',
      is_demo: 0,
      created_by: userId,
      created_at: nowIso,
      updated_at: nowIso,
    });

    const dto = mapProjectRow(created);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.id,
      userId,
      eventType: 'project.created',
      title: `Created project "${dto.name}"`,
      description: dto.workspacePath
        ? dto.workspacePath
        : dto.description,
    });

    return dto;
  }

  public updateProject(
    workspaceId: string,
    projectId: string,
    userId: string,
    updates: {
      name?: string;
      description?: string;
      workspacePath?: string | null;
      repositoryUrl?: string | null;
      defaultBranch?: string | null;
      techTags?: string[];
      status?: ProjectStatus;
    }
  ): ProjectDTO {
    this.workspaceService.requireMembership(workspaceId, userId, 'Member');
    const nowIso = new Date().toISOString();

    const updated = this.projectRepo.updateProject(workspaceId, projectId, {
      name: updates.name,
      description: updates.description,
      workspacePath: updates.workspacePath ? validateWorkspaceDirectory(updates.workspacePath) : updates.workspacePath,
      repositoryUrl: updates.repositoryUrl,
      defaultBranch: updates.defaultBranch,
      techTags: updates.techTags ? JSON.stringify(updates.techTags) : undefined,
      status: updates.status,
      updatedAt: nowIso,
    });

    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    }

    const dto = mapProjectRow(updated);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.id,
      userId,
      eventType: 'project.updated',
      title: `Updated project "${dto.name}"`,
      description: `Status: ${dto.status}`,
    });

    return dto;
  }

  public deleteProject(workspaceId: string, projectId: string, userId: string): void {
    this.workspaceService.requireMembership(workspaceId, userId, 'Admin');
    const existing = this.projectRepo.findById(workspaceId, projectId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    }

    assertNoActiveRuns(this.db, 'project_id', projectId, 'deleting this project');
    this.projectRepo.deleteProject(workspaceId, projectId);

    this.activityService.recordEvent({
      workspaceId,
      userId,
      eventType: 'project.deleted',
      title: `Deleted project "${existing.name}"`,
    });
  }
}
