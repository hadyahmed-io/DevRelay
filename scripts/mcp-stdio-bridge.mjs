#!/usr/bin/env node
// Lets MCP clients that only speak stdio use a running DevRelay server.
// Needs DEVRELAY_AGENT_API_KEY; DEVRELAY_API_URL defaults to http://127.0.0.1:3001.
import readline from 'node:readline';

const url = `${(process.env.DEVRELAY_API_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '')}/api/mcp`;
const key = process.env.DEVRELAY_AGENT_API_KEY || '';

async function forward(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } };
  }
  let problem;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: line,
    });
    if (res.status === 202) return null;
    const body = await res.json();
    if (res.ok) return body;
    problem = body?.error?.message ?? `DevRelay answered ${res.status}.`;
  } catch {
    problem = `DevRelay is not running at ${url}.`;
  }
  // Notifications have no id and must not be answered, not even with an error.
  return message?.id === undefined ? null : { jsonrpc: '2.0', id: message.id, error: { code: -32000, message: problem } };
}

// One at a time, so answers keep the order of the questions.
for await (const line of readline.createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const reply = await forward(line);
  if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
}
