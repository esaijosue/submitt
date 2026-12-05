# ESTRATEGIA SEO Y EDITORIAL DEL BLOG — SUBMITT

Estas reglas son OBLIGATORIAS al crear o actualizar cualquier artículo en `web/blog/` o modificar `web/blog.html`.

## 0. Fase Previa Obligatoria: Investigación Autónoma de Demanda y SERP (Antes de Redactar)
PROHIBIDO elegir un tema o redactar a ciegas, y prohibido pedir al usuario CSVs o investigaciones manuales: el agente realiza toda la investigación de forma autónoma antes de escribir:
1. **Investigación de intención y voz real del candidato**: ejecutar búsquedas en `search_web` sobre la consulta objetivo y foros locales (ej. `r/PERU`, `r/Lima_Peru`, blogs de portales en Perú/Latam) para recoger dudas reales, términos exactos usados por postulantes y objeciones frecuentes. Si existe acceso configurado de Search Console/GA4 propio del proyecto (respetando aislamiento), cruzar impresiones reales.
2. **Análisis del Top 5 en Google (SERP)**: buscar la consulta objetivo antes de escribir para identificar:
   - Qué dominios rankean hoy (portales de empleo como Computrabajo/Bumeran/Indeed, medios como Gestión/El Comercio, blogs de CV como Canva/Zety/LiveCareer).
   - Qué formato premia Google para esa búsqueda (guía paso a paso, ejemplos listos para copiar, tabla comparativa o lista de errores).
   - Qué dudas exactas dejan sin responder (ej. sueldos en soles vs. dólares, AFP/ONP, filtros reales de Perú/Latam que blogs españoles o genéricos ignoran).
3. **Regla de Information-Gain**: definir en una frase qué aporta el artículo de Submitt que los resultados actuales del Top 5 no tienen (ej. cálculo real de planilla en Perú, prueba práctica en Bloc de notas, tabla exacta por régimen o ejemplos copiables adaptados a Computrabajo/Bumeran). Si no hay ángulo superior claro, no se redacta.

## 1. Arquitectura de URL, Título y Metadatos (On-Page SEO)
- **Slug de URL**: minúsculas, separado por guiones, sin tildes, sin años ni números cambiantes (ej. `cv-formato-ats-computrabajo-bumeran`), servido limpio en `/blog/<slug>`.
- **Title Tag (`<title>`)**:
  - Longitud recomendada: 50 a 60 caracteres antes del sufijo de marca (ideal `<= 65` caracteres totales).
  - Palabra clave principal al inicio: `[Consulta principal]: [beneficio concreto] | Submitt` (evitar repeticiones tipo `| Blog Submitt` si excede el ancho).
  - Alineado estrechamente con el `<h1>` para evitar que Google lo reescriba.
- **Meta Description**:
  - 145 a 160 caracteres. Incluye la palabra clave principal, qué resuelve la guía y una razón clara para hacer clic.
- **Directivas de Rastreo y Canónica**:
  - `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />`
  - `<link rel="canonical" href="https://submittcv.com/blog/<slug>" />`
- **Open Graph y Twitter Cards**:
  - `og:type="article"`, `og:locale="es_PE"`, `og:site_name="Submitt"`, `og:title`, `og:description`, `og:url`.
  - `og:image`, `og:image:width="1280"`, `og:image:height="720"`, `og:image:alt`, `twitter:card="summary_large_image"`, `twitter:title`, `twitter:description`, `twitter:image`.
  - `article:published_time`, `article:modified_time`, `article:section`, y `article:tag`.

## 2. Datos Estructurados (JSON-LD `@graph`)
- Incluir un único bloque `<script type="application/ld+json">` con `"@context": "https://schema.org"` y `"@graph"`:
  1. `BlogPosting` (con `headline`, `description`, `inLanguage: "es"`, `articleSection`, `keywords`, `datePublished`, `dateModified`, `image` como `ImageObject` con `url`, `width: 1280`, `height: 720`, `author` y `publisher` con `logo`, y `mainEntityOfPage`).
  2. `BreadcrumbList` con 3 niveles exactos: `Inicio` (`/`), `Blog` (`/blog`), y título del artículo (`/blog/<slug>`).
- **Nota sobre rich results**: No depender de `FAQPage` ni `HowTo` en JSON-LD esperando rich snippets (Google los retiró), pero sí mantener la sección visible `## Preguntas frecuentes` en HTML para capturar "Otras preguntas de los usuarios" y respuestas en motores generativos (AI Overviews, ChatGPT, Perplexity).

## 3. Estructura de Contenido (Google + AEO / GEO)
- **Un solo `<h1>` por página** con la keyword principal.
- **Primeros 100 palabras**: plantear el problema real con el término principal y dar una respuesta útil sin introducciones genéricas.
- **Tabla de contenidos (`.l-article-toc`)**: enlaces internos `#ancla` hacia los `<h2>` principales para mejorar escaneabilidad y sitelinks internos.
- **Bloques extractables (AEO/GEO)**:
  - Después de cada `<h2>` con formato de pregunta o guía, abrir con un párrafo directo de 40 a 60 palabras antes de profundizar.
  - Incluir al menos **una tabla comparativa (`.l-article-table-wrap`)** o checklist numerado por artículo cuando el tema compare formatos, cálculos o decisiones.
  - Incluir una nota destacada (`.l-article-note`) con regla práctica o referencia numérica verificable.
  - Cerrar el cuerpo con `## Preguntas frecuentes` (3 a 4 preguntas reales formuladas como las busca el usuario en Google).
- **E-E-A-T y frescura**: mostrar fecha visible de publicación/actualización (`<time datetime="YYYY-MM-DD">`), atribución editorial (`Equipo Submitt`) y enlaces contextuales al producto (`/`, `/#como-funciona`, `/login?mode=register`).

## 4. Enlazado Interno y Cero Páginas Huérfanas
- Todo artículo nuevo debe incluir:
  - Mínimo **2 enlaces internos contextuales** dentro del texto hacia otros artículos del blog o hacia la landing principal (`/`).
  - Bloque final de artículos relacionados (`.l-related-grid` o `.l-article-next`) enlazando a las guías hermanas.
- Al publicar un artículo, actualizar obligatoriamente en el mismo cambio:
  1. `web/blog.html`: colocar SIEMPRE el artículo más reciente como artículo principal destacado (`.l-blog-featured`), empujar los anteriores en orden cronológico descendente dentro de `.l-blog-grid` (los más antiguos al final) y mantener sincronizado el orden del `ItemList` en JSON-LD.
  2. `web/sitemap.xml`: nueva entrada `<url>` con `<lastmod>` del día y `<priority>0.8</priority>`.
  3. `web/llms.txt`: incluir la nueva guía en la lista de recursos públicos.
  4. `tests/run-tests.mjs`: agregar `/blog/<slug>` y `/public/blog/<slug>` a las aserciones HTTP 200.

## 5. Redacción Humana y Reglas Visuales
- Aplicar las reglas de `.agents/skills/humanizer-es/SKILL.md`:
  - **Cero rayas (`—`)** y **cero comillas tipográficas (`“”‘’`)**; usar comillas rectas (`"`).
  - **Cero relleno de IA** ("en el competitivo mundo laboral", "hoy en día", "es clave destacar", listas forzadas de tres elementos).
  - Mezclar frases cortas con explicaciones concretas de Perú y Latinoamérica (planilla, AFP/ONP, quinta categoría, Computrabajo, Bumeran, Canva, ATS).
- Respetar `.agents/rules/standards.md`: peso tipográfico máximo `600` (`font-weight <= 600`) en cualquier estilo nuevo.
