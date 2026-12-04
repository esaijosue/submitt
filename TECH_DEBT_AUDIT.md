# Technical Debt & Architecture Audit — Submitt

> Updated audit across `server/`, `web/`, `extension/`, and `tests/` against the 9 `tech-debt-audit` dimensions, `refactor` / `simplify` / `adversarial-reviewer` checks, and `.agents/rules/standards.md` (Zero Coupling, Zero Technical Debt, Zero Hardcoding, Scalability, Max `font-weight: 600`).

## 1. Executive Summary

- **Day-1 Baseline (`AUD-01`..`AUD-24`):** All 24 initial baseline security, DB race, scalability, inline-style, and god-file findings remain **RESOLVED**.
- **Day-2 Agentic & Realtime Standardization (`AUD-25`..`AUD-32`):**
  - Decomposed the 1,027-LOC `server/llm-gateway.js` monolith into focused modules under `server/llm/` (`providers.js` 376 LOC, `heuristics.js` 394 LOC, `prompts.js` 64 LOC, gateway facade 319 LOC) while preserving every public export and test contract.
  - Decomposed the 738-LOC `extension/agent/som-overlay.js` into `offer-meta.js` (320 LOC — URL sanitization, offer digest & listing scanner) and `som-overlay.js` (437 LOC — SVG Set-of-Mark painter & Shadow DOM / iframe interactive control scanner).
  - Centralized remaining runtime Spanish literals across `server/routes/profile.routes.js`, `server/llm-gateway.js`, `server/llm/prompts.js`, `server/llm/heuristics.js`, `extension/agent/som-overlay.js`, and `extension/sidepanel/apply-runner.js` into `server/constants/messages.es.js` and `extension/shared/copy.es.js`.
  - Hardened SSE realtime sync (`server/http/events.js`, `server/server.js`, `web/js/pages/account.js`, `extension/sidepanel/auth-cv-view.js`): single-use rate-limited `POST /api/events/ticket` handshake (no JWT in URL query params), `MAX_SSE_CLIENTS_PER_USER = 6` eviction with full timer/listener cleanup, and socket error isolation.
  - Closed critical adversarial edge cases in agent loop execution & parsing: eliminated `step -= 1` infinite loops and unabortable Stop-button prompt hangs (`apply-runner.js`, `feed-renderer.js`), fixed 100x decimal corruption (`"S/ 4,500.00" -> "4500"`) and `data.thought` over-sanitization (`heuristics.js`), restricted scraped pagination/offer URLs to same-origin `http(s):` (`offer-meta.js`), enabled screenshot forwarding for OpenAI-compatible/Anthropic handlers (`providers.js`), and guarded `safeJsonParse` malformed inner JSON to return HTTP `422`.
- **UI & Typography Compliance (`standards.md`):** Verified zero matches for `style=`, `.style.`, `letter-spacing`, `uppercase`, or `font-weight >= 700` across both `web/` and `extension/`.

---

## 2. Architectural Mental Model

Submitt is a zero-framework Node.js HTTP backend (`server/server.js`) paired with static browser UIs (`web/`) and a Chrome Manifest V3 Side Panel extension (`extension/`). The backend handles authentication (scrypt + HMAC-SHA256 JWT), single-use SSE realtime notifications (`http/events.js`), PDF extraction (`pdf-parser.js`), modular LLM orchestration (`llm-gateway.js` -> `llm/providers.js`, `llm/prompts.js`, `llm/heuristics.js`), Mercado Pago checkout/webhooks, and persistence (`db/postgres-repo.js` / `db/json-repo.js`).

The MV3 extension attaches CDP/DOM Set-of-Mark inspection (`background/cdp-agent.js`, `agent/som-overlay.js`, `agent/offer-meta.js`), authenticates & syncs in real time with `account.html`, and runs single/batch applications through `sidepanel/apply-runner.js` with abort-safe interactive prompts (`sidepanel/feed-renderer.js`).

---

## 3. Findings

### Baseline Audit (`AUD-01`..`AUD-24`)

| ID | Category | Scope | Severity | Description & Resolution | Status |
|---|---|---|---|---|---|
| AUD-01..05 | Security, Race & Scale | `server/db/*`, `routes/*`, `content.js` | Critical | Plan `dailyLimit` sync, loopback port check, rate limiters, SQL locks/aggregations, credit overdraft atomicity. | **RESOLVED** |
| AUD-06..09 | Architectural Decay | `sidepanel/*`, `server/*`, `web/*` | High | Decomposed monoliths into modular layers with thin entrypoints. | **RESOLVED** |
| AUD-10..11 | Standards (`§3` & CSS) | `messages.es.js`, `copy.es.js`, CSS | High | Centralized copy/constants; eliminated all 58 inline styles & `.style.*` mutations. | **RESOLVED** |
| AUD-12..19 | Security & Gateway | `http/*`, `dom.js`, `apply.routes.js`, `llm-gateway.js` | High | Safe URL/timing/JSON parsing, XSS escaping, cache keys, async I/O, header API keys, timeouts. | **RESOLVED** |
| AUD-20..24 | MV3, UI & Tests | `portals/*`, `styles.css`, `tests/run-tests.mjs` | Critical/Med | Shared portal helpers, theme tokens, logout/CV flows, auto-discovered 50+ file suite. | **RESOLVED** |

