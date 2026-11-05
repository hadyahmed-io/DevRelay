# Contributing to DevRelay

Thank you for your interest in contributing to **DevRelay**!

---

## 1. Development Environment Setup

### Prerequisites
- **Node.js** `>= 22.5.0`
- **npm** `>= 10.0.0`
- **Rust & Cargo** `>= 1.77` *(required for native Tauri 2 desktop changes in `src-tauri/`)*

### Install & Initialize
```bash
npm install
npm run db:migrate
```

### Run in Development Mode
```bash
# Start Backend API (port 3001) and Vite Web UI (port 5173)
npm run dev

# Or start with the Tauri 2 native desktop window
npm run desktop:dev
```

---

## 2. Quality & Verification Checks

Before opening a pull request, ensure all checks pass locally:

```bash
# 1. TypeScript typechecking across all packages
npm run typecheck

# 2. Lint / compiler checks
npm run lint

# 3. Full automated test suite (Unit, Concurrency, Integration, Runner/MCP, SDK, Web UI)
npm test

# 4. Production build of SDK, Backend API, and Web Frontend
npm run build

# 5. Rust checks & unit tests (if modifying src-tauri/)
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## 3. Security & Privacy Guidelines for Contributors

- **Never commit secrets or local databases**: Do not commit `.env` files, API keys, tokens, `.db` / `.sqlite` files, or `.webview2-data` / `.tmp*` directories.
- **No hardcoded machine paths**: Always use portable relative paths, environment variables, or runtime path discovery (`os.homedir()`, `os.tmpdir()`, `process.cwd()`). Never commit personal usernames or absolute workstation paths.
- **Keep process execution safe**: Always use `spawn(..., { shell: false })` with validated argument arrays when invoking external binaries.
- **Validate inputs with Zod**: All HTTP and MCP inputs must be validated and scoped to the authenticated workspace.
