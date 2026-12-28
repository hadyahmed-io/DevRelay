// Stands in for the Antigravity and Codex CLIs in tests. It never contacts a service.
// Words such as FAKE:write in the prompt choose what it does.
import fs from 'node:fs';

const args = process.argv.slice(2);
const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

if (args[0] === '--version') console.log('9.9.9');
else if (args[0] === 'models') console.log('fake-model');
else if (args[0] === 'mcp') console.log('');
else if (args.includes('--help')) console.log('  --print\n  --output-format\n  --json\n  --sandbox');
else if (args[0] === 'login') console.log('Logged in');
else if (args[0] === 'doctor') console.log('{}');
else {
  const codex = args[0] === 'exec';
  const prompt = codex ? fs.readFileSync(0, 'utf8') : args[args.indexOf('-p') + 1];
  if (codex) say({ type: 'thread.started', thread_id: 't1' });
  else say({ event: 'init', init: { model: 'fake-model' } });

  if (prompt.includes('FAKE:env')) fs.writeFileSync('env.json', JSON.stringify(process.env));
  if (prompt.includes('FAKE:write')) fs.writeFileSync('made.txt', 'made by the fake CLI');
  if (codex && !/FAKE:(idle|denied)/.test(prompt)) say({ type: 'item.completed', item: { type: 'command_execution', command: 'look', exit_code: 0, status: 'completed' } });
  if (prompt.includes('FAKE:flood')) for (let i = 0; i < 6000; i += 1) console.log(`line ${i}`);
  if (prompt.includes('FAKE:mcp')) {
    await fetch(`${process.env.DEVRELAY_API_URL}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DEVRELAY_AGENT_API_KEY}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_assigned_tasks', arguments: {} } }),
    })
      .then((res) => res.text())
      .then((body) => fs.writeFileSync('mcp.json', body));
  }
  if (prompt.includes('FAKE:fail')) {
    console.error('Error: the fake CLI was told to fail');
    process.exit(3);
  }
  if (prompt.includes('FAKE:denied')) {
    if (codex) {
      say({ type: 'item.completed', item: { type: 'command_execution', command: 'write', exit_code: null, status: 'failed' } });
      say({ type: 'item.completed', item: { type: 'agent_message', text: 'I could not create the file.' } });
    } else say({ event: 'result', result: { status: 'SUCCESS', response: '', denied_actions: [{ action: 'command', display_name: 'Bash' }] } });
    process.exit(0);
  }
  if (prompt.includes('FAKE:hang')) await new Promise((resolve) => setTimeout(resolve, 60_000));

  // The reply is written in two halves that split a multi-byte character.
  const reply = 'READY تم ✓';
  const line = Buffer.from(
    `${JSON.stringify(
      codex
        ? { type: 'item.completed', item: { type: 'agent_message', text: reply } }
        : { event: 'result', result: { status: 'DONE', response: reply } }
    )}\n`
  );
  const middle = line.indexOf(Buffer.from('ت')) + 1;
  process.stdout.write(line.subarray(0, middle));
  await new Promise((resolve) => setTimeout(resolve, 60));
  process.stdout.write(line.subarray(middle));
}
