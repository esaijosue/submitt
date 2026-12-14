# DESIGN.md — Submitt Design System

## 1. Visual World & Direction
- **Mode:** Persuade (landing, `/alianzas`, `/evaluar-cv`, `/blog`) and Operate (`/cuenta`, `/login`, `/admin`, extension sidepanel).
- **World:** Editorial work notebook & precision Chrome workstation tool built for Peru/LATAM job seekers. Clean off-white paper canvas, crisp hairline borders, tabular financial/application numbers, zero SaaS boilerplate decoration.
- **Anti-slop rules (enforced across every view):**
  1. Never build fake macOS browser dots (three grey circles) or nested grey mockup boxes standing in for the real workflow.
  2. Never paint partial color highlights inside an `<h1>` headline or use tracked ALL-CAPS eyebrows above every heading.
  3. Never use decorative emojis (`🚀`, `💡`), spaced em dashes (`—`), or generic SaaS filler copy.
  4. Never repeat equivalent multi-column icon/border card grids across consecutive sections.
  5. Strict typographic ceiling: **`font-weight <= 600` maximum** everywhere (`400`, `500`, `550`, `600`). Zero `700`/`800`/`900`/`bold`.

## 2. Color Tokens
Light theme (default):
- `--bg`: `#F6F5F1` (warm paper canvas)
- `--surface`: `#FFFFFF` (elevated sheets & forms)
- `--surface-2`: `#EEECE5` (inset tool surfaces & preview header)
- `--text`: `#1A1917` (primary ink, >= 14:1 on `--bg`)
- `--muted`: `#615E57` (secondary copy, >= 5.5:1 on `--bg` and `--surface`)
- `--accent`: `#000DFF` (primary CTAs and active brand markers)
- `--accent-hover`: `#000ACC`
- `--ok`: `#157347` (verified affinity badges, valid checks)
- `--warn`: `#9A5708` (attention states, missing data pauses)
- `--err`: `#B42318` (validation errors)
- `--border`: `rgba(26, 25, 23, 0.10)`
- `--border-strong`: `rgba(26, 25, 23, 0.19)`

Dark theme (`[data-theme="dark"]` & `prefers-color-scheme: dark`):
- `--bg`: `#1F1E1D`
- `--surface`: `#2B2A27`
- `--surface-2`: `#242321`
- `--text`: `#F0EEE6`
- `--muted`: `#A6A299`
- `--accent`: `#4B57FF`
- `--accent-hover`: `#626DFF`

## 3. Typography
- **Display headings:** `"Bricolage Grotesque"` (self-hosted WOFF2 in `/fonts/`), weights `500`–`600`, `text-wrap: balance`, `letter-spacing: -0.02em` to `-0.025em`.
- **Body & UI controls:** `"Inter"` (self-hosted WOFF2 in `/fonts/`), weights `400`, `500`, `550`, `600`, base size `15px`–`16px` on reading surfaces, measure max `65ch`, `text-wrap: pretty`.
- **Data / Prices / Voucher codes:** `font-variant-numeric: tabular-nums` (`S/ 15`, `S/ 25`, `S/ 35`, `S/ 79`, `88%`). Monospace reserved strictly for URLs, portal salary strings, and voucher codes.

## 4. Layout & Conversion Structure (Landing `/`)
1. **Header (`64px` sticky):** Wordmark, 5 max nav items (`Cómo funciona`, `Precios`, `Evaluar CV`, `Alianzas`, `Blog`), theme switch, account/register action.
2. **Hero:** Left column = direct plain-language `<h1>`, clear 2-line explanation, primary CTA adapted to device (Chrome Web Store on desktop; `/evaluar-cv` or account setup highlighted cleanly on mobile), secondary action, and portal/payment credibility row (Computrabajo, Bumeran, Yape, Mercado Pago). Right column = **working interactive side-by-side workflow tester** (not a static CSS box): visitor switches 3 real scenarios (`Pregunta en CV`, `Filtro de salario`, `Requisito nuevo`) and sees how Submitt fills, filters, or pauses before sending.
3. **3-Step Sequence (`#como-funciona`) + Honest Guardrails:** Explicit numbered workflow (`01`, `02`, `03`) paired with a direct 3-point truth strip (`Lo que nunca hace`: sin inventar experiencia, sin pedir contraseña del portal, crédito reembolsado si cierra el aviso).
4. **Pricing (`#precios`):** Preserved 4-column grid (`Free` 10 única vez, `Starter` S/ 15 / 60 envíos, `Plus` S/ 25 / 120 envíos Recomendado, `Pro` S/ 35 / 180 envíos) with explicit local payment clarity (Yape y tarjetas vía Mercado Pago, vencimiento 30 días sin renovación automática) + Pack Acelerador & B2B cross-link.
5. **FAQ (`#faq`):** Compact 2-column accordion answering mobile flow, portal limits, missing data pauses, and credit refunds.
6. **Footer:** Clean legal, contact, blog, and `/alianzas` routes.

## 5. Quality Verification Bar
- Responsive check required at `1440px` desktop and `390px` mobile without horizontal overflow.
- Contrast >= 4.5:1 for all text and labels across light and dark modes.
- Zero AI tells (`ai-check` and `humanizer-es` verified), all interactive controls keyboard-focusable, real copy verified via `WEB_COPY` / semantic HTML.
