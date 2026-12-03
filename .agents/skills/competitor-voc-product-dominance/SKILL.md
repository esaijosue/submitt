---
name: competitor-voc-product-dominance
description: "Elite competitor intelligence, multi-channel Voice-of-Customer (VoC), and product superiority strategist for YAMP (zero coupling to src/). Monitors 9 rivals (iLovePDF, Smallpdf, Adobe Acrobat Online, Sejda, PDF Candy, PDFgear, Stirling-PDF, BentoPDF, PDF24), ingests deduplicated 1-3 star complaints from BOTH Apple App Store (6 countries) and Google Play Store (MX/ES/BR/US), audits real paywalls/limits and recursive sitemaps + HTML tool catalogs, mines GitHub disruptor feature requests and WASM/OCR engines, and mandates Trustpilot/Reddit/Chrome Web Store/G2 research + GA4/GSC cross-checks to generate per-competitor battlecards and product specs that surpass rivals and win their users."
metadata:
  version: 4.0.0
  isolation: standalone
---

# YAMP Competitor VoC & Product Dominance War-Room (v4.0 — 0 Acoplamiento)

Módulo autónomo en `/home/josue/yamp/.agents/skills/competitor-voc-product-dominance/`. Su misión NO es solo listar qué hacen los competidores, sino **entender al 100% qué quieren sus clientes, qué odian, dónde fallan los incumbentes y diseñar un producto superior que haga que los usuarios prefieran a YAMP**.

---

## Qué recolecta y analiza automáticamente (`collector.mjs` v3.0)

1. **Voz del Cliente Canal Web + Multi-Tienda (Sin sesgo móvil):**
   - Monitorea **Chrome Web Store** (usuarios activos reales y rating de extensiones de `iLovePDF`, `Smallpdf`, `Adobe Acrobat`), **Google Play Store** (`MX`, `ES`, `BR`, `US`), **Apple App Store** (`mx`, `es`, `br`, `us`, `co`, `ar`) y evidencia Web verificada de **Trustpilot / Reddit**, deduplicado y separado por canal (`Web/PC` vs `Móvil`) y por **competidor individual × motivo de fuga**.
2. **Matriz Mystery-Shopper de Fricción + Detector de Paywalls:**
   - Compara límites gratis diarios, topes MB, trampas de tarjeta/trial, privacidad local WASM (`0` subida al servidor), flujos mixtos Word+PDF, compresión por peso exacto y OCR gratis frente a 9 competidores.
3. **Auditoría Interna de Capacidades de YAMP (`auditYampProductCapabilities` + `scanYampGaInstrumentation`):**
   - Inspecciona en solo lectura `package.json` y `src/` para verificar motores activos (`pdf-lib`, `pdfjs-dist`, `sharp`, OCR `tesseract`, `mupdf`), compresión por peso objetivo, presencia de extensión Chrome y cobertura GA4 `tool_started` (**36/36** herramientas en `app/`, `modules/` y `components/`).
4. **Innovación Técnica y Disruptores (GitHub Issues + Search + npm + HN filtrado):**
   - Extrae feature requests más votados/comentados en `Stirling-PDF`, `BentoPDF`, `Gotenberg`, `pdfme` y `embed-pdf-viewer`, más librerías WASM/OCR emergentes (filtrando ruido no relacionado a PDF/documentos).
5. **Brechas Reales vs Telemetría Interna de YAMP (solo lectura sobre `src/`):**
   - Cruza el catálogo real de YAMP (`36` herramientas + blog) y verifica qué herramientas tienen o les falta tracking `tool_started` en código.

---

## Protocolo Obligatorio de Inteligencia Completa (2 Capas)

### Paso 1 — Leer el Framework y correr el Recolector v3.0
1. Consulta [references/dominance-framework.md](references/dominance-framework.md).
2. Ejecuta:
```bash
node /home/josue/yamp/.agents/skills/competitor-voc-product-dominance/scripts/collector.mjs
```

### Paso 2 — Leer los Dossiers Generados
1. `/home/josue/yamp/.agents/skills/competitor-voc-product-dominance/reports/COMPETITOR-DOMINANCE-REPORT.md` (Battlecards por competidor, matriz de quejas 2D, paywalls reales e innovaciones).
2. `/home/josue/yamp/.agents/skills/competitor-voc-product-dominance/reports/PRODUCT-SEO-BACKLOG.md`
3. `/home/josue/yamp/.agents/skills/competitor-voc-product-dominance/reports/YYYY-MM-DD-raw.md`

### Paso 3 — OBLIGATORIO: Completar Voz del Cliente Web con `search_web` + Cruce GA4/GSC
Ningún reporte está completo sin la voz de usuarios **Web / Escritorio** (que no califican en tiendas móviles y cuyos portales bloquean scrapers):
1. Ejecuta búsquedas `search_web` de `targets.json > search_web_playbooks`:
   - **Trustpilot** (cobros sorpresa, cancelaciones, soporte de Smallpdf, iLovePDF, Sejda, Adobe).
   - **Reddit** (`r/pdf`, `r/software`, `r/freelance` -> por qué buscan alternativas y qué eligen).
   - **Chrome Web Store & G2/Capterra** (fricción de extensiones y equipos B2B).
2. Cruza con **GA4** (`properties/552052864`) y **GSC** (`sc-domain:yamp.la`) vía `ga-gsc-growth-audit` para ver qué herramientas de YAMP ya atraen usuarios pero pierden conversión, vs qué herramientas faltan.

### Paso 4 — Entregable al Usuario (Para Estar Por Encima de la Competencia)
Entregar siempre 4 bloques concretos:
1. **Battlecard por Rival (`iLovePDF`, `Smallpdf`, `Adobe`, `Sejda`, `PDFgear`, `PDF24`):** Qué ama y qué odia su gente hoy + exactamente cómo superarlos.
2. **Innovaciones en Herramientas que YAMP YA Tiene:** Mejoras UX/calidad/velocidad para convertir herramientas actuales en la mejor opción del mercado.
3. **Nuevas Herramientas de Mayor Captura:** Qué construir siguiente según quejas reales + demanda de mercado + viabilidad WASM `$0` o servidor.
4. **Ángulos de Ataque Comercial & SEO:** Landings comparativas (`yamp vs Smallpdf/iLovePDF`), copy anti-dark-patterns y mejoras de conversión.

## Eliminación limpia (0 acoplamiento)
```bash
rm -rf /home/josue/yamp/.agents/skills/competitor-voc-product-dominance
```
