---
name: refactor
description: Surgical, behavior-preserving code refactoring to decompose large monolithic components, long functions, and tangled modules into focused helpers with stronger TypeScript types and zero behavior changes. Use when cleaning up god files, extracting cohesive functions/services, removing code smells, or making rigid modules maintainable.
metadata:
  source: github/awesome-copilot (refactor)
  adapted_for: antigravity
---

# Safe Incremental Refactoring

Improve internal structure, readability, modularity, and type safety **without changing external behavior**. Refactoring is controlled, incremental evolution—never an unrequested rewrite.

## Golden Rules

1. **Behavior is preserved** — Refactoring changes *how* code is structured, never *what* inputs produce or what external contracts/routes/exports do.
2. **Small verified steps** — Extract or clean one cohesive unit at a time; run typecheck/tests after changes before stacking more structural moves.
3. **One concern at a time** — Never mix new features or behavioral changes inside a pure refactor step.
4. **Full caller awareness** — Before extracting, moving, or renaming any symbol, read the entire file with `read_file` and locate every reference across the codebase with `grep -rn`.
5. **Preserve docs & repo rules** — Keep existing unrelated docstrings/comments intact and follow workspace constraints (`AGENTS.md` / `GEMINI.md`: zero temp scripts for editing, max font/style rules if touching UI, strict TypeScript).

## When NOT to Refactor

- Code that is stable, isolated, and has no upcoming changes or active debt impact.
- Critical production/financial logic without safety checks unless you add tests or strict contract verification first.
- Mixing unverified spec-level changes under the label of "cleanup".

## Execution Protocol

1. **PREPARE & BASELINE**
   - Declare clear steps with `update_steps` if the refactor spans 3+ steps.
   - Run baseline verification (`npx tsc --noEmit --incremental false` and relevant tests/lint via `run_command`) so you know everything starts green.
   - Read the target file(s) completely (`read_file`) and grep all imports/usages (`grep -rn`).

2. **IDENTIFY SMELLS & BOUNDARIES**
   - Pick the highest-leverage structural issue first (e.g., god component/function >100 lines, duplicated handler logic, `any`-typed boundaries, deep `if/else` nesting, primitive/config sprawl).
   - Consult [Common Smells, Patterns & Diffs](./references/patterns-and-smells.md) when selecting the right transformation (Extract Function/Module, Guard Clauses, Parameter Object, Lookup Table/Strategy, Discriminated Unions).

3. **REFACTOR IN SMALL STEPS**
   - Apply one cohesive transformation at a time with `edit_file` / `write_file`:
     - Extract pure calculation/validation helpers first (zero side effects, easy to type).
     - Extract transport/storage/API wrappers next while keeping the exact exported contract or updating verified callers in the same step.
     - Split oversized React components into focused subcomponents + custom hooks only after verifying prop interfaces.
   - Replace `any` and loose signatures with explicit TypeScript interfaces or union types.
   - Delete dead local helpers, unreachable branches, and unused imports left behind after extraction.

4. **VERIFY AFTER EDITS**
   - Run `npx tsc --noEmit --incremental false`, targeted `npx eslint`, and affected tests via `run_command`.
   - Ensure zero leftover temporary files (`git status --short`).

## Refactoring Quality Checklist

- [ ] Functions are small, single-purpose, and shallow-nested (prefer early-return guard clauses).
- [ ] Duplicated logic across variants uses a shared parameterized helper or table/mapping.
- [ ] Module boundaries are clean (UI presentation decoupled from binary processing, I/O, and business rules).
- [ ] Public functions and API boundaries have explicit TypeScript types (no careless `any`).
- [ ] All checks (`tsc`, lint, tests, and runtime checks if applicable) pass after the final edit.
