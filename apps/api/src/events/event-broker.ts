import { Response } from 'express';

export interface RealtimeEvent {
  id: string;
  seq: number;
  workspaceId: string;
  projectId?: string | null;
  taskId?: string | null;
  agentId?: string | null;
  targetAgentId?: string | null;
  targetUserId?: string | null;
  type: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

interface SseClient {
  clientId: string;
  workspaceId: string;
  userId?: string;
  agentId?: string;
  res: Response;
}

class EventBroker {
  private clients = new Map<string, SseClient>();
  private recentEvents: RealtimeEvent[] = [];
  private sequenceCounter = 1;
  private readonly maxBufferSize = 500;

  public addClient(client: SseClient, lastEventId?: number): () => void {
    this.clients.set(client.clientId, client);

    // Send initial connected event
    this.writeSse(client.res, 'connected', String(this.sequenceCounter), {
      clientId: client.clientId,
      workspaceId: client.workspaceId,
      timestamp: new Date().toISOString(),
    });

    // Replay missed events if lastEventId is provided
    if (typeof lastEventId === 'number' && !Number.isNaN(lastEventId)) {
      const missed = this.recentEvents.filter(
        (ev) => ev.workspaceId === client.workspaceId && ev.seq > lastEventId
      );
      for (const ev of missed) {
        this.writeSse(client.res, ev.type, String(ev.seq), ev);
      }
    }

    const heartbeatTimer = setInterval(() => {
      try {
        client.res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        this.removeClient(client.clientId);
      }
    }, 15000);
    heartbeatTimer.unref?.();

    return () => {
      clearInterval(heartbeatTimer);
      this.removeClient(client.clientId);
    };
  }

  public removeClient(clientId: string): void {
    this.clients.delete(clientId);
  }

  public publish(event: Omit<RealtimeEvent, 'seq' | 'timestamp'>): RealtimeEvent {
    const seq = this.sequenceCounter++;
    const fullEvent: RealtimeEvent = {
      ...event,
      seq,
      timestamp: new Date().toISOString(),
    };

    this.recentEvents.push(fullEvent);
    if (this.recentEvents.length > this.maxBufferSize) {
      this.recentEvents.shift();
    }

    for (const [clientId, client] of this.clients.entries()) {
      if (client.workspaceId !== fullEvent.workspaceId) {
        continue;
      }
      // If event is targeted specifically at another user/agent notification, filter if needed
      if (fullEvent.targetUserId && client.userId && client.userId !== fullEvent.targetUserId) {
        continue;
      }
      try {
        this.writeSse(client.res, fullEvent.type, String(fullEvent.seq), fullEvent);
        // Also emit a generic 'devrelay_event' frame so standard EventSource.onmessage listeners receive all events effortlessly
        this.writeSse(client.res, 'message', String(fullEvent.seq), fullEvent);
      } catch {
        this.removeClient(clientId);
      }
    }

    return fullEvent;
  }

  private writeSse(res: Response, eventName: string, id: string, data: unknown): void {
    res.write(`id: ${id}\n`);
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  public getConnectedClientCount(workspaceId?: string): number {
    if (!workspaceId) return this.clients.size;
    let count = 0;
    for (const client of this.clients.values()) {
      if (client.workspaceId === workspaceId) count++;
    }
    return count;
  }
}

export const eventBroker = new EventBroker();
