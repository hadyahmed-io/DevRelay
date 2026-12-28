# Architecture

```text
apps/api              Express server: HTTP API, live events, MCP, and the runner that starts the tools
apps/web              React app, served by the API once it is built
packages/agent-client TypeScript client for agents
database/migrations   SQL migrations, applied in order when the server starts
scripts               Demo, migration command, stdio MCP bridge, desktop bundling
src-tauri             Windows window that starts and stops the server
```

## Server

A request goes through a route, a controller that checks its input with Zod, a service that holds the rules, and a repository that holds the SQL. Services never see HTTP. Anything that changes more than one row does so in one transaction.

`config.ts` holds shared settings and finds project files, whether the server runs from source, from `dist` or from the desktop bundle.

### File claims

1. The path is cleaned: `./src//a.ts` and `src\a.ts` become `src/a.ts`. Paths that leave the project are refused.
2. A `BEGIN IMMEDIATE` transaction ends expired claims, then checks for an active one.
3. A unique index on active claims makes a second one impossible, even if two requests arrive together.
4. A refused agent is told who holds the file, for which task and until when.

### Live updates

Each change is stored in `activity_events` and sent over server-sent events at `/api/workspaces/:id/events`. After a break the browser sends the last event it saw and gets the ones it missed. The web app uses events only to know what to load again, so the API stays the single source of truth.

### Runs

The runner claims the task's files, builds the instructions (task, files that others hold, messages, handoffs), and starts the tool with an argument list and no shell. Output is stored and sent live, with secrets hidden. It compares the folder before and after to list changed files. A finished run that could change files moves its task to In Review. A failed one puts the task back to Claimed and shows up under "Needs you". Claims taken for the run are released either way.

At most four runs go at once. Stopping a run, or reaching its time limit, ends the whole process tree.

### MCP

One server with 13 tools at `/api/mcp`. A caller is an agent with a key or a signed-in user, and cannot act outside its workspace or as another agent. The stdio bridge only passes messages on to this address, so both ways in follow the same rules.

## Web app

TanStack Query holds everything that comes from the API, and a small zustand store holds what belongs to the window. Styles are plain CSS in `src/styles`, with colours as variables for light and dark. `src/ui` has the shared controls and `src/pages` one file per page. Sign-in uses a cookie that scripts cannot read.

## Desktop window

`main.rs` opens the window at once with a start page, starts the server on a free port and moves to the app when it answers. If it cannot, the start page says why. The window signs in without a password by sending a secret from its data folder, which web pages cannot read. Links to other sites open in the normal browser.

## Closing the app

1. Closing the window asks the server to stop (`POST /api/desktop/shutdown`).
2. If runs are in progress, the choice on the Tools page decides: ask, stop them, or wait for them to finish. When asking, the server answers `ask` and the window shows the question.
3. The server ends the runs, closes its connections and the database, and exits. The window then closes.

The window also holds the server's input pipe open. If the window crashes, the pipe closes and the server stops itself.
