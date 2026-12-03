# Technical Debt & Architecture Audit — Submitt

> Baseline audit conducted across `server/`, `web/`, `extension/`, and `tests/` against the 9 `tech-debt-audit` dimensions and `.agents/rules/standards.md` (Zero Coupling, Zero Technical Debt, Zero Hardcoding, Scalability, Max `font-weight: 700`).

## 1. Executive Summary

- **Critical business & security defects:** `reviewPayment` (`server/db.js:411-414, 644-648`) upgrades `planId` and `creditsBalance` without updating `dailyLimit`; `POST /api/profile/cv` (`server/server.js:295-360`) allows uncapped LLM token burn; `POST /api/apply/prepare` (`server/server.js:464-469`) has a `dailyLimit` TOCTOU bypass; `extension/content.js:5-8` accepts auth token sync from any local port matching `localhost` hostname.
- **God files & high coupling:** `extension/sidepanel/sidepanel.js` (846 LOC), `server/server.js` (705 LOC), `server/db.js` (700 LOC), and `web/app.js` (635 LOC) bundle routing, transport, persistence, UI rendering, and domain logic into single modules.
- **Pervasive hardcoding & inline styling:** 58 inline `style="..."` attributes (`web/` ×41, `extension/` ×17) plus 3 `body.style.overflow` mutations; 130+ inline UI strings, API paths, routes, portal configs, and LLM prompts scattered across runtime files.
- **Scalability bottlenecks:** `getAdminOverview` in Postgres (`server/db.js:434-446`) loads full `users`, `applications`, and `payments` tables into memory; synchronous `scryptSync`, `existsSync`/`statSync`, and `writeFileSync` block the event loop; external `fetch()` calls lack timeouts.
- **Cross-module duplication:** Portal DOM utilities duplicated across `computrabajo.js`, `bumeran.js`, and `generic-form.js`; `escapeHtml`, `apiFetch`, PDF validation, and theme/button tokens duplicated between `web/` and `extension/`.
- **Error-handling fragility:** Catch-all blocks in `initAccount()`, `initAdmin()`, and `sidepanel.js:loadSession()` wipe sessions or redirect on transient `500`/offline errors; `readJsonBody` 400/413 errors return HTTP `500`; `timingSafeEqual` crashes with `RangeError` on mismatched signature length.
- **Typography (`standards.md` §6):** Compliant — zero rules exceed `font-weight: 700`.
- **Test coverage gaps:** `tests/run-tests.mjs` only tests the `local_json` + `local_heuristic` happy path and maintains a manual syntax-check file list.

---

## 2. Architectural Mental Model

Submitt is a zero-framework Node.js HTTP backend (`server/server.js`) paired with static browser UIs (`web/`) and a Chrome Manifest V3 Side Panel extension (`extension/`). The backend handles authentication (scrypt + HMAC-SHA256 JWT), PDF text extraction (`pdftotext` local CLI with multimodal LLM fallback), job-form matching (`llm-gateway.js`), Mercado Pago checkout/webhooks, and persistence (`server/db.js` dual Postgres / atomic JSON repository).

The web client serves login/registration (`index.html`), candidate dashboard + PDF.js viewer (`account.html`), and admin console (`admin.html`). The MV3 extension bridges auth/theme from the local web app (`content.js`), detects Computrabajo and Bumeran DOM states (`portals/*.js`), extracts semantic form fields (`generic-form.js`), fills answers, and executes single or batch job applications (`sidepanel/`).

---

## 3. Findings (Initial Baseline)

