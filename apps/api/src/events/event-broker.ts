import { randomUUID } from 'node:crypto';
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

const KEEPALIVE_MS = 15_000;
const MAX_BUFFERED_EVENTS = 500;

/**
 * Pushes changes to open pages and agents over Server-Sent Events.
 *
 * Browsers receive unnamed frames, which EventSource delivers to `onmessage`; the event's own
 * type is in the data. Agents receive frames named after the type. Every event is sent once.
 */
export class EventBroker {
  private readonly clients = new Map<string, SseClient>();
  private readonly recentEvents: RealtimeEvent[] = [];
  /** Changes on every start, so an id from an earlier run is recognised as out of date. */
  private readonly epoch = randomUUID().slice(0, 8);
  private seq = 0;

  public addClient(client: SseClient, lastEventId?: string): () => void {
    this.clients.set(client.clientId, client);

    const missed = this.eventsSince(client, lastEventId);
    this.write(client.res, 'connected', lastEventId && missed ? lastEventId : this.idFor(this.seq), {
      clientId: client.clientId,
      workspaceId: client.workspaceId,
      timestamp: new Date().toISOString(),
      /** True when events were missed that can no longer be replayed: reload everything. */
      resync: Boolean(lastEventId) && missed === null,
    });
    for (const event of missed ?? []) this.send(client, event);

    const keepalive = setInterval(() => {
      try {
        client.res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        this.removeClient(client.clientId);
      }
    }, KEEPALIVE_MS);
    keepalive.unref?.();

    return () => {
      clearInterval(keepalive);
      this.removeClient(client.clientId);
    };
  }

  public removeClient(clientId: string): void {
    this.clients.delete(clientId);
  }

  /** Ends every open stream so the HTTP server can close. */
  public closeAll(): void {
    for (const client of this.clients.values()) client.res.end();
    this.clients.clear();
  }

  /** Transient events (live process output) are not kept for replay. */
  public publish(
    event: Omit<RealtimeEvent, 'seq' | 'timestamp'>,
    options: { transient?: boolean } = {}
  ): RealtimeEvent {
    const full: RealtimeEvent = {
      ...event,
      seq: options.transient ? this.seq : ++this.seq,
      timestamp: new Date().toISOString(),
    };
    if (!options.transient) {
      this.recentEvents.push(full);
      if (this.recentEvents.length > MAX_BUFFERED_EVENTS) this.recentEvents.shift();
    }
    for (const client of this.clients.values()) {
      if (!this.isFor(client, full)) continue;
      try {
        this.send(client, full);
      } catch {
        this.removeClient(client.clientId);
      }
    }
    return full;
  }

  public getConnectedClientCount(workspaceId?: string): number {
    if (!workspaceId) return this.clients.size;
    return [...this.clients.values()].filter((client) => client.workspaceId === workspaceId).length;
  }

  private isFor(client: SseClient, event: RealtimeEvent): boolean {
    if (client.workspaceId !== event.workspaceId) return false;
    if (event.targetUserId) return client.userId === event.targetUserId;
    if (event.targetAgentId) return client.agentId === event.targetAgentId;
    return true;
  }

  private eventsSince(client: SseClient, lastEventId?: string): RealtimeEvent[] | null {
    if (!lastEventId) return [];
    const [epoch, rawSeq] = lastEventId.split('.');
    const seq = Number(rawSeq);
    if (epoch !== this.epoch || !Number.isInteger(seq) || seq > this.seq) return null;
    const oldest = this.recentEvents[0]?.seq ?? this.seq + 1;
    if (seq < oldest - 1) return null;
    return this.recentEvents.filter((event) => event.seq > seq && this.isFor(client, event));
  }

  private idFor(seq: number): string {
    return `${this.epoch}.${seq}`;
  }

  private send(client: SseClient, event: RealtimeEvent): void {
    this.write(client.res, client.agentId ? event.type : null, this.idFor(event.seq), event);
  }

  private write(res: Response, name: string | null, id: string, data: unknown): void {
    res.write(`id: ${id}\n${name ? `event: ${name}\n` : ''}data: ${JSON.stringify(data)}\n\n`);
  }
}

export const eventBroker = new EventBroker();

export function openEventStream(res: Response): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
}
