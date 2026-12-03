---
name: simplify
description: Post-implementation surgical cleanup modeled on Anthropic's /simplify. Reviews recently changed code (git diff) across four angles (Reuse, Simplification, Efficiency, Altitude) in parallel via research subagents and applies safe, behavior-preserving improvements directly. Use after finishing a feature or long prompt where duplicate code, unnecessary complexity, dead code, or wasted work may remain.
metadata:
  source: Anthropic Claude Code (/simplify)
  adapted_for: antigravity
---

# Simplify (Post-Change Surgical Cleanup)

Clean up recently changed code without altering intended behavior. Focus strictly on **code reuse, simplification, efficiency, and abstraction altitude**—leave bug hunting and security attacks to `adversarial-reviewer`.

## Phase 0: Gather the Diff

1. Run `git diff` and `git diff --cached` via `run_command` to capture uncommitted changes.
2. If both are empty (or a branch/commit target was specified), run `git diff main...HEAD` (or `git diff HEAD~1` / `git diff <target>`).
3. If there is no diff to review, state that nothing changed and stop.
4. For every modified hunk, use `read_file` to inspect the enclosing function/module and check workspace rules (`AGENTS.md`, `GEMINI.md`).

## Phase 1: Review Across 4 Cleanup Angles

For multi-file or non-trivial diffs, launch **4 independent `research` subagents in parallel** in a single turn using `invoke_subagent` (one per angle below). Pass each subagent the unified diff, target file paths, and its single review lens.

*(Single-pass inline fallback: if the diff is tiny—e.g., 1–2 small hunks in one file—you may run all 4 lenses sequentially in a single pass yourself, explicitly noting in your summary that a single-pass inline review ran instead of parallel subagents.)*

Each reviewer must return concrete findings with `file:line`, a one-line `summary`, the concrete cost, and the simpler alternative:

### Angle 1: Reuse
- Check whether newly written utilities, helpers, type guards, formatting logic, API wrappers, or UI patterns reinvent helpers that already exist in the repository (e.g., shared `lib/`, `components/common/`, hooks, existing error/validation helpers).
- Flag duplicated code blocks introduced or copied across 2+ places in the diff that belong in one parameterized helper or table.
- Cite the exact existing file/symbol to import instead.

### Angle 2: Simplification
- Flag redundant local state, unnecessary intermediate variables, deep nesting that should become guard clauses / early returns, and verbose `if/else` chains replaceable by a clean lookup table/mapping.
- Catch dead code, unused imports, stale commented-out lines, and noisy comments that merely narrate *what* the next line does instead of *why*.

### Angle 3: Efficiency
- Flag wasted work introduced by the diff: redundant loops/passes, repeated I/O or DB queries, independent async operations awaited sequentially instead of `Promise.all`, or heavy sync operations on hot paths.
- Flag closure captures or long-lived objects retaining large enclosing scopes, uncleaned timers/listeners, or unrevoked `URL.createObjectURL` / binary buffers.

### Angle 4: Altitude (Abstraction Fit)
- Flag over-engineering: one-off wrappers, single-implementation interfaces/factories, or speculative configuration flags built for hypothetical future requirements.
- Also flag under-abstraction where mixed concerns (transport parsing + business validation + raw formatting) are crammed into one unreadable block.

## Phase 2: Deduplicate, Apply Safe Fixes, and Verify

1. Collect all findings and deduplicate items pointing to the same lines or mechanism.
2. Apply safe improvements directly using `edit_file` / `write_file` (respecting `AGENTS.md`: never use external scripts to edit source/JSON files).
3. **Skip** any finding whose fix would alter intended behavior, expand into an unrelated module-wide rewrite, or turn out to be a false positive—briefly record what was skipped and why instead of forcing a risky edit.
4. Run fast verification via `run_command` matching the stack (e.g., `npx tsc --noEmit --incremental false`, targeted ESLint/tests on changed files) after your final edit.
5. Finish with a brief, factual summary listing **applied cleanups** (by file) and **skipped findings** (or confirming the diff was already clean).