### Day-2 Agentic & Standardization Audit (`AUD-25`..`AUD-32`)

| ID | Category | File(s) | Severity | Description & Resolution | Status |
|---|---|---|---|---|---|
| AUD-25 | Architectural Decay | `server/llm-gateway.js` -> `server/llm/{providers,prompts,heuristics}.js` | High | Extracted 1,027-LOC monolith into 3 cohesive submodules (`376` / `64` / `394` LOC) + `319`-LOC gateway facade with full backwards re-exports. | **RESOLVED** |
| AUD-26 | Architectural Decay | `extension/agent/som-overlay.js` -> `offer-meta.js` | Medium | Separated portal offer metadata digest & search-link scanner (`320` LOC) from SoM SVG overlay & DOM scanner (`437` LOC). | **RESOLVED** |
| AUD-27 | Security / SSE Lifecycle | `server/http/events.js`, `server/server.js`, `account.js`, `auth-cv-view.js` | Critical | Replaced query JWT (`?token=`) with rate-limited single-use `/api/events/ticket`, added `MAX_SSE_CLIENTS_PER_USER = 6` eviction + timer cleanup & error guards. | **RESOLVED** |
| AUD-28 | Cost / Loop Integrity | `extension/sidepanel/apply-runner.js`, `feed-renderer.js` | Critical | Removed infinite `step -= 1` spin on empty `ready_to_submit`, capped interactive retries, wired `AbortSignal` into all prompts so Cancel refunds immediately. | **RESOLVED** |
| AUD-29 | Data Accuracy / Parsing | `server/llm/heuristics.js`, `server/llm/providers.js` | Critical | Fixed 100x decimal salary inflation (`parseIntegerDigitsPreservingDecimals`), removed `data.thought` field-type contamination, enabled screenshots in `openaiCompatible`/`anthropic`, guarded `safeJsonParse` `422` error. | **RESOLVED** |
| AUD-30 | Security / Navigation | `extension/agent/offer-meta.js`, `server/routes/profile.routes.js` | Critical | Enforced same-origin `http(s):` validation on scraped job/pagination URLs; added `cvLimiter`, `nosniff`, and `UNTRUSTED_PAGE_DATA` framing to `/api/profile/merge-portal`. | **RESOLVED** |
| AUD-31 | Standards §3 (Hardcoding) | `messages.es.js`, `copy.es.js`, `apply-runner.js`, `som-overlay.js` | Medium | Migrated residual Spanish heuristic strings, trace logs, and DOM icon fallback labels to centralized copy dictionaries. | **RESOLVED** |
| AUD-32 | Minor Hygiene (Future) | `server/routes/profile.routes.js:25-49` | Low | `sanitizeProfilePatch` is shared between additive `merge-portal` and `PUT /api/profile` (append-only array behavior preserves CV skills by design; split later if explicit skill removal via `PUT` is added). | **DEFERRED (LOW)** |

---

## 4. Things That Look Bad, But Are Actually Fine

1. **Legacy `/api/apply/prepare` & `/api/apply/vision-step` routes kept alongside `/api/agent/step`** — Both endpoints and their gateway helpers remain actively asserted in `tests/run-tests.mjs` and provide fallback compatibility without coupling to the active agentic loop.
2. **`setNativeValue` prototype setter hack (`extension/portals/generic-form.js`)** — Required for React/Vue controlled inputs (such as Bumeran) whose `_valueTracker` ignores direct `.value = ...` assignment.
3. **Pre-deducting 1 credit before calling LLM + refunding on failure (`server/routes/apply.routes.js`)** — Prevents concurrent parallel-request credit overdrafts when 1 credit remains.
4. **Dual byte caps (`8 MB` HTTP JSON vs `5 MB` PDF bytes)** — Base64 encoding adds ~33% overhead, so `8 MB` HTTP payload limit accommodates valid `5 MB` PDF uploads.
5. **`window.postMessage` bridge (`web/` <-> `extension/content.js`)** — Required across the MV3 isolated-world boundary; enforces `event.source === window` and strict loopback/origin matching.

---

## 5. Verification Baseline

- `npm test` (`tests/run-tests.mjs`): **53 JS files** syntax-checked, MV3 validated, full security/unit/API/SSE-ticket integration suite green.
- UI & Typography Audit: `0` inline `style=`, `0` `.style.*`, `0` `letter-spacing`, `0` `uppercase`, `0` `font-weight >= 700` across `web/` and `extension/`.
- Adversarial Review (`Saboteur`, `New Hire`, `Security Auditor`): **CLEAN**.
