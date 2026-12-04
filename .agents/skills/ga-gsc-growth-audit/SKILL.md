---
name: ga-gsc-growth-audit
description: "Project-scoped configuration and verification guide for Submitt (https://submittcv.com) Google Analytics 4 and Google Search Console setup without touching global MCP servers."
metadata:
  version: 2.0.0
---

# Submitt GA4 + Google Search Console Setup & Audit

Project-scoped guide for `https://submittcv.com`.

## Identifiers & Verification Assets
- **Domain:** `https://submittcv.com`
- **Search Console HTML file:** `web/google9672e23126e30b8e.html` -> `https://submittcv.com/google9672e23126e30b8e.html`
- **Search Console HTML meta tag (`web/index.html`):** `lmP1NtEmEEwMEUGg1lYhOHdlUQzDoJLtl6M4lGx2HTI`
- **Sitemap & Robots:** `https://submittcv.com/sitemap.xml` and `https://submittcv.com/robots.txt`
- **GA4 Stream ID:** `16480487805` (Measurement ID `G-...` configured via `GA_MEASUREMENT_ID` in `server/.env` and exposed via `/api/auth/providers`)

## Project Isolation Rules
- **NEVER** modify or reauthenticate global MCP servers (`google-analytics`, `google-search-console`) used by other workspaces.
- **NEVER** ask for or store Google account passwords or `.secrets/*` credentials in Git.
- Always configure `GA_MEASUREMENT_ID` in `server/.env` on the server.

## Submitt Funnel Events (`web/js/analytics.js`)
- `sign_up`: `{ method: 'email', ext_auth }`
- `login`: `{ method: 'email' | 'google', ext_auth }`
- `cv_upload`: fired after `POST /api/profile/cv`
- `checkout_clicked`: `{ plan_id }` fired after `POST /api/billing/checkout`
