import { Router } from 'express';
import { getDb } from '../db/database';
import { requireAgentKey, requireRegisteredAgent } from '../auth/auth-middleware';
import { AgentService } from '../services/agent-service';
import { TaskService } from '../services/task-service';
import { FileClaimService } from '../services/file-claim-service';
import { CoordinationService } from '../services/coordination-service';
import { mapAgentRow } from '../repositories/agent-repository';
import {
  AgentHeartbeatSchema,
  AgentSelfRegisterSchema,
  CreateFileClaimSchema,
  CreateHandoffSchema,
  CreateMessageSchema,
  RenewFileClaimSchema,
  TaskClaimSchema,
  TaskStatusTransitionSchema,
} from '../validation/schemas';
import { eventBroker } from '../events/event-broker';
import { newId } from '../utils/crypto';

export const agentApiRouter = Router();

// POST /api/agent/register
agentApiRouter.post('/register', requireAgentKey, (req, res, next) => {
  try {
    const input = AgentSelfRegisterSchema.parse(req.body);
    const agentService = new AgentService(getDb());
    const agent = agentService.registerExternalAgent(req.agentKey!, input);
    res.status(200).json({ agent });
  } catch (err) {
    next(err);
  }
});

// POST /api/agent/heartbeat
agentApiRouter.post('/heartbeat', requireRegisteredAgent, (req, res, next) => {
  try {
    const input = AgentHeartbeatSchema.parse(req.body || {});
    const agentService = new AgentService(getDb());
    const agent = agentService.recordHeartbeat(req.agent!, input);
    res.status(200).json({ agent, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

// GET /api/agent/me
agentApiRouter.get('/me', requireRegisteredAgent, (req, res, next) => {
  try {
    const agent = mapAgentRow(req.agent!);
    res.status(200).json({ agent });
  } catch (err) {
    next(err);
  }
});

// GET /api/agent/tasks
agentApiRouter.get('/tasks', requireRegisteredAgent, (req, res, next) => {
  try {
    const taskService = new TaskService(getDb());
    const assignedToMe = req.query.assignedToMe === 'true';
    const tasks = taskService.listTasks(
      req.agent!.workspace_id,
      { agentId: req.agent!.id },
      {
        projectId:
          typeof req.query.projectId === 'string'
            ? req.query.projectId
            : req.agent!.project_id ?? undefined,
        assignedAgentId: assignedToMe ? req.agent!.id : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
      }
    );
    res.status(200).json({ tasks });
  } catch (err) {
    next(err);
  }
});

// POST /api/agent/tasks/:taskId/claim
agentApiRouter.post('/tasks/:taskId/claim', requireRegisteredAgent, (req, res, next) => {
  try {
    const input = TaskClaimSchema.parse(req.body || {});
    const taskService = new TaskService(getDb());
    const task = taskService.claimTask(req.agent!.workspace_id, req.params.taskId, req.agent!.id, {
      role: input.role,
      startImmediately: input.startImmediately,
    });
    res.status(200).json({ task });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/agent/tasks/:taskId/status
agentApiRouter.patch('/tasks/:taskId/status', requireRegisteredAgent, (req, res, next) => {
  try {
    const input = TaskStatusTransitionSchema.parse(req.body);
    const taskService = new TaskService(getDb());
    const task = taskService.transitionStatus(
      req.agent!.workspace_id,
      req.params.taskId,
      { agentId: req.agent!.id },
      input.status,
      input.note
    );
    res.status(200).json({ task });
  } catch (err) {
    next(err);
  }
});

// GET /api/agent/tasks/:taskId/context
agentApiRouter.get('/tasks/:taskId/context', requireRegisteredAgent, (req, res, next) => {
  try {
    const taskService = new TaskService(getDb());
    const context = taskService.getTaskWithContext(req.agent!.workspace_id, req.params.taskId, {
      agentId: req.agent!.id,
    });
    res.status(200).json(context);
  } catch (err) {
    next(err);
  }
});

// POST /api/agent/tasks/:taskId/handoffs
agentApiRouter.post('/tasks/:taskId/handoffs', requireRegisteredAgent, (req, res, next) => {
  try {
    const input = CreateHandoffSchema.parse(req.body);
    const coordService = new CoordinationService(getDb());
    const handoff = coordService.createHandoff(
      req.agent!.workspace_id,
      req.params.taskId,
      req.agent!.id,
      input
    );
    res.status(201).json({ handoff });
  } catch (err) {
    next(err);
  }
});

// POST /api/agent/handoffs/:handoffId/acknowledge
agentApiRouter.post('/handoffs/:handoffId/acknowledge', requireRegisteredAgent, (req, res, next) => {
  try {
    const coordService = new CoordinationService(getDb());
    const handoff = coordService.acknowledgeHandoff(
      req.agent!.workspace_id,
      req.params.handoffId,
      { agentId: req.agent!.id }
    );
    res.status(200).json({ handoff });
  } catch (err) {
    next(err);
  }
});

// GET /api/agent/messages
agentApiRouter.get('/messages', requireRegisteredAgent, (req, res, next) => {
  try {
    const coordService = new CoordinationService(getDb());
    const messages = coordService.listMessages(
      req.agent!.workspace_id,
      { agentId: req.agent!.id },
      {
        projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined,
        agentId: req.query.allWorkspace === 'true' ? undefined : req.agent!.id,
        unreadOnly: req.query.unreadOnly === 'true',
      }
    );
    res.status(200).json({ messages });
  } catch (err) {
    next(err);
  }
});

// POST /api/agent/messages
agentApiRouter.post('/messages', requireRegisteredAgent, (req, res, next) => {
  try {
    const input = CreateMessageSchema.parse(req.body);
    const coordService = new CoordinationService(getDb());
    const message = coordService.sendMessage(
      req.agent!.workspace_id,
      { agentId: req.agent!.id },
      input
    );
    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
});

// POST /api/agent/file-claims
agentApiRouter.post('/file-claims', requireRegisteredAgent, (req, res, next) => {
  try {
    const input = CreateFileClaimSchema.parse(req.body);
    const claimService = new FileClaimService(getDb());
    const result = claimService.claimFile(req.agent!.workspace_id, req.agent!.id, input);
    res.status(result.renewed ? 200 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/agent/file-claims
agentApiRouter.get('/file-claims', requireRegisteredAgent, (req, res, next) => {
  try {
    const claimService = new FileClaimService(getDb());
    const claims = claimService.listClaims(
      req.agent!.workspace_id,
      { agentId: req.agent!.id },
      {
        projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        agentId: req.query.mine === 'true' ? req.agent!.id : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : 'active',
      }
    );
    res.status(200).json({ claims });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/agent/file-claims/:claimId
agentApiRouter.delete('/file-claims/:claimId', requireRegisteredAgent, (req, res, next) => {
  try {
    const claimService = new FileClaimService(getDb());
    const claim = claimService.releaseClaim(req.agent!.workspace_id, req.params.claimId, {
      agentId: req.agent!.id,
    });
    res.status(200).json({ released: true, claim });
  } catch (err) {
    next(err);
  }
});

// POST /api/agent/file-claims/:claimId/renew
agentApiRouter.post('/file-claims/:claimId/renew', requireRegisteredAgent, (req, res, next) => {
  try {
    const input = RenewFileClaimSchema.parse(req.body || {});
    const claimService = new FileClaimService(getDb());
    const claim = claimService.renewClaim(
      req.agent!.workspace_id,
      req.params.claimId,
      { agentId: req.agent!.id },
      input.leaseSeconds
    );
    res.status(200).json({ renewed: true, claim });
  } catch (err) {
    next(err);
  }
});

// GET /api/agent/events (SSE stream for external agents)
agentApiRouter.get('/events', requireRegisteredAgent, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const lastEventIdHeader = req.headers['last-event-id'] || req.query.lastEventId;
  const lastEventId = lastEventIdHeader ? Number(lastEventIdHeader) : undefined;

  const cleanup = eventBroker.addClient(
    {
      clientId: newId('sse_agt'),
      workspaceId: req.agent!.workspace_id,
      agentId: req.agent!.id,
      res,
    },
    lastEventId
  );

  req.on('close', () => {
    cleanup();
  });
});