| ID | Category | File:Line | Severity | Effort | Description | Recommendation | Status |
|---|---|---|---|---|---|---|---|
| AUD-01 | Business / Data Integrity | `server/db/postgres-repo.js`, `server/db/json-repo.js` | Critical | S | `reviewPayment` updates `creditsBalance` and `planId` on approval without updating `dailyLimit` from the plan. | Read plan's `dailyLimit` and update `users.daily_limit` / `user.dailyLimit` in both repos. | **RESOLVED** |
| AUD-02 | Security / Auth Boundary | `extension/content.js` | Critical | S | `isLocalWebApp` trusts any port on `localhost` via `hostname === apiUrl.hostname`. | Strict `window.location.origin` + matching-port loopback validation. | **RESOLVED** |
| AUD-03 | Security / Cost Abuse | `server/routes/profile.routes.js`, `portals.routes.js`, `billing.routes.js` | Critical | M | Uncapped LLM CV parse, telemetry DoS, checkout abuse. | Added sliding-window `createRateLimiter` on auth, CV upload, checkout, and telemetry. | **RESOLVED** |
| AUD-04 | Security / Race Condition | `server/db/postgres-repo.js`, `json-repo.js`, `apply.routes.js` | Critical | M | Non-atomic first-user bootstrap, duplicate-email signup race, concurrent prepare calls, non-atomic credit adjustment. | Advisory lock + SQL unique check + in-flight `Map` dedup + atomic SQL credit updates. | **RESOLVED** |
| AUD-05 | Performance / Scalability | `server/db/postgres-repo.js` | Critical | M | `getAdminOverview` scanned full tables into memory. | Replaced with SQL `COUNT`/`SUM` aggregations and bounded queries. | **RESOLVED** |
| AUD-06 | Architectural Decay | `extension/sidepanel/*` | High | L | 846-LOC god file coupled all concerns. | Split into `state.js`, `theme.js`, `feed-renderer.js`, `apply-runner.js`, `auth-cv-view.js`, `sidepanel.js`. | **RESOLVED** |
| AUD-07 | Architectural Decay | `server/server.js` | High | L | 705-LOC monolith. | Split into `config.js`, `http/*`, `auth/*`, `routes/*.routes.js`, and thin `server.js`. | **RESOLVED** |
| AUD-08 | Architectural Decay | `server/db/*` | High | L | 700-LOC `server/db.js` file removed cleanly; modularized repo layer. | Split into `auth/password.js`, `db/defaults.js`, `db/postgres-repo.js`, `db/json-repo.js`, `db/index.js`. | **RESOLVED** |
| AUD-09 | Architectural Decay | `web/js/**`, `web/app.js` | High | L | 635-LOC script split cleanly. | Modular ES modules under `web/js/` with thin `web/app.js` router. | **RESOLVED** |
| AUD-10 | Standards §3 (Hardcoding) | `server/constants/messages.es.js`, `web/js/copy.es.js`, `extension/shared/copy.es.js` | High | M | Hardcoded UI strings, endpoints, routes, and prompts. | Extracted centralized Spanish copy dictionaries and typed config modules across all 3 layers. | **RESOLVED** |
| AUD-11 | Standards (Inline Styles) | `web/*.html`, `web/js/*`, `sidepanel.html`, `sidepanel/*` | Medium | M | 58 inline `style="..."` attributes and `.style.*` mutations. | Zero inline styles & zero `.style.` writes verified by grep across `web/` and `extension/`. | **RESOLVED** |
| AUD-12 | Security / Error Boundary | `server/http/response.js`, `static.js`, `billing.routes.js`, `server.js` | High | S | Uncaught `URL()` crash, `timingSafeEqual` RangeError, static path prefix bug, `500` on 400/413 JSON, unverified MP amount. | Safe URL parse inside `try`, `timingSafeEqualHex` length check, `path.relative` static guard, typed `AppError`, MP amount check. | **RESOLVED** |
| AUD-13 | Security / XSS | `web/js/dom.js`, `extension/shared/dom-utils.js`, `auth-cv-view.js` | High | S | Missing `'` escaping, unvalidated `jobUrl`, unescaped PDF filename in sidepanel card. | Added `sanitizeUrl()`, `&#39;` escaping, and `escapeHtml(file.name)`. | **RESOLVED** |
| AUD-14 | Correctness / Cache | `server/routes/apply.routes.js` | High | S | `prepare_cache` lacked `profileUpdatedAt` + `preferences`; empty `jobUrl` collision. | SHA-256 hash includes `profileUpdatedAt` + `preferences`; empty `jobUrl` skips duplicate check. | **RESOLVED** |
| AUD-15 | Concurrency / MV3 | `extension/background.js`, `content.js`, `sidepanel/*` | High | M | Async listener registration, missing injection guard, SW Set loss, double-click race. | Sync listener registration + `__submittContentInitialized`, `chrome.storage.session`, `refreshSeq`/`sessionSeq`, `runAction` lock. | **RESOLVED** |
| AUD-16 | Error Handling | `web/js/*`, `extension/sidepanel/*` | High | M | Catch-all redirects/token wipes, unguarded clicks/FileReader, leaked `pdfDoc`/timers. | `ApiError` status checks, delegated busy buttons, `pdfDoc.destroy()`, abortable navigation & sleeps. | **RESOLVED** |
| AUD-17 | Config & Consistency | `server/config.js`, `server/db/*` | High | M | Env sprawl, UTC mismatch, camelCase telemetry mismatch. | Unified `.env` + config module, UTC day bounds, aligned DTO mapping & bounded caches. | **RESOLVED** |
| AUD-18 | Performance / Event Loop | `server/auth/password.js`, `pdf-parser.js`, `db/json-repo.js`, `http/static.js` | High | M | Blocking sync crypto/FS & unbounded external fetch. | Async `scrypt`, `fsp` I/O, recovered async JSON queue, stream cleanup, `AbortSignal.timeout`. | **RESOLVED** |
| AUD-19 | AI Gateway Reliability | `server/llm-gateway.js` | Medium | M | Query API key, unknown/multimodal error 500s, Anthropic token cap. | `x-goog-api-key` header, `PROVIDER_HANDLERS` map, `httpError.unprocessable`, `max_tokens: 2048`. | **RESOLVED** |
| AUD-20 | Duplication (Portals) | `extension/portals/*` | Medium | S | Duplicated DOM helpers, ignored `config.selectors`, read-only DOM mutation. | Shared `dom-helpers.js`, selector wiring, `{ mutateDom: false }`, radio label matching. | **RESOLVED** |
| AUD-21 | Duplication & Dead CSS | `web/styles.css`, `extension/sidepanel/sidepanel.css` | Medium | S | Hardcoded `#000DFF` button bypassing dark `--accent`; dead CSS classes/fonts. | `var(--accent)` buttons, cleaned unused `.btn-accent`/`.flex-1`/@font-face. | **RESOLVED** |
| AUD-22 | Sidepanel Logout & Radio Bug | `extension/sidepanel/auth-cv-view.js`, `generic-form.js` | Medium | S | Logout relogin loop, trapped CV reupload view, unnamed radio collision. | Propagated `webClearAuth`, `#cancelOnboardingBtn`, isolated unnamed radios. | **RESOLVED** |
| AUD-23 | Documentation Drift | `README.md` | Medium | S | Outdated `local_heuristic` default and removed seed passwords. | Reconciled `README.md` with current architecture & `.env` setup. | **RESOLVED** |
| AUD-24 | Test Debt | `tests/run-tests.mjs` | Critical | M | Manual syntax list & happy-path-only assertions. | Auto-discovered all 50+ JS files, unit tests + security/IDOR/sanitization/billing cases. | **RESOLVED** |

