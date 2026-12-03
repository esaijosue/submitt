# Playbook Experto del Algoritmo de Google Search (YAMP Edition)

Este documento resume la mecánica real de posicionamiento de Google Search para sitios de herramientas SaaS multilingües (`yamp.la` en `es`, `en`, `pt`) combinando la documentación oficial de Google Search Central, las *Search Quality Rater Guidelines* (E-E-A-T), y las dinámicas confirmadas de sistemas de ranking.

---

## 1. Arquitectura Real de los Sistemas de Ranking de Google

Google no usa un "único algoritmo", sino una cascada de sistemas que filtran, evalúan calidad y reordenan candidatos:

1. **Rastreo y Renderizado (Crawling & WRS / Web Rendering Service):**
   - Next.js SSR debe entregar el **contenido principal (H1, dropzone, pasos de uso, beneficios, FAQs, enlaces internos, JSON-LD, canonical y hreflang) en el HTML inicial** sin depender de `useEffect` ni de interacción del usuario.
   - Si una página tarda o devuelve HTML pobre (`< 250` palabras útiles visibles o todo envuelto en un muro de login), entra en **`Crawled - currently not indexed` (Rastreada: actualmente sin indexar)** porque Google decide que no aporta suficiente valor diferencial frente a lo que ya tiene indexado (`iLovePDF`, `Smallpdf`, `Adobe`).

2. **Clasificador Site-Wide de Contenido Útil + Política de Canvas Limpio (Enfoque A en YAMP):**
   - YAMP mantiene las **páginas de herramientas 100% limpias (solo Header + H1 + Subtítulo + Canvas/Dropzone, sin Footer ni secciones de texto/FAQ debajo)** al estilo `iLovePDF`.
   - **Prohibido ocultar texto SEO para bots (`display:none`, `opacity:0`, `cloaking`)**, ya que viola las *Spam Policies* oficiales de Google.
   - El posicionamiento en páginas de herramientas se gana mediante:
     - **Navboost:** uso inmediato en pantalla completa sin muros previos ni scroll.
     - **JSON-LD invisible oficial:** `WebApplication` + `BreadcrumbList` (sin `FAQPage` invisible).
     - **Contenido profundo y clústeres en `/blog/...`:** guías de `800–1500` palabras, comparativas y tutoriales que distribuyen PageRank interno hacia las URLs limpias de cada herramienta.

3. **Señales de Satisfacción de Usuario (Navboost / Pogo-Sticking / Engagement):**
   - Cuando un usuario busca *"unir pdf y word"*, hace clic en `yamp.la`, **termina su tarea y NO vuelve atrás a Google a hacer clic en iLovePDF**, Google aprende que tu resultado resolvió la intención (`good click`).
   - Cuando un usuario entra y choca inmediatamente con un `<PremiumOverlay />` o un paywall sorpresa, rebota en 5 segundos de vuelta a Google (`pogo-sticking`) -> Google hunde la página en el ranking.
   - **Implicación directa para YAMP:** Permitir que el usuario cargue archivos, ordene páginas y pruebe la herramienta antes del login es tanto una victoria de conversión como una señal directa de ranking.

4. **Autoridad Temática y Flujo Interno de PageRank (Topical Authority + Internal Linking):**
   - Google evalúa cuánta profundidad temática cubre un sitio alrededor de un clúster (`unir pdf`, `pdf a word`, `firmar pdf`, `comprimir pdf`) y cómo fluye la autoridad interna desde Home, Header/Footer y Artículos informacionales hacia las páginas transaccionales.
   - Una herramienta huérfana (0 artículos de blog apuntándole con anchor text variado y relevante) compite con un brazo atado frente a sitios con 10–30 guías interconectadas.

5. **SEO Internacional Estricto (`hreflang` + `canonical`):**
   - En YAMP (`es`, `en`, `pt`), cada página DEBE tener:
     - `<link rel="canonical">` auto-referenciado exacto al URL actual (`https://yamp.la/{lang}/{slug_localizado}`).
     - `<link rel="alternate" hreflang="...">` bidireccionales completos para `es`, `en`, `pt` y `x-default` apuntando al equivalente exacto en cada idioma, nunca a páginas rotas ni con redirects `307`/`301`.

6. **Datos Estructurados (`Schema.org`) para Herramientas & AI Overviews:**
   - **Elegibilidad de Rich Results vs Comprensión Semántica:**
     - `SoftwareApplication` / `WebApplication`: declara `name`, `url`, `applicationCategory: "UtilitiesApplication"`, `operatingSystem: "All"`, `offers` (`price: "0"`, `priceCurrency: "USD"`), y cuando exista reseña verificada real, `aggregateRating`.
     - `BreadcrumbList`: ayuda a Google a mostrar jerarquía limpia en el SERP.
     - `FAQPage` y `HowTo`: aunque Google restringió los rich snippets visuales de FAQ a sitios de autoridad/gobierno/salud, **siguen siendo oro puro para AI Overviews, AI Mode y extracción de respuestas**, siempre que el texto esté visible en el HTML del usuario (nunca oculto solo en JSON-LD).

7. **E-E-A-T y Confianza Transaccional (Search Quality Rater Guidelines):**
   - En herramientas donde la gente sube contratos, DNI, nóminas o facturas, Google exige señales explícitas de confianza (**Trust**): páginas reales de Seguridad, Privacidad (cuándo se borran archivos / qué corre 100% local en navegador), Términos, Contacto verificable, Precios claros sin cobros ocultos y Autoría/Empresa visible.

8. **Core Web Vitals (LCP <= 2.5s, INP <= 200ms, CLS <= 0.1):**
   - Actúan como desempate competitivo y afectan directamente la retención inicial. Evitar hidratación pesada de librerías PDF/Canvas antes de pintar el hero y el dropzone; diferir scripts de terceros (analytics, Google Picker, Dropbox) tras interacción o `afterInteractive`.

---

## 2. Matriz Diagnóstico Rápido (`Síntoma en GSC -> Causa en Google -> Acción en YAMP`)

| Síntoma observado | Qué está diciendo el algoritmo | Acción prioritaria |
|---|---|---|
| `Crawled - currently not indexed` en herramientas | Thin content SSR, duplicidad entre idiomas o falta de enlaces internos / autoridad de dominio | Subir texto útil visible en HTML SSR (>= 500 palabras únicas con casos de uso + FAQ), enlazar desde >= 2 artículos de blog y Home/Footer |
| Posición `6–15` con CTR `< 2.5%` | Title/Description genéricos sin gancho diferencial ni idioma exacto del buscador | Reescribir `<title>` y `meta description` con beneficio claro (*"Gratis, sin registro previo, 100% en tu navegador"* o *"Unir Word y PDF directo"*), alinear H1 con la query |
| Rebote rápido tras clic orgánico | Fricción inmediata al entrar (muros, lentitud, dropzone escondido debajo del fold) | Dropzone visible above-the-fold sin muros previos; medir LCP móvil y `tool_started` |
| Tráfico orgánico cae tras Core Update | Déficit de Helpful Content, E-E-A-T o competencia superó calidad/amplitud del clúster | Auditar diff de políticas de Google, reforzar E-E-A-T en landing + clústeres de guías prácticas |
| Solo indexa `/es/` pero no `/en/` o `/pt/` | Fallo de reciprocidad `hreflang`, sitemap parcial o contenido poco localizado en EN/PT | Verificar reciprocidad 200 OK de `hreflang` + traducción real idiomática (no literal) y enlaces internos por idioma |
