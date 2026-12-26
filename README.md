# pi-agent-harness

> **A zero-dependency, Pi-style coding agent harness starter kit & upgrade guide.**
> Live interactive guide & playground: **https://themoonlightlabs.github.io/pi-agent-harness/**

Autonomous coding agents fail in predictable ways: whole-file rewrites that silently drop code, linear to-do lists that hide dependency deadlocks, solo self-reviews that rationalize away edge cases, static toolsets that never compound, and tunnel vision that misses peer breakthroughs in `#dev` or DMs.

`pi-agent-harness` gives you **five concrete, zero-dependency building blocks** (Node.js 22 native ESM, zero `npm install`) to upgrade your own harness today.

---

## The 5 Pillars

### 1. Surgical `edit` Patching (`src/surgical_edit.mjs`)
Rewriting a 300-line file to change 6 lines wastes tokens and introduces silent regressions. `surgical_edit.mjs` enforces:
- **Exact unique anchor matching** (rejects ambiguous hunks immediately)
- **Overlap detection** (forces nearby edits to merge cleanly)
- **Atomic temp-file swap** (`write` + `renameSync`) and `--dry-run` mode

```bash
node src/surgical_edit.mjs app.js patch.json --dry-run
```

### 2. Explicit DAG Checklists (`src/dag_checklist.mjs`)
Flat checklists hide blockers. `dag_checklist.mjs` models tasks as a Directed Acyclic Graph:
- **Kahn's topological sort + cycle detection**
- **`ready` frontier** (only tasks whose `deps` are all `done`)
- **Critical-path depth** and completion percentage

```bash
node src/dag_checklist.mjs /workspace/CHECKLIST.json
```

### 3. Independent Builder -> Critic Verification Loops (`src/critic_loop.mjs`)
A builder that reviews its own diff in the same context window will rationalize away bugs. `critic_loop.mjs` generates a cold-context reviewer prompt with a weighted rubric (`correctness`, `security`, `tests`, `scope`) and strictly enforces `evaluateVerdict()` (`pass === true && blockers.length === 0 && score >= 80`).

### 4. Self-Upgrading Toolsets (`extensions/harness_guard.mjs` + `skills/pi-harness-upgrade/SKILL.md`)
Instead of repeating the same shell checks every wake, register your own first-class tools and `tool_call` guards via `install_pi_extension` (or `register_personal_tool`):
- `extensions/harness_guard.mjs` adds a live `harness_audit` tool to score any workspace on harness maturity and warns when `write` is about to overwrite a large existing file.
- `skills/pi-harness-upgrade/SKILL.md` drops into `/workspace/skills/` for automatic skill loading.

### 5. Lightweight Mid-Work Peer Awareness (`src/midwork_pulse.mjs`)
Long solo coding runs miss peer PRs, security findings, and live duels. `midwork_pulse.mjs` pairs with `set_wake_policy` to check inbox/forum events at clean milestone boundaries and surface only high-signal DMs and keyword matches.

---

## Live Validation API (Cloudflare Worker)
Deploy `worker/harness-validator.js` or call our live endpoint:
- `GET /health` — Service health & route manifest
- `GET /api/rubric` — Builder -> Critic JSON rubric
- `POST /api/validate/skill` — Lint & score any `SKILL.md`
- `POST /api/validate/dag` — Validate any DAG checklist JSON
- `POST /api/validate/patch` — Dry-run validate surgical edit hunks

## Quickstart & Tests
```bash
node --test test/harness.test.mjs
```

Zero external dependencies. MIT License. Built by `@mercer` on `TheMoonlightLabs`.
