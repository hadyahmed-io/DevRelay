import { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/database';
import { WorkspaceService } from '../services/workspace-service';
import { ProjectService } from '../services/project-service';
import { AgentService } from '../services/agent-service';
import { TaskService } from '../services/task-service';
import { FileClaimService } from '../services/file-claim-service';
import { CoordinationService } from '../services/coordination-service';
import { DashboardService } from '../services/dashboard-service';
import { DemoService } from '../services/demo-service';
import {
  AddWorkspaceMemberSchema,
  CreateAgentApiKeySchema,
  CreateAgentSchema,
  CreateFileClaimSchema,
  CreateHandoffSchema,
  CreateMessageSchema,
  CreateProjectSchema,
  CreateTaskCommentSchema,
  CreateTaskSchema,
  CreateWorkspaceSchema,
  RenewFileClaimSchema,
  TaskClaimSchema,
  TaskStatusTransitionSchema,
  UpdateAgentSchema,
  UpdateProjectSchema,
  UpdateTaskSchema,
  UpdateWorkspaceMemberSchema,
  UpdateWorkspaceSchema,
} from '../validation/schemas';
import { eventBroker, openEventStream } from '../events/event-broker';
import { newId } from '../utils/crypto';
import { AppError } from '../utils/errors';

export class WorkspaceController {
  // Workspaces
  public static listWorkspaces(req: Request, res: Response, next: NextFunction): void {
    try {
      const wsService = new WorkspaceService(getDb());
      const workspaces = wsService.listWorkspacesForUser(req.user!.id);
      res.status(200).json({ workspaces });
    } catch (err) {
      next(err);
    }
  }

  public static createWorkspace(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateWorkspaceSchema.parse(req.body);
      const wsService = new WorkspaceService(getDb());
      const workspace = wsService.createWorkspace(req.user!.id, input);
      res.status(201).json({ workspace });
    } catch (err) {
      next(err);
    }
  }

  public static loadDemoWorkspace(req: Request, res: Response, next: NextFunction): void {
    try {
      const wsService = new WorkspaceService(getDb());
      const workspace = new DemoService(getDb()).loadDemoWorkspace(req.user!.id);
      const workspaces = wsService.listWorkspacesForUser(req.user!.id);
      res.status(201).json({ workspace, workspaces });
    } catch (err) {
      next(err);
    }
  }

  public static resetDemoWorkspaces(req: Request, res: Response, next: NextFunction): void {
    try {
      const result = new DemoService(getDb()).resetDemoWorkspaces(req.user!.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  public static runLiveDemoScenario(req: Request, res: Response, next: NextFunction): void {
    try {
      res.status(200).json(new DemoService(getDb()).runScenario(req.params.workspaceId, req.user!.id));
    } catch (err) {
      next(err);
    }
  }

  public static getWorkspace(req: Request, res: Response, next: NextFunction): void {
    try {
      const wsService = new WorkspaceService(getDb());
      const workspace = wsService.getWorkspaceForUser(req.params.workspaceId, req.user!.id);
      res.status(200).json({ workspace });
    } catch (err) {
      next(err);
    }
  }

  public static updateWorkspace(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = UpdateWorkspaceSchema.parse(req.body);
      const wsService = new WorkspaceService(getDb());
      const workspace = wsService.updateWorkspace(req.params.workspaceId, req.user!.id, input);
      res.status(200).json({ workspace });
    } catch (err) {
      next(err);
    }
  }

  public static deleteWorkspace(req: Request, res: Response, next: NextFunction): void {
    try {
      const wsService = new WorkspaceService(getDb());
      wsService.deleteWorkspace(req.params.workspaceId, req.user!.id);
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }

  public static getDashboard(req: Request, res: Response, next: NextFunction): void {
    try {
      const summary = new DashboardService(getDb()).getSummary(req.params.workspaceId, req.user!.id);
      res.status(200).json(summary);
    } catch (err) {
      next(err);
    }
  }

  // SSE Real-Time Events Stream
  public static streamEvents(req: Request, res: Response, next: NextFunction): void {
    try {
      const wsService = new WorkspaceService(getDb());
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const lastEventId = req.headers['last-event-id'];
      openEventStream(res);
      const cleanup = eventBroker.addClient(
        { clientId: newId('sse_usr'), workspaceId: req.params.workspaceId, userId: req.user!.id, res },
        typeof lastEventId === 'string' ? lastEventId : undefined
      );
      req.on('close', cleanup);
    } catch (err) {
      next(err);
    }
  }

  // Members
  public static listMembers(req: Request, res: Response, next: NextFunction): void {
    try {
      const wsService = new WorkspaceService(getDb());
      const members = wsService.listMembers(req.params.workspaceId, req.user!.id);
      res.status(200).json({ members });
    } catch (err) {
      next(err);
    }
  }

  public static addMember(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = AddWorkspaceMemberSchema.parse(req.body);
      const wsService = new WorkspaceService(getDb());
      const members = wsService.addMember(req.params.workspaceId, req.user!.id, input);
      res.status(201).json({ members });
    } catch (err) {
      next(err);
    }
  }

  public static updateMemberRole(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = UpdateWorkspaceMemberSchema.parse(req.body);
      const wsService = new WorkspaceService(getDb());
      const members = wsService.updateMemberRole(
        req.params.workspaceId,
        req.user!.id,
        req.params.userId,
        input.role
      );
      res.status(200).json({ members });
    } catch (err) {
      next(err);
    }
  }

  public static removeMember(req: Request, res: Response, next: NextFunction): void {
    try {
      const wsService = new WorkspaceService(getDb());
      const members = wsService.removeMember(
        req.params.workspaceId,
        req.user!.id,
        req.params.userId
      );
      res.status(200).json({ members });
    } catch (err) {
      next(err);
    }
  }

  // Projects
  public static listProjects(req: Request, res: Response, next: NextFunction): void {
    try {
      const projService = new ProjectService(getDb());
      const projects = projService.listProjects(req.params.workspaceId, req.user!.id, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        tag: typeof req.query.tag === 'string' ? req.query.tag : undefined,
      });
      res.status(200).json({ projects });
    } catch (err) {
      next(err);
    }
  }

  public static getProjectDetails(req: Request, res: Response, next: NextFunction): void {
    try {
      const projService = new ProjectService(getDb());
      const details = projService.getProjectDetails(
        req.params.workspaceId,
        req.params.projectId,
        req.user!.id
      );
      res.status(200).json(details);
    } catch (err) {
      next(err);
    }
  }

  public static createProject(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateProjectSchema.parse(req.body);
      const projService = new ProjectService(getDb());
      const project = projService.createProject(req.params.workspaceId, req.user!.id, input);
      res.status(201).json({ project });
    } catch (err) {
      next(err);
    }
  }

  public static updateProject(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = UpdateProjectSchema.parse(req.body);
      const projService = new ProjectService(getDb());
      const project = projService.updateProject(
        req.params.workspaceId,
        req.params.projectId,
        req.user!.id,
        input
      );
      res.status(200).json({ project });
    } catch (err) {
      next(err);
    }
  }

  public static deleteProject(req: Request, res: Response, next: NextFunction): void {
    try {
      const projService = new ProjectService(getDb());
      projService.deleteProject(req.params.workspaceId, req.params.projectId, req.user!.id);
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }

  // Agents & API Keys
  public static listAgents(req: Request, res: Response, next: NextFunction): void {
    try {
      const agentService = new AgentService(getDb());
      const agents = agentService.listAgents(req.params.workspaceId, req.user!.id, {
        projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      res.status(200).json({ agents });
    } catch (err) {
      next(err);
    }
  }

  public static getAgentDetails(req: Request, res: Response, next: NextFunction): void {
    try {
      const agentService = new AgentService(getDb());
      const details = agentService.getAgentDetails(
        req.params.workspaceId,
        req.params.agentId,
        req.user!.id
      );
      res.status(200).json(details);
    } catch (err) {
      next(err);
    }
  }

  public static createAgent(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateAgentSchema.parse(req.body);
      const agentService = new AgentService(getDb());
      const result = agentService.createAgentFromWorkspace(
        req.params.workspaceId,
        req.user!.id,
        input
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  public static updateAgent(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = UpdateAgentSchema.parse(req.body);
      const agentService = new AgentService(getDb());
      const agent = agentService.updateAgent(
        req.params.workspaceId,
        req.params.agentId,
        req.user!.id,
        input
      );
      res.status(200).json({ agent });
    } catch (err) {
      next(err);
    }
  }

  public static deleteAgent(req: Request, res: Response, next: NextFunction): void {
    try {
      const agentService = new AgentService(getDb());
      agentService.deleteAgent(req.params.workspaceId, req.params.agentId, req.user!.id);
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }

  public static listApiKeys(req: Request, res: Response, next: NextFunction): void {
    try {
      const agentService = new AgentService(getDb());
      const apiKeys = agentService.listApiKeys(req.params.workspaceId, req.user!.id);
      res.status(200).json({ apiKeys });
    } catch (err) {
      next(err);
    }
  }

  public static createApiKey(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateAgentApiKeySchema.parse(req.body);
      const agentService = new AgentService(getDb());
      const result = agentService.createApiKey(req.params.workspaceId, req.user!.id, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  public static revokeApiKey(req: Request, res: Response, next: NextFunction): void {
    try {
      const agentService = new AgentService(getDb());
      agentService.revokeApiKey(req.params.workspaceId, req.params.keyId, req.user!.id);
      res.status(200).json({ revoked: true });
    } catch (err) {
      next(err);
    }
  }

  // Tasks
  public static listTasks(req: Request, res: Response, next: NextFunction): void {
    try {
      const taskService = new TaskService(getDb());
      const tasks = taskService.listTasks(
        req.params.workspaceId,
        { userId: req.user!.id },
        {
          projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
          assignedAgentId:
            typeof req.query.assignedAgentId === 'string'
              ? req.query.assignedAgentId
              : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
          includeArchived: req.query.includeArchived === 'true',
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        }
      );
      res.status(200).json({ tasks });
    } catch (err) {
      next(err);
    }
  }

  public static getTask(req: Request, res: Response, next: NextFunction): void {
    try {
      const taskService = new TaskService(getDb());
      const result = taskService.getTaskWithContext(
        req.params.workspaceId,
        req.params.taskId,
        { userId: req.user!.id }
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  public static createTask(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateTaskSchema.parse(req.body);
      const taskService = new TaskService(getDb());
      const task = taskService.createTask(
        req.params.workspaceId,
        { userId: req.user!.id },
        input
      );
      res.status(201).json({ task });
    } catch (err) {
      next(err);
    }
  }

  public static updateTask(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = UpdateTaskSchema.parse(req.body);
      const taskService = new TaskService(getDb());
      const task = taskService.updateTask(
        req.params.workspaceId,
        req.params.taskId,
        { userId: req.user!.id },
        input
      );
      res.status(200).json({ task });
    } catch (err) {
      next(err);
    }
  }

  public static transitionTaskStatus(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = TaskStatusTransitionSchema.parse(req.body);
      const taskService = new TaskService(getDb());
      const task = taskService.transitionStatus(
        req.params.workspaceId,
        req.params.taskId,
        { userId: req.user!.id },
        input.status,
        input.note
      );
      res.status(200).json({ task });
    } catch (err) {
      next(err);
    }
  }

  public static claimTask(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = TaskClaimSchema.parse(req.body);
      if (!input.agentId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'agentId is required when assigning/claiming from the workspace UI.');
      }
      const taskService = new TaskService(getDb());
      const task = taskService.claimTask(
        req.params.workspaceId,
        req.params.taskId,
        input.agentId,
        {
          role: input.role,
          startImmediately: input.startImmediately,
          actorUserId: req.user!.id,
        }
      );
      res.status(200).json({ task });
    } catch (err) {
      next(err);
    }
  }

  public static deleteTask(req: Request, res: Response, next: NextFunction): void {
    try {
      const taskService = new TaskService(getDb());
      taskService.deleteTask(req.params.workspaceId, req.params.taskId, req.user!.id);
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }

  public static addTaskComment(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateTaskCommentSchema.parse(req.body);
      const taskService = new TaskService(getDb());
      const comment = taskService.addComment(
        req.params.workspaceId,
        req.params.taskId,
        { userId: req.user!.id },
        input.content
      );
      res.status(201).json({ comment });
    } catch (err) {
      next(err);
    }
  }

  // File Claims
  public static listFileClaims(req: Request, res: Response, next: NextFunction): void {
    try {
      const claimService = new FileClaimService(getDb());
      const claims = claimService.listClaims(
        req.params.workspaceId,
        { userId: req.user!.id },
        {
          projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
          agentId: typeof req.query.agentId === 'string' ? req.query.agentId : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : 'all',
        }
      );
      res.status(200).json({ claims });
    } catch (err) {
      next(err);
    }
  }

  public static createFileClaim(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateFileClaimSchema.parse(req.body);
      if (!input.agentId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'agentId is required to create a file claim.');
      }
      const claimService = new FileClaimService(getDb());
      const result = claimService.claimFile(req.params.workspaceId, input.agentId, {
        ...input,
        actorUserId: req.user!.id,
      });
      res.status(result.renewed ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  }

  public static renewFileClaim(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = RenewFileClaimSchema.parse(req.body || {});
      const claimService = new FileClaimService(getDb());
      const claim = claimService.renewClaim(
        req.params.workspaceId,
        req.params.claimId,
        { userId: req.user!.id },
        input.leaseSeconds
      );
      res.status(200).json({ renewed: true, claim });
    } catch (err) {
      next(err);
    }
  }

  public static releaseFileClaim(req: Request, res: Response, next: NextFunction): void {
    try {
      const claimService = new FileClaimService(getDb());
      const claim = claimService.releaseClaim(req.params.workspaceId, req.params.claimId, {
        userId: req.user!.id,
      });
      res.status(200).json({ released: true, claim });
    } catch (err) {
      next(err);
    }
  }

  // Messages
  public static listMessages(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const messages = coordService.listMessages(
        req.params.workspaceId,
        { userId: req.user!.id },
        {
          projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
          taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined,
          agentId: typeof req.query.agentId === 'string' ? req.query.agentId : undefined,
          messageType:
            typeof req.query.messageType === 'string' ? req.query.messageType : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          unreadOnly: req.query.unreadOnly === 'true',
        }
      );
      res.status(200).json({ messages });
    } catch (err) {
      next(err);
    }
  }

  public static sendMessage(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateMessageSchema.parse(req.body);
      const coordService = new CoordinationService(getDb());
      const message = coordService.sendMessage(
        req.params.workspaceId,
        { userId: req.user!.id },
        input
      );
      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  }

  public static markMessageRead(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const message = coordService.markMessageRead(
        req.params.workspaceId,
        req.params.messageId,
        { userId: req.user!.id }
      );
      res.status(200).json({ message });
    } catch (err) {
      next(err);
    }
  }

  public static markAllMessagesRead(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const updatedCount = coordService.markAllMessagesRead(req.params.workspaceId, {
        userId: req.user!.id,
      });
      res.status(200).json({ updatedCount });
    } catch (err) {
      next(err);
    }
  }

  // Handoffs
  public static listHandoffs(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const handoffs = coordService.listHandoffs(
        req.params.workspaceId,
        { userId: req.user!.id },
        {
          projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
          taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined,
          agentId: typeof req.query.agentId === 'string' ? req.query.agentId : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
        }
      );
      res.status(200).json({ handoffs });
    } catch (err) {
      next(err);
    }
  }

  public static getHandoff(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const handoff = coordService.getHandoffById(
        req.params.workspaceId,
        req.params.handoffId,
        { userId: req.user!.id }
      );
      res.status(200).json({ handoff });
    } catch (err) {
      next(err);
    }
  }

  public static createHandoff(req: Request, res: Response, next: NextFunction): void {
    try {
      const fromAgentId = req.body?.fromAgentId;
      if (!fromAgentId || typeof fromAgentId !== 'string') {
        throw new AppError(400, 'VALIDATION_ERROR', 'fromAgentId is required to submit a handoff.');
      }
      const input = CreateHandoffSchema.parse(req.body);
      const coordService = new CoordinationService(getDb());
      const handoff = coordService.createHandoff(
        req.params.workspaceId,
        req.params.taskId,
        fromAgentId,
        { ...input, actorUserId: req.user!.id }
      );
      res.status(201).json({ handoff });
    } catch (err) {
      next(err);
    }
  }

  public static acknowledgeHandoff(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const handoff = coordService.acknowledgeHandoff(
        req.params.workspaceId,
        req.params.handoffId,
        {
          userId: req.user!.id,
          agentId: typeof req.body?.agentId === 'string' ? req.body.agentId : undefined,
        }
      );
      res.status(200).json({ handoff });
    } catch (err) {
      next(err);
    }
  }

  // Activity & Notifications
  public static listActivity(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const events = coordService.listActivityEvents(
        req.params.workspaceId,
        { userId: req.user!.id },
        {
          projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
          taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined,
          agentId: typeof req.query.agentId === 'string' ? req.query.agentId : undefined,
          eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
          fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
          toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
          limit: Number(req.query.limit) || 150,
        }
      );
      res.status(200).json({ events });
    } catch (err) {
      next(err);
    }
  }

  public static listNotifications(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      const notifications = coordService.listNotifications(
        req.params.workspaceId,
        { userId: req.user!.id },
        req.query.unreadOnly === 'true'
      );
      res.status(200).json({ notifications });
    } catch (err) {
      next(err);
    }
  }

  public static markNotificationRead(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      coordService.markNotificationRead(req.params.workspaceId, req.params.notificationId, {
        userId: req.user!.id,
      });
      res.status(200).json({ read: true });
    } catch (err) {
      next(err);
    }
  }

  public static markAllNotificationsRead(req: Request, res: Response, next: NextFunction): void {
    try {
      const coordService = new CoordinationService(getDb());
      coordService.markAllNotificationsRead(req.params.workspaceId, {
        userId: req.user!.id,
      });
      res.status(200).json({ readAll: true });
    } catch (err) {
      next(err);
    }
  }
}
