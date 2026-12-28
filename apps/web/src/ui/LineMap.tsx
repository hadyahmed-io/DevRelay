import { useState } from 'react';
import { Link } from 'react-router-dom';
import { clock, day, fullTime, RUN_LABEL, useNow, runName } from '../lib/format';
import { ActivityEvent, Agent, Handoff, Run } from '../lib/types';
import { Tabs } from './controls';
import { Bullet, lineOf } from './marks';

type Span = '1' | '24' | '168';
const ROW = 58;

/**
 * One line per agent over time. Runs are thick stretches, events are stops, and a handoff is a
 * connection from one agent's line to the next.
 */
export function LineMap({ agents, runs, handoffs, events }: { agents: Agent[]; runs: Run[]; handoffs: Handoff[]; events: ActivityEvent[] }) {
  const now = useNow();
  const [chosen, setSpan] = useState<Span | null>(null);
  // Until someone chooses, show the shortest time that has something to look at.
  const recent = (hours: number) => events.filter((event) => event.agentId && now - Date.parse(event.createdAt) < hours * 3_600_000).length;
  const span = chosen ?? (recent(1) >= 6 ? '1' : recent(24) >= 1 || !recent(168) ? '24' : '168');
  const end = now;
  const start = end - Number(span) * 3_600_000;
  const x = (iso: string) => ((Date.parse(iso) - start) / (end - start)) * 100;
  const inside = (iso: string) => Date.parse(iso) >= start && Date.parse(iso) <= end;
  const rowOf = new Map(agents.map((agent, index) => [agent.id, index]));
  const ticks = [0, 25, 50, 75].map((at) => ({ at, time: start + ((end - start) * at) / 100 }));
  const links = handoffs.filter((handoff) => handoff.toAgentId && inside(handoff.createdAt) && rowOf.has(handoff.fromAgentId) && rowOf.has(handoff.toAgentId));

  return (
    <div className="map">
      <div className="map-tools">
        <Tabs label="Time shown" value={span} onChange={setSpan} options={[['1', 'Last hour'], ['24', 'Last day'], ['168', 'Last week']]} />
        <ul className="map-key">
          <li><span className="key-stop" />Activity</li><li><span className="key-run" />Run</li><li><span className="key-link" />Handoff</li>
        </ul>
      </div>
      <div className="map-body">
        <div className="map-names">
          {agents.map((agent) => (
            <Link key={agent.id} to={`/agents/${agent.id}`} style={{ height: ROW }}>
              <Bullet id={agent.id} name={agent.displayName} />
              <span><strong>{agent.displayName}</strong><span className="muted">{agent.status === 'Working' && agent.currentTaskTitle ? agent.currentTaskTitle : agent.status}</span></span>
            </Link>
          ))}
        </div>
        <div className="map-lines">
          {agents.map((agent) => {
            const mine = events.filter((event) => event.agentId === agent.id && inside(event.createdAt) && !event.eventType.startsWith('handoff.'));
            return (
              <div key={agent.id} className={`map-row line-${lineOf(agent.id, agents)}${agent.status === 'Offline' ? ' map-off' : ''}`} style={{ height: ROW }}>
                <span className="map-track" />
                {mine.map((event) => (
                  <span key={event.id} className="map-stop" style={{ left: `${x(event.createdAt)}%` }} title={`${event.title}, ${fullTime(event.createdAt)}`} />
                ))}
                {runs.filter((run) => run.agentId === agent.id && (!run.completedAt || Date.parse(run.completedAt) >= start)).map((run) => {
                  const from = Math.max(0, x(run.startedAt));
                  const label = `Run: ${runName(run)}, ${RUN_LABEL[run.status]}`;
                  return <Link key={run.id} className="map-run" to={`/runs/${run.id}`} aria-label={label} title={label} style={{ left: `min(calc(100% - 24px), ${from}%)`, width: `${(run.completedAt ? x(run.completedAt) : 100) - from}%` }} />;
                })}
              </div>
            );
          })}
          {links.map((handoff) => {
            const from = rowOf.get(handoff.fromAgentId)!;
            const to = rowOf.get(handoff.toAgentId!)!;
            const label = `Handoff from ${handoff.fromAgentName} to ${handoff.toAgentName}: ${handoff.taskTitle}`;
            return (
              <Link key={handoff.id} className={`map-link${handoff.status === 'pending' ? ' map-waiting' : ''}`} to={`/handoffs/${handoff.id}`} aria-label={label} title={label}
                style={{ left: `${x(handoff.createdAt)}%`, top: Math.min(from, to) * ROW + ROW / 2 - 9, height: Math.abs(from - to) * ROW + 18 }} />
            );
          })}
        </div>
        <div className="map-times">
          {ticks.map(({ at, time }) => <span key={at} style={{ left: `${at}%` }}>{span === '168' ? day(time) : clock(time)}</span>)}
          <span className="map-now">Now</span>
        </div>
      </div>
    </div>
  );
}
