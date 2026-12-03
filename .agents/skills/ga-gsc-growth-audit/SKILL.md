---
name: ga-gsc-growth-audit
description: "Project-scoped workflow to isolate, verify, and audit Google Analytics (GA4) and Google Search Console (GSC) data for this repository. Use when measuring traffic, filtering bot noise, inspecting Search Console indexing/queries, or auditing funnel conversion events (tool_started, tool_completed, limit_reached, sign_up, checkout_clicked, purchase)."
metadata:
  version: 1.1.0
---

# GA4 + Google Search Console Growth Audit (YAMP Repo)

Project-scoped skill inside `/home/josue/yamp/.agents/skills/` for auditing GA4 funnel telemetry, Google Search Console indexing, and organic growth opportunities without breaking credentials from other projects.

## YAMP Identifiers
- **GA4 Measurement ID:** `G-9LJ1380X47`
- **GA4 Account / Property:** `accounts/406300308` -> `properties/552052864`
- **Search Console Site:** `sc-domain:yamp.la`
- **Workspace Plugin:** `.agents/plugins/yamp-analytics/` (`analytics-mcp` + `@ni-c/google-search-console-mcp`)
- **Domain:** `https://yamp.la`

## Never Ask for Passwords & Keep Repos Isolated
- Never ask for Google account passwords or automate password login.
- Keep global MCP integrations (e.g., other projects like Wyrebase) untouched.
- To isolate a dedicated GA4 / Search Console connection strictly inside this repository, package a workspace plugin under `.agents/plugins/<project-analytics>/`:
  - `plugin.json`: `{ "name": "yamp-analytics" }`
  - `mcp_config.json`: dedicated `google-analytics` / `google-search-console` MCP server entries using repo-isolated credential env vars (keep any JSON tokens/keys inside `.gitignore`d `.env*` or `.agents/.secrets/`, never committed to Git).
- Alternative zero-config option when the user controls multiple GA4/GSC properties: grant **Viewer** role on `yamp.la` (`G-9LJ1380X47`) to the already authenticated Google MCP email so one OAuth session can query multiple properties read-only.

## YAMP Funnel Events Schema (`src/lib/analytics.ts`)
Verify that client actions emit these events to GA4 (`G-9LJ1380X47`):
- `tool_started`: `{ tool_slug, lang, ... }`
- `tool_completed`: `{ tool_slug, lang, ... }`
- `limit_reached`: `{ tool_slug, lang, reason }`
- `sign_up`: `{ method: "credentials", lang }`
- `checkout_clicked`: `{ plan_id, value, currency: "USD" }`
- `purchase`: `{ plan_id, value, currency: "USD" }`

## Step 1 — Verify Property Access & Tracking
1. Call `get_account_summaries` (GA4) and `list_properties` (GSC) to confirm `yamp.la` / `G-9LJ1380X47` is accessible (and warn explicitly if only another project property is returned).
2. Inspect `src/app/[lang]/layout.tsx` and `src/lib/analytics.ts` for `G-9LJ1380X47` and event helpers.

## Step 2 — Separate Bot Noise & Internal Arequipa Traffic from Real Human Traffic (MANDATORY)
**NEVER include internal testing, bots, or payment-return referrals when analyzing YAMP metrics:**
- **ALWAYS exclude founder/family cities in Arequipa:** Apply a GA4 `not_expression` `in_list_filter` on `city` excluding **`Arequipa`**, **`Paucarpata`**, and **`Alto Selva Alegre`** (plus flag `Peru / (not set)` separately so mobile CGNAT tests from the team never inflate organic/direct totals; always report `country != Peru` as the strictest external benchmark alongside clean non-Arequipa totals).
- **ALWAYS exclude payment/auth return referral noise:** Filter out `yamp.lemonsqueezy.com / referral` and `accounts.google.com` when measuring real `Referral` acquisition (returning users after checkout or OAuth do not represent external referral backlinks).
- **Separate bot scans from real humans:** Segment GA4 reports by `engagedSessions`, `engagementRate`, `eventName` (`tool_started`, `tool_completed`, `sign_up`), `country`, and `sessionDefaultChannelGroup` so 1–5 second automated bot pings (including single-hit `(not set)` / cloud DC spikes) do not distort conversion denominators.
- Cross-check GSC `get_performance_overview`, `get_search_analytics`, `get_sitemaps`, and `check_indexing_issues` over matching closed windows (last 28 days vs previous 28 days).

## Step 3 — Actionable Decision Rules
- Compute rates strictly over closed windows and matching segments.
- Identify top high-impression / low-CTR queries (`position 5–20`, `CTR < 3%`) and highest-completion tools vs highest-drop-off tools before recommending product or pricing changes.
