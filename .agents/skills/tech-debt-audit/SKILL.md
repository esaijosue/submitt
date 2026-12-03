---
name: tech-debt-audit
description: Thorough technical debt and architecture audit of the codebase. Produces a file-cited TECH_DEBT_AUDIT.md across 9 debt dimensions with severity, effort estimates, top priorities, quick wins, and a required "looks bad but is actually fine" section. Use when the user asks for a debt audit, codebase health check, architecture review, or whole-repo quality assessment.
metadata:
  source: ksimback/tech-debt-skill
  adapted_for: antigravity
---

# Tech Debt Audit

Conduct a deliberate, concrete technical debt and architecture audit across the codebase and write the persistent report to `TECH_DEBT_AUDIT.md` in the repository root.

## Operating Principles

- Find what is actually broken, brittle, duplicated, or decaying. Be direct and grounded strictly in observed code—never pad findings or add filler praise.
- Cite `path/to/file.ext:LINE` for every concrete finding. Claims without file and line citations do not count.
- Read surrounding context before judging code: patterns that look strange in isolation may be load-bearing.
- Follow any workspace rules (`AGENTS.md`, `GEMINI.md`): do not create temporary scripts to analyze or rewrite source files; use native inspection tools (`read_file`) and read-only CLI checks (`run_command`).

## Phase 1: Orient

Do not jump to Phase 2 before building a grounded mental model of the repo. Publish your plan with `update_steps` and keep `update_focus` current.

1. Read `README.md` (if present), package manifest (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`), and project rules/docs (`AGENTS.md`, `docs/`).
2. Map the directory structure and top-level modules/layers.
3. Inspect recent change churn with `run_command`:
   - `git log --oneline -200`
   - `git log --stat --since="6 months ago"`
4. Identify entry points, hot paths, trust boundaries, and cold corners.
5. List the top 20 largest source files by line count and the 20 most frequently modified files in the last 6 months—their intersection is where high-impact debt concentrates.
6. Write a concise 1–2 paragraph architectural mental model before moving on (flag any contradiction with `README.md` or docs as a finding).

## Phase 2: Audit Across 9 Dimensions

Run stack-native checks in parallel via `run_command` (e.g., for TypeScript/Next.js: `npx tsc --noEmit --incremental false`, `npx eslint`, `npm audit`; for Python/Rust/Go use their native linters/auditors if installed—note missing optional tools instead of installing packages globally). Use `grep -rn` (or `rg` if available) and `read_file` to inspect concrete evidence.

1. **Architectural decay** — circular dependencies, layering violations, god files (>500 LOC) and god functions, duplicated logic across 3+ sites missing a shared abstraction, unused abstractions, and dead code (unreferenced components/exports, unreachable branches, stale commented blocks).
2. **Consistency rot** — multiple incompatible patterns for the same concern (HTTP/fetch wrappers, error payloads, logging, env config loading, validation, date/format helpers), naming drift, or directory misalignment.
3. **Type & contract debt** — careless `any` / `as any` / `@ts-ignore` / `# type: ignore`, untyped API boundaries, missing runtime schema or payload validation at trust boundaries.
4. **Test debt** — coverage gaps on critical/financial/auth paths, brittle implementation-coupled assertions, skipped/flaky tests, high-churn files with zero test coverage.
5. **Dependency & config debt** — CVEs (`npm audit`, etc.), unused or overlapping dependencies, env var sprawl (undocumented or inconsistent fallbacks across modules), relaxed compiler/linter flags (`ignoreBuildErrors`, broad suppressions).
6. **Performance & resource hygiene** — N+1 DB queries, sync blocking work in async handlers, uncleaned event listeners / `URL.createObjectURL` blobs / worker handles / temp files, sequential I/O that could run concurrently.
7. **Error handling & observability** — swallowed exceptions, empty/blanket `catch` blocks returning `500` on client `400` errors, leaky internal stack/error strings to clients, missing telemetry on critical paths.
8. **Security hygiene** — hardcoded secrets, injection surfaces, missing auth/ownership checks (IDOR), weak TLS/crypto defaults, missing rate limits or size caps on uploads/webhooks/forms.
9. **Documentation & invariant drift** — stale `README.md`/docs vs actual routes/code, misleading comments, or violations of repo-specific invariants (e.g., i18n key parity, UI/styling rules).

### Large Repos (>50k LOC or >5 Top-Level Modules)

Spawn parallel read-only `research` subagents via `invoke_subagent` (one per module or domain: e.g., Backend/APIs, Frontend/UI, Core Libs/Config, Modules/Integrations). Give each subagent its exact scope, the 9 dimensions, and the strict `file:line` citation rule, then read and deduplicate their findings yourself before generating the report.

## Phase 3: Deliverable (`TECH_DEBT_AUDIT.md`)

Write `/TECH_DEBT_AUDIT.md` in the repository root using `write_file` with these exact sections:

1. **Executive summary** — max 10 bullets ranked by impact (counts by severity + key hotspots).
2. **Architectural mental model** — factual summary of how the system actually works.
3. **Findings** — Markdown table (`30–80` high-signal findings; do not pad with noise):
   `ID | Category | File:Line | Severity (Critical/High/Medium/Low) | Effort (S/M/L) | Description | Recommendation`
4. **Top 5 — "If you fix nothing else, fix these"** — concrete refactor outlines or diff sketches, not generic advice.
5. **Quick wins** — checklist (`- [ ] ...`) of Low-effort × Medium+ severity fixes.
6. **Things that look bad but are actually fine** — **Required section.** Document patterns you evaluated and intentionally left untouched (with technical justification). If empty, the audit is too shallow.
7. **Open questions for the maintainer** — ambiguities where domain intent determines whether code is debt or intentional.

### Rules & Repeat-Run Mode

- Never recommend full rewrites; recommend scoped, incremental fixes.
- If `TECH_DEBT_AUDIT.md` already exists, read it first with `read_file`: verify prior findings against current code, mark fixed ones as `RESOLVED`, update changed line numbers/descriptions, and tag newly discovered items as `NEW`.