---

## 4. Top 5 — "If you fix nothing else, fix these"

1. **Fix `reviewPayment` plan `dailyLimit` sync & input validation** (`server/db.js:411-414, 644-648`, `server/server.js:663`).
2. **Close security/cost holes:** rate-limit `/api/profile/cv` & `/api/auth/*`, lock first-user admin creation atomically, enforce exact `origin` in `extension/content.js:5-8`, fix `timingSafeEqual` length guard + static path traversal + `sanitizeUrl()`.
3. **Eliminate god files & hardcoding (`standards.md` §1 & §3):** decompose `server/server.js`, `server/db.js`, `web/app.js`, and `extension/sidepanel/sidepanel.js` into focused modules with centralized config & Spanish copy dictionaries.
4. **Eliminate all 58 inline styles (`standards.md` UI hygiene):** migrate every inline `style="..."` and `.style.overflow` write to CSS classes (`web/styles.css`, `extension/sidepanel/sidepanel.css`) and CSS-driven HiDPI PDF sizing.
5. **Fix scalability & error resilience:** SQL aggregations for `getAdminOverview`, async password hashing & non-blocking file I/O, `AbortSignal.timeout` on external `fetch()`, `ApiError` status checks instead of destructive redirects, and `dailyLimit`/cache integrity.

