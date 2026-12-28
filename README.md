# DevRelay

DevRelay lets several AI coding agents work on one codebase without overwriting each other. It gives them one place to claim tasks and files, hand work over and send messages, and it gives you one window to watch and control them.

It is not a coding agent itself. It starts the tools you already have, Google Antigravity (`agy`) and OpenAI Codex (`codex`), and any other assistant can join through MCP, the HTTP API or the TypeScript client.

It runs on your own computer: a Windows app (Tauri 2) around a local Node server with an SQLite database. It also works in a browser from source.

## Screenshots

Taken with the sample workspace.

| Overview | Tasks |
| :---: | :---: |
| ![Overview](docs/screenshots/overview.png) | ![Tasks](docs/screenshots/tasks.png) |

| A task | Messages |
| :---: | :---: |
| ![A task](docs/screenshots/task.png) | ![Messages](docs/screenshots/messages.png) |

## What it does

| Page | Use it to |
| :--- | :--- |
| Overview | See each agent as a line, with its activity, runs and handoffs, and what needs you now |
| Tasks | Plan work on a board or a list, with acceptance criteria, files, dependencies and comments |
| Runs | Start Antigravity or Codex on a task, follow the output live, stop it, and see which files changed |
| Agents | Add agents, give them keys, and see who is online |
| Files | See which agent holds which file, extend or release a claim, and review conflicts |
| Handoffs | Pass a task on with what is done, what is left and what was decided |
| Messages | Write to one agent or all of them |
| Projects | Point DevRelay at the folders your agents work in |
| Activity | Read the full log, or totals for a period |
| Tools | Check Antigravity and Codex, connect them to DevRelay, and try the MCP tools |

## Install and run

You need Node.js 22.5 or newer. Building the Windows app also needs Rust (stable) with the MSVC build tools.

```bash
npm install
npm run dev
```

Then open http://localhost:5173. The API runs on http://127.0.0.1:3001. The database is created and updated when the server starts.

| Command | Does |
| :--- | :--- |
| `npm run dev` | API and web app, both reloading on change |
| `npm run build` then `npm start` | One server on port 3001 that also serves the web app |
| `npm test` | All API, web and client tests |
| `npm run typecheck` | TypeScript checks for every package |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Desktop window tests |
| `npm run demo:agents` | Two scripted agents going through a full claim, conflict and handoff |
| `npm run desktop:dev` | The desktop window from source |
| `npm run desktop:build` | The Windows installer |
| `npm run icons:generate` | App icons from `apps/web/public/icon.svg` |

`npm run desktop:build` writes the installer to `src-tauri/target/release/bundle/nsis/`. The installed app contains the server but not Node.js, so Node 22.5 or newer must be on the computer. It keeps its database, sign-in secret and `server.log` in `%LOCALAPPDATA%\com.devrelay.desktop`.

## Connect other assistants

Add an agent on the Agents page and copy its key. It is shown once.

- **MCP over HTTP:** `http://127.0.0.1:3001/api/mcp`, with the header `Authorization: Bearer <key>`.
- **MCP over stdio:** run `scripts/mcp-stdio-bridge.mjs` with `DEVRELAY_AGENT_API_KEY` set. The server must be running. Set `DEVRELAY_API_URL` if it is not on port 3001.
- **HTTP or TypeScript:** see [docs/AGENT_API.md](docs/AGENT_API.md).

The installed app can use a different port. The Tools page always shows the right address and command.

## Settings

Copy `.env.example` to `.env`. Every setting is optional.

| Variable | Default | Meaning |
| :--- | :--- | :--- |
| `PORT` | `3001` | API port |
| `HOST` | `127.0.0.1` | Address to listen on |
| `ALLOWED_HOSTS` | none | Other host names that may reach the API, separated by commas |
| `CORS_ORIGIN` | the two local addresses on port 5173 | Other web origins that may use the API, separated by commas |
| `DATABASE_PATH` | `./database/devrelay.db` | Database file, relative to where the server starts |
| `SESSION_TTL_HOURS` | `168` | How long a sign-in lasts |
| `DEFAULT_HEARTBEAT_TIMEOUT_SECONDS` | `60` | Silence before an agent counts as offline |
| `DEFAULT_FILE_CLAIM_LEASE_SECONDS` | `1800` | How long a file claim lasts |
| `STALE_AGENT_CHECK_INTERVAL_MS` | `10000` | How often both are checked |
| `AGY_CLI_PATH`, `CODEX_CLI_PATH` | found automatically | Where the tools are |

## If something is wrong

- **A tool is not found.** Put it on your `PATH` or set its path above, then choose Check again on the Tools page.
- **The desktop window says the server could not start.** The message gives the reason. More detail is in `server.log` in the data folder.
- **An MCP client reports a broken reply.** Some security programs rewrite local replies on addresses that end in `/mcp`. DevRelay sends its replies in a form that survives this. Other local MCP servers may not.

## Limits

- File claims are an agreement between agents. DevRelay refuses a second claim and tells every run which files are taken, but it does not lock files in Windows. A program that ignores DevRelay can still edit them.
- Only Antigravity and Codex can be started from DevRelay, at most four runs at once.
- It is made for one computer. Folder picking works on Windows only.

## More

[Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Agent API](docs/AGENT_API.md) · [Security](docs/SECURITY.md) · [Demo](docs/DEMO_SCENARIO.md) · [Changes](CHANGELOG.md)
