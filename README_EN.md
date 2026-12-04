# SourceGit Remote

English | [简体中文](README.md)

A B/S architecture Git client rewritten from the design of [SourceGit](https://github.com/sourcegit-org/sourcegit): a single-binary Go backend + React frontend + Docker deployment.

> **Workspace model**: This app is a Git operations panel, not a Web IDE. The working tree is shared with the host via a mounted volume — edit files with your local editor and perform Git operations in the browser.

## Quick Start

### Local Development (zero config)

Requires Go 1.25+, Node 22+, and git.

```bash
# 1. Build the frontend (output goes to webembed/dist, embedded via go:embed)
cd web
npm ci
npm run build
cd ..

# 2. Start the backend — no environment variables needed
go run ./cmd/server
```

Open <http://localhost:8080>. On first launch, an encryption key is generated and persisted under `./data` for reuse. Without `SG_PASSWORD`, authentication is disabled (local development only).

To customize, copy `.env.example` to `.env` and edit it. Real environment variables take precedence over the `.env` file.

### Production Deployment

```bash
docker build -t sourcegit-remote:latest .

mkdir -p /host/repos /host/data
chown -R 10001:10001 /host/repos /host/data

docker run -d \
  -p 8080:8080 \
  -v /host/repos:/repos \
  -v /host/data:/data \
  -e SG_DATA_DIR=/data \
  -e SG_ENCRYPTION_KEY="<32-byte random key>" \
  -e SG_PASSWORD="<access password>" \
  --name sourcegit-remote \
  sourcegit-remote:latest
```

**Always expose the service through an HTTPS reverse proxy (Nginx / Caddy)** — never publish plain HTTP on port 8080 to the public internet.

## Environment Variables

All variables are optional and have defaults.

| Variable | Default | Description |
| -------- | ------- | ----------- |
| `SG_ENCRYPTION_KEY` | auto-generated | Credential encryption key. If unset, generated and persisted at `SG_DATA_DIR/encryption.key` — back up this file |
| `SG_DATA_DIR` | `./data` | Data storage directory |
| `SG_PASSWORD` | empty | Access password. Empty disables authentication (local development only) |
| `SG_PORT` | `8080` | Listening port |

Configuration priority: **real environment variables > `.env` file > built-in defaults**. The `.env` file is loaded from the current working directory or the executable's directory.

## Implemented Features

- Repositories: register local repos, clone remotes, unregister
- Browsing: commit history (branch lanes graph, search/filter, highlight modes), commit details, Diff, Blame, file tree and content
- Working copy: status list, stage/unstage/discard, commit/amend, conventional commit prefixes, stash
- Sync: Fetch / Pull / Push (including force push)
- Branches / tags / remotes / submodules: create, delete, checkout, merge, cherry-pick, revert, reset, rebase, clean
- System: encrypted credentials, audit log, WS progress push, password auth + CSRF, dark/light themes

## Feature Coverage

See [FEATURE-MATRIX.md](FEATURE-MATRIX.md) for the full feature comparison and [DEVELOPMENT-PLAN.md](DEVELOPMENT-PLAN.md) for the development plan and per-phase acceptance records.

Covered: repository management, commit history (faithfully ported graph layout algorithm), working copy and Diff (inline highlighting + generate patch from selected lines), conflict editing, branch tree / tags / remotes / submodules / worktrees, revision comparison, file history, statistics charts, global settings (10 sections), 17 languages, auto-refresh watcher, AI commit messages, and advanced Git tools (Am / Bisect / LFS / GitFlow / Archive, etc.).

## Known Trade-offs

Interactive rebase todo editing, in-browser file editing (the working tree is handled by your local editor), four image-diff modes, external tool integration (browsers have no OS integration), and single-instance IPC / self-update (not applicable to B/S architecture).

## Directory Structure

```
cmd/server/          # entry point
internal/api/        # HTTP routes and handlers
internal/git/        # CLI wrapper: secure config injection, argument validation, porcelain parsing
internal/model/      # data structures
internal/store/      # repo registry, encrypted credentials, settings (JSON persistence)
web/                 # React + Vite frontend source
webembed/dist/       # frontend build output (go:embed)
docker/              # container entrypoint scripts
```

## Security Design

All Git commands run through a unified CLI wrapper that injects fixed security settings (hooks / filters / file protocol / external diff disabled), forbids shell string concatenation, validates arguments with a whitelist, and supports command timeouts and cancellation. The container runs as a non-root user.