---

## 5. Quick Wins

- [ ] Fix `Buffer.byteLength` guard in `verifyMercadoPagoSignature` and path-traversal check in `serveStatic`.
- [ ] Sync `dailyLimit` in `reviewPayment` and reject invalid `action` strings.
- [ ] Add `sanitizeUrl()` (`http:`/`https:` only) and `'` escaping in `escapeHtml`.
- [ ] Send Gemini key via `x-goog-api-key` header and add `AbortSignal.timeout(30000)` to external `fetch()`.
- [ ] Replace `#000DFF` button hardcodes in `styles.css` & `sidepanel.css` with `var(--accent)` and remove dead `.btn-accent`/`.flex-1`.
- [ ] Guard `content.js` injection with `window.__submittContentLoaded` and persist `manuallyOpenedTabs` in `chrome.storage.session`.
- [ ] Update `README.md` to match current runtime configuration.

---

## 6. Things That Look Bad, But Are Actually Fine

1. **`setNativeValue` prototype setter hack (`extension/portals/generic-form.js:143-159`)** — Calling `HTMLInputElement.prototype` value descriptor setters plus dispatching `focus`/`input`/`change`/`blur` is required for React/Vue controlled forms (such as Bumeran's) where plain `el.value = ...` is swallowed by `_valueTracker`.
2. **Pre-deducting 1 credit before calling LLM + refunding on error (`server/server.js:471-500`)** — Prevents concurrent parallel-request overdrafts when a user has 1 credit left.
3. **Atomic `.tmp` + `rename` pattern in JSON storage (`server/db.js:521-523`)** — POSIX `rename` on the same filesystem prevents partial/corrupt JSON writes across crashes (needs upgrading only from sync to async queued writes with unique temp filenames).
4. **Dual byte caps (`8 MB` JSON HTTP cap vs `5 MB` `MAX_PDF_BYTES`)** — Base64 adds ~33% size overhead (~6.67 MB), so `8 MB` HTTP limit intentionally admits valid 5 MB PDF uploads.
5. **`window.postMessage` bridge (`web/app.js` <-> `extension/content.js`)** — Required across the Chrome MV3 isolated-world boundary; validating `event.source === window` and tightening targetOrigin to `window.location.origin` makes it completely clean.
6. **White `.logo-pill` background in dark mode (`web/styles.css`)** — Deliberate contrast backing so third-party Computrabajo/Bumeran SVGs stay legible regardless of theme.

---

## 7. Open Questions for the Maintainer

1. Should `tests/run-tests.mjs` stay dependency-free (`node:test` + `assert`, zero `npm install` needed), or do you plan to introduce TypeScript compilation (`tsc`) + ESLint later? *(Until a TypeScript build step is requested, `// @ts-check` JSDoc typedefs give strict editor/static type checking with zero runtime build overhead.)*
2. For production deployment behind HTTPS, which exact origins should be whitelisted in `CORS_ORIGINS` (defaulting to `APP_URL` + `chrome-extension://` origins)?
