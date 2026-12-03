---
name: google-seo-algorithm-expert
description: "World-class Google Search algorithm specialist and YAMP live SEO potentiator (zero coupling to src/). Tracks 22 official Google Search Central docs with section-level rule diffing, Search Quality Rater Guidelines PDF updates, Google Search Status Dashboard Core/Spam rollouts, Docs Updates RSS, Search Central Blog, and Search Engine Roundtable volatility. Runs a two-layer audit: (1) static read-only checks over src/ (sitemap, routes, hreflang, schema, PremiumOverlay, blog internal links), and (2) live HTTP production crawl & SERP competitor comparison of https://yamp.la (canonical, hreflang reciprocity, JSON-LD parsing, SSR word count/thin content, Core Web Vitals signals), paired with GSC + GA4 to push yamp.la to #1 rankings."
metadata:
  version: 3.0.0
  isolation: standalone
---

# YAMP Google Search Algorithm Expert & Live SEO Potentiator (v3.0)

Módulo experto 100% desacoplado en `/home/josue/yamp/.agents/skills/google-seo-algorithm-expert/`. Su misión es doble:
1. Mantener conocimiento vivo, actualizado al día y profundo de **cómo funciona y cambia el algoritmo de Google Search** (`sources.json` + [google-ranking-playbook.md](references/google-ranking-playbook.md)).
2. Ejecutar una **segunda capa de auditoría técnica, semántica y en vivo sobre `https://yamp.la`** (y compararla lado a lado con los #1 actuales en SERP) + cruzarla con GSC y GA4 para producir un plan exacto que lleve a `yamp.la` a los primeros puestos.

---

## Arquitectura del Experto (3 Capas)

### Capa 1 — Oráculo Vivo del Algoritmo de Google
- **22 Guías Oficiales (`sources.json` con `?hl=en`):** Search Essentials, SEO Starter Guide, Helpful People-First Content, Ranking Systems Guide, Spam Policies, AI Features & AI Mode, `hreflang` / Multi-Regional Sites, Crawling Overview, Sitemaps, Canonicals, Robots Meta/X-Robots-Tag, JavaScript SEO (SSR), Structured Data Intro, `SoftwareApplication` Schema, `FAQPage`, `BreadcrumbList`, Core Web Vitals, Page Experience, Title Links, Snippets y Google Discover.
- **Section-Level Rule Diffing:** No solo compara un hash global; guarda el hash de cada sección (`<h2>`) en `knowledge/google-db.json` para identificar **exactamente qué apartado o regla cambió Google** entre corridas.
- **Rollouts y Volatilidad en Tiempo Real:** Docs Updates RSS, Google Search Central Blog, Google Search Status Dashboard (`incidents.json` para Core/Spam Updates), Search Engine Roundtable RSS y verificación `HEAD` de cambios en el PDF oficial de *Search Quality Rater Guidelines* (E-E-A-T).

### Capa 2 — Auditor & Potenciador SEO Dual sobre YAMP (`google-algorithm-auditor.mjs`)
- **Capa 2A (Código `src/` en solo lectura):** Verifica cobertura de `routes.ts` en `sitemap.ts`, helpers de `alternates` y `getToolJsonLd`, presencia de JSON-LD invisible legal (`WebApplication` + `BreadcrumbList` vía `<ToolSeoBlock />`, respetando la regla de **Canvas 100% Limpio estilo iLovePDF sin footer ni guías visibles debajo**), ausencia de muros `<PremiumOverlay />` al aterrizar, conteo real de enlaces internos desde blog/hub y detección de **oportunidades programáticas long-tail**.
- **Capa 2B (Producción EN VIVO `https://yamp.la` o `--base-url=http://127.0.0.1:3500` + Benchmark SERP):**
  - Valida `/robots.txt`, `/sitemap.xml` y **prueba fugas de rutas cross-idioma** (`/{other_lang}/{spanish_slug}` como `/en/unir-pdf` DEBE devolver `308`, jamás `200` duplicado!).
  - Audita URLs reales de producción (status HTTP, redirects, TTFB ms, `<title>` chars, `<meta description>` chars, `canonical` exacto, reciprocidad `hreflang` `es`/`en`/`pt`/`x-default`, detección de `noindex`, parsing real del JSON-LD emitido, conteo de `<h1>`, **palabras SSR visibles para detectar Thin Content**, páginas E-E-A-T `/seguridad`/`/privacidad`/`/contacto`/`/business`).
  - Compara las URLs clave de `yamp.la` (`/es/unir-pdf`, `/es/comprimir-pdf`, `/es/pdf-a-word`) **contra los #1 de iLovePDF y Smallpdf en vivo** (TTFB, palabras SSR, cantidad de H2, esquemas JSON-LD) y calcula un **SEO Readiness Score (0–100)**.
  - Soporta `--all` (auditar todo el sitemap), `--base-url=http://127.0.0.1:3500` (probar cambios locales antes de desplegar) y `--psi` (PageSpeed Insights).

### Capa 3 — Telemetría Real (`sc-domain:yamp.la` + GA4 `properties/552052864`) + `search_web`
- Cruza los hallazgos técnicos con **Google Search Console** y **GA4** (`ga-gsc-growth-audit`) y busca con `search_web` análisis recientes de Core/Spam Updates o AI Overviews cuando el radar detecte cambios o rollouts activos.

---

## Protocolo Obligatorio de Ejecución

### Paso 1 — Leer el Playbook del Algoritmo y correr el Auditor v2.0
1. Lee [references/google-ranking-playbook.md](references/google-ranking-playbook.md) si vas a diagnosticar caídas, diseñar landings o planear clústeres.
2. Ejecuta el recolector/auditor (usa `--all` cuando hagas auditoría completa mensual o post-deploy):
```bash
node /home/josue/yamp/.agents/skills/google-seo-algorithm-expert/scripts/google-algorithm-auditor.mjs
```

### Paso 2 — Leer los 2 Reportes Generados
1. `/home/josue/yamp/.agents/skills/google-seo-algorithm-expert/reports/GOOGLE-ALGORITHM-INTELLIGENCE.md`
2. `/home/josue/yamp/.agents/skills/google-seo-algorithm-expert/reports/YAMP-SEO-POTENTIATOR-AUDIT.md`

### Paso 3 — Validar Datos Reales Propios (GSC + GA4) y Volatilidad Externa
1. En **GSC (`sc-domain:yamp.la`)**:
   - `list_sitemaps` para contrastar URLs enviadas vs indexadas.
   - `inspect_url` en páginas estrella o recién corregidas (`/es/unir-pdf-y-word`, `/es/pdf-a-word`, `/es/unir-pdf`, `/es/comprimir-pdf`, `/es/blog`) para verificar si pasan de `Crawled - currently not indexed` / `URL is unknown to Google` a `Submitted and indexed`, y revisar `referringUrls` en busca de rutas heredadas o cruzadas.
2. En **GA4 (`properties/552052864`)**:
   - Segmentar por `Organic Search` + `engagedSessions` + `tool_started` / `tool_completed` / `sign_up` para medir qué landings orgánicas convierten mejor y cuáles sufren rebote.
3. Si hay un Core/Spam Update activo o cambio detectado en `GOOGLE-ALGORITHM-INTELLIGENCE.md`, complementar con `search_web` (ej. análisis del update actual en Google Search Central / Search Engine Roundtable).

### Paso 4 — Entregable Obligatorio al Usuario (Plan para Subir al #1)
Siempre entregar en orden de impacto directo al ranking:
1. **Estado del Algoritmo Hoy:** Updates activos, cambios detectados en guías de Google y su impacto específico en sitios de herramientas PDF/Imagen.
2. **Diagnóstico Dual de `yamp.la` (Score + Fallos En Vivo vs Competencia #1):** Qué bloquea indexación/ranking hoy en HTML SSR, Schema, `hreflang`, Thin Content, Enlazado Interno o velocidad.
3. **Top 5 Palancas Accionables Inmediatas:** Qué archivo o página exacta optimizar (título, contenido SSR, FAQ, artículo puente de blog o mejora de E-E-A-T/CWV) + métricas esperadas en GSC/GA4.

## Eliminación limpia
```bash
rm -rf /home/josue/yamp/.agents/skills/google-seo-algorithm-expert
```
