# Plan Maestro Etapa 1 — Submitt a S/ 15,000 – S/ 20,000 en 90 días (Versión Definitiva)

> **Reglas inviolables de este plan (tus restricciones reales):**
> 1. **Cero dependencia de grabar videos diarios:** solo se graban **1 a 2 demos cortos de pantalla (30s, sin cámara)** una única vez. Todo el crecimiento diario corre por texto, producto, terceros (creadores a comisión) y venta directa B2B.
> 2. **Cero riesgo de caja en publicidad:** **S/ 0 en pauta en Mes 1 y Mes 2**. La pauta queda estrictamente como **última opción en Mes 3** (máximo **S/ 5 – S/ 10/día** en retargeting puro con dinero ya ganado por Submitt y kill-switch a los 7 días).
> 3. **Cero suscripciones ni herramientas pagas nuevas:** todo el stack de diseño, analítica, email, pagos y crecimiento usa herramientas gratuitas open-source o infraestructura que ya pagas hoy.
> 4. **Diseño web natural (cero estética IA):** se instalan skills open-source gratuitos de diseño (`pbakaus/impeccable` + `anthropics/frontend-design`), se eliminan todos los mockups falsos CSS y se rediseña con capturas reales del producto y copy humano auditado.

---

## 1. Diagnóstico completo (Negocio + Producto + Web actual)

### 1.1 Realidad financiera verificada en producción (`docs/ESTRATEGIA_NEGOCIO_TOKENS.md`)
- **Costo API real medido (`gemini-3.5-flash`):** `S/ 0.088` promedio por postulación (`S/ 0.100` con colchón).
- **Comisión Mercado Pago Perú:** `4.12% + S/ 1.18` por transacción aprobada.
- **Márgenes actuales B2C (al 100% de consumo):**
  - Free (`10` única vez): `-S/ 0.88` a `-S/ 1.00` (costo de adquisición).
  - Starter (`S/ 15` · 60 envíos): neto `S/ 13.20` → margen **`+S/ 7.20` a `+S/ 7.92`** (55–60%).
  - Plus (`S/ 25` · 120 envíos): neto `S/ 22.79` → margen **`+S/ 10.79` a `+S/ 12.23`** (47–54%).
  - Pro (`S/ 35` · 180 envíos): neto `S/ 32.38` → margen **`+S/ 14.38` a `+S/ 16.54`** (44–51%).
- **Conclusión financiera crítica:** vendiendo solo S/ 15–S/ 35 necesitas **~700–900 compras individuales** (7,000–12,000 usuarios activos en PC). Sin pauta ni fábrica diaria de videos propios, **es matemáticamente imposible llegar a S/ 15k–20k en 90 días solo con B2C de ticket S/ 22.50**. Necesitas **subir el ticket medio (Pack S/ 79)**, **cerrar paquetes B2B (S/ 650–S/ 1,600 por operación)** y **tercerizar el video a creadores que cobran 30% solo cuando venden**.

### 1.2 Diagnóstico brutal del diseño web actual (`web/index.html`) — por qué hoy se nota "hecho por IA" y pierde ventas
Revisión directa del HTML/CSS actual:
1. **Dos mockups falsos de navegador seguidos (`l-chrome-canvas` líneas 181–221 y `l-browser` líneas 254–293):** ambos con las clásicas 3 bolitas de Mac hechas en CSS, cajas grises genéricas y hasta un dato viejo (`5 créd.` cuando el plan gratis da `10`). Nada grita más *"template de IA"* que reemplazar el producto real por cajas inventadas con CSS.
2. **Copy con muletillas de IA:** líneas 229–230 dicen *"Una forma refrescante de buscar empleo"* y *"piloto automático 🚀"* (emoji de cohete + frase de marketing genérico).
3. **Fuga del 58% del tráfico (móvil):** Computrabajo y Bumeran reciben ~58% de tráfico desde celular, pero el botón principal del Hero (`Añadir a Chrome`) lleva directo a Chrome Web Store, donde un usuario en celular **no puede instalar nada** y rebota para siempre.
4. **Cero prueba tangible de producto ni confianza de pago:** no hay capturas reales de Submitt respondiendo un formulario real en Bumeran/Computrabajo, ni logos visuales de Yape / Visa / Mastercard / Mercado Pago en Precios, ni calificación/enlace de respaldo de Chrome Web Store.
5. **Cero rutas de monetización avanzada:** no existen `/evaluar-cv` (captura móvil), `/alianzas` (B2B), Pack S/ 79, códigos de creador (`?ref=`), referidos en `/cuenta` ni vouchers por lote en `/admin`.

---

## 2. Cómo resolver el diseño web a S/ 0 (Skills gratuitos + proceso real)

No vamos a improvisar diseño ni pagar herramientas cerradas. En el **Sprint 0** instalamos y aplicamos un pipeline de diseño real, 100% gratuito:

1. **Instalar 2 skills open-source de diseño en `.agents/skills/` (S/ 0):**
   - **`pbakaus/impeccable` (Apache 2.0, gratis):** framework profesional anti-AI-slop con `DESIGN.md` propio del proyecto y pasadas obligatorias de `/critique` (auditoría visual), `/distill` (quitar ruido/tarjetas repetitivas), `/typeset` y `/polish`.
   - **`anthropics/skills/frontend-design` (open-source, gratis):** obliga a definir dirección editorial real y sistema de tokens antes de tocar una línea de HTML/CSS, eliminando layouts genéricos de plantilla.
   - **Opcional sin costo:** si inicias sesión gratuita en el plugin **Mobbin** (ya instalado en tu Antigravity), también podemos sacar patrones exactos de apps reales (Linear, Loom, Clay, Raycast). Si no quieres crear cuenta en Mobbin, `impeccable` + `frontend-design` + nuestros skills `cro`, `copywriting`, `humanizer-es` y `ai-check` bastan al 100%.
2. **5 reglas visuales concretas para el rediseño de `submittcv.com`:**
   - **Cero mockups CSS falsos:** en el Hero y en *Cómo funciona* van **capturas reales de alta nitidez** de Chrome con Submitt abierto sobre Bumeran y Computrabajo (reales, recortadas limpiamente) + el reproductor limpio de tu único video demo de 30s (mute/loop o play en 1 clic).
   - **Tipografía y jerarquía editorial:** mantener `font-weight <= 600` (regla del repo), eliminar emojis en títulos/subtítulos, eliminar tarjetas decorativas vacías y usar espaciado real asimétrico donde cada sección responde una objeción de compra.
   - **Experiencia inteligente por dispositivo:** en PC muestra *"Añadir a Chrome gratis (10 envíos)"*; en celular muestra automáticamente **"Evalúa tu CV gratis en 15 segundos"** (`/evaluar-cv`) + botón *"Enviarme el link para instalar en mi PC"*.
   - **Confianza peruana/LATAM real:** franja limpia con logos de Yape, Visa, Mastercard y Mercado Pago junto a Precios, más bloque de garantía real (*"Si el aviso cerró o aparece CAPTCHA y cancelas, el crédito vuelve solo"*).
   - **Auditoría doble antes de publicar:** toda frase pasa por `ai-check` + `humanizer-es`, y la vista desktop (1440px) y móvil (390px) se verifica visualmente en navegador real antes de desplegar.

---

## 3. Arquitectura de 4 Motores para facturar S/ 15,000 – S/ 20,000 en 90 días

Rebalanceada al 100% para operar **sin grabar videos diarios** y **sin quemar presupuesto en anuncios**:

```mermaid
flowchart LR
  M1["Motor 1: B2B Packs por Lote<br/>Texto LinkedIn/WhatsApp + 3 licencias demo<br/>Meta: S/ 7,500 - S/ 10,000"] --> TOT["META ETAPA 1 (90 DIAS)<br/>S/ 16,850 - S/ 22,850 brutos<br/>Margen neto: ~S/ 9,750 - S/ 13,250"]
  M2["Motor 2: Creadores Comision 30%<br/>Ellos graban los videos · CAC 100% variable<br/>Meta: S/ 5,200 - S/ 6,900"] --> TOT
  M3["Motor 3: /evaluar-cv + Pack S/ 79 + Texto/SEO<br/>Grupos FB/TG/LinkedIn + Referidos + Email<br/>Meta: S/ 4,150 - S/ 5,950"] --> TOT
  M4["Motor 4 (Solo Mes 3 · Opcional)<br/>Retargeting S/ 5-10/dia al Pack S/ 79<br/>Extra: +S/ 630 - S/ 1,185"] -.-> TOT
```

| Motor | Canal / Mecánica (sin videos diarios tuyos) | Meta 90 días | Ticket prom. | Facturación bruta | Costo directo | Margen neto |
|---|---|---:|---:|---:|---:|---:|
| **1. B2B por Lote (Prioridad #1 de caja)** | Prospección directa por texto (LinkedIn + WhatsApp + email) a asesores de CV, escuelas de diplomados (SST/minería/gestión/TI), bootcamps e institutos. **0% comisión MP** (transferencia/Yape). | **8 – 10 cierres** (5 asesores × S/ 650–750 + 3–5 escuelas × S/ 1,200–1,600) | S/ 950 | **S/ 7,500 – S/ 10,000** | ~36% (API) | **S/ 4,800 – S/ 6,400** |
| **2. Micro-Creadores 30% Comisión** | Reclutas por texto a 150 micro-creadores de empleabilidad (Perú/MX/CO). **Ellos graban los videos** usando tu cuenta Pro gratis + guiones listos; pagas 30% solo sobre venta cobrada. | **15 – 22 creadores activos** → 160–220 planes + 20–30 Packs S/ 79 | S/ 29 mix | **S/ 5,200 – S/ 6,900** | ~55% (MP + API + 30%) | **S/ 2,340 – S/ 3,100** |
| **3. `/evaluar-cv` + Pack S/ 79 + Comunidades + SEO + Referidos** | Posts de texto/carrusel en grupos de Facebook/Telegram/WhatsApp/LinkedIn de empleo + SEO (Perú/MX/CO) + referidos (`+15 envíos`) → entran a `/evaluar-cv` (móvil y PC) → upsell al **Pack S/ 79** + emails automáticos. | **35 – 50 Packs S/ 79** + **60 – 90 planes B2C** | S/ 44 mix | **S/ 4,150 – S/ 5,950** | ~37% (MP + API) | **S/ 2,610 – S/ 3,750** |
| **4. Retargeting S/ 5–S/ 10/día (Última opción · Mes 3)** | Solo con dinero ya facturado, solo a quienes usaron `/evaluar-cv` o crearon cuenta sin pagar, vendiendo Pack S/ 79. Kill-switch: si en 7 días (S/ 50–70) no trae ≥ 2 ventas, se apaga. | 8 – 15 ventas | S/ 79 | **+S/ 630 – S/ 1,185** | ~35% + S/ 200 ads | **+S/ 210 – S/ 570** |
| **TOTAL ETAPA 1 (90 días)** | **S/ 0 riesgo en ads en Mes 1–2** | **~280 – 380 ops** | — | **S/ 16,850 – S/ 22,850** *(+Motor 4)* | — | **S/ 9,750 – S/ 13,250** |

### Por qué cada motor funciona en el mercado real de Perú y LATAM

1. **Motor 1 (B2B — el más seguro y rápido para hacer caja en Semanas 3–6):**
   - Un asesor independiente de CV cobra S/ 120–S/ 350 por cliente. Si le vendes **50 licencias Plus a S/ 650 (S/ 13 c/u)** o **25 licencias a S/ 375 (S/ 15 c/u)**, puede agregar *"30 días de postulación asistida en Computrabajo y Bumeran"* a su servicio y cobrar S/ 50 más a cada cliente. **No es un gasto para él: gana dinero contigo.**
   - Una escuela de diplomados (SST/Minería, Gestión Pública, Contabilidad, TI, Bootcamps) vende promesas de empleabilidad. Un lote de **100 licencias a S/ 1,400** (S/ 14 por egresado) cuesta menos que un anuncio y diferencia toda su malla.
   - **Cero fricción de prueba:** en el primer mensaje le regalas **3 códigos reales de prueba** para que lo pruebe hoy mismo con 3 alumnos.
2. **Motor 2 (Micro-Creadores — resuelve 100% tu debilidad en video):**
   - Cuentas de 5k–100k seguidores en TikTok/IG/LinkedIn de empleo en Perú, México y Colombia necesitan herramientas nuevas que mostrar para conseguir vistas y monetizar (hoy casi no ganan nada con vistas en LATAM).
   - Ganar **S/ 7.50 por Plus** y **S/ 23.70 por cada Pack S/ 79** que vendan con su link (`?ref=`), cobrado cada viernes por Yape/transferencia, es una oferta que aceptan sin pedir pago adelantado.
3. **Motor 3 (`/evaluar-cv` + Pack S/ 79 — convierte tráfico de texto y celular):**
   - Funciona 100% desde el celular en 15 segundos: el candidato sube su PDF y recibe puntaje ATS (0–100) + 5 fallos exactos por los que Computrabajo/Bumeran lo descartan (costo real de Gemini: **~S/ 0.02**).
   - Justo cuando ve sus 5 errores, le ofreces el **Pack Acelerador S/ 79**: descarga su **CV corregido en formato ATS limpio (PDF)** + **250 postulaciones válidas 60 días** + guía de preguntas filtro. Margen neto por venta: **~S/ 52.50** (5× más rentable que Starter).
   - Si no compra en el acto, ya tienes su correo y su CV real en PostgreSQL: el motor de `server/marketing/` le envía automáticamente el enlace para instalar Submitt gratis en su PC y las secuencias de conversión.

---

## 4. Plan de Ejecución Exacto — Paso a Paso (Sprints Técnicos + Calendario 90 días)

### Sprints Técnicos (Días 1 a 21 — lo construyo y despliego yo en el repositorio)

| Sprint | Días | Qué construimos y desplegamos exactamente | Verificación de cierre |
|---|---|---|---|
| **Sprint 0: Diseño & Base** | Día 1 | 1) Instalar `pbakaus/impeccable` y `anthropics/frontend-design` en `.agents/skills/` (S/ 0). 2) Crear `DESIGN.md` y `.agents/product-marketing.md`. 3) Medir línea base real en PostgreSQL + conectar lectura GA4/GSC. | Skills instalados y métricas base reales registradas |
| **Sprint 1: Web Anti-IA + Móvil + GA4** | Días 2–5 | 1) Rediseñar `web/index.html` y `web/landing.css` con `impeccable` + `frontend-design`: eliminar los 2 mockups CSS falsos y el copy IA (`"refrescante"`, `🚀`), integrar capturas reales de Computrabajo/Bumeran, espacio para el video demo de 30s, flujo inteligente móvil→PC, confianza Yape/MP/CWS. 2) Agregar eventos GA4 faltantes (`cws_install_clicked`, `checkout_opened`, `ats_check_completed`, `referral_shared`). 3) Auditar texto con `ai-check` + `humanizer-es`. | Cero mockups falsos, 0 señales IA, responsive móvil/PC validado, tests verdes |
| **Sprint 2: B2B + Afiliados + Referidos** | Días 6–10 | 1) **Vouchers B2B** en PostgreSQL + generador de lotes (20/50/100 códigos) en `/admin` + caja *"Canjear código"* en `/cuenta`. 2) **Página `/alianzas`** enfocada a asesores de CV, escuelas de diplomados y bootcamps con precios claros y CTA directo a WhatsApp. 3) **Afiliados/Creadores (`?ref=`)**: cookie/localStorage 30 días, cupón con bono `+10 envíos`, panel en `/admin` con ventas atribuidas y liquidación semanal del 30%. 4) **Referidos usuario-a-usuario** en `/cuenta` (`+15 envíos` tras 1.ª postulación del invitado, con anti-abuso `cv_fingerprint`). | Flujo end-to-end probado en `tests/run-tests.mjs` |
| **Sprint 3: `/evaluar-cv` + Pack S/ 79** | Días 11–16 | 1) **Herramienta gratuita `/evaluar-cv`** (100% móvil-friendly): sube PDF → diagnóstico ATS en 15s (puntaje + 5 errores + keywords) con límite anti-abuso por IP (~S/ 0.02/uso). 2) **Pack Acelerador S/ 79 (`accelerator_250`)**: 250 postulaciones / 60 días + generador de CV optimizado en formato ATS descargable en PDF limpio + respuestas filtro sugeridas. 3) Conectar `/evaluar-cv` y Pack S/ 79 a las secuencias automáticas de `server/marketing/`. | Diagnóstico móvil, pago S/ 79 y descarga PDF ATS verificados en producción |
| **Sprint 4: Multi-País (MX/CO) + SEO + Kit Comercial** | Días 17–21 | 1) Páginas y artículos SEO de alta intención para Perú, México y Colombia (siguiendo `blog-seo-strategy.md`), + actualización de `sitemap.xml` y `llms.txt`. 2) **Kit Comercial Completo** (en un doc listo para usar): guion de los 2 únicos videos demo de pantalla (30s), 3 plantillas B2B, 2 plantillas de reclutamiento de creadores + 5 ganchos para ellos, 10 posts de texto/carrusel para grupos de Facebook/Telegram/LinkedIn. 3) Prompt suave en la extensión tras la 5.ª postulación exitosa para pedir reseña en Chrome Web Store. | 100% de activos publicados y kit comercial entregado |

### Ejecución Comercial Semana por Semana (Semanas 1 a 12)

| Semanas | Foco operativo diario (100% texto + tus 2 demos únicos) | Meta de facturación acumulada |
|---|---|---:|
| **Sem 1–2** | Desplegar Sprints 0, 1 y 2. Subir extensión `1.0.1` a Chrome Web Store. Grabar **una sola vez** los 2 videos demo de pantalla (30s) con el guion que te entrego. Armar lista de 50 asesores de CV + 50 escuelas/bootcamps + 60 micro-creadores. | **S/ 0 – S/ 800** *(primeros cierres tempranos)* |
| **Sem 3–4** | Desplegar Sprints 3 y 4. **Cadencia diaria (60–90 min/día):** enviar 10 mensajes B2B (con demo 30s + 3 códigos gratis) + 10 DMs a micro-creadores (oferta 30% comisión) + publicar 3 posts de texto/semana en grupos de empleo/LinkedIn apuntando a `/evaluar-cv`. | **S/ 2,200 – S/ 3,800** *(2 cierres B2B + primeros 8 creadores + primeras ventas S/ 79)* |
| **Sem 5–6** | Seguimiento B2B a quienes probaron los 3 códigos (cerrar packs de 25/50/100). Sumar 10 creadores nuevos (incluyendo México y Colombia) mostrando capturas reales de los primeros pagos por Yape a creadores. Optimizar `/evaluar-cv` según abandono real en GA4. | **S/ 6,500 – S/ 9,500** *(+2–3 cierres B2B + 15 creadores activos + embudo ATS)* |
| **Sem 7–8** | Escalar lo que mejor convirtió en Sem 5–6 (más prospección al segmento B2B que cerró más rápido + campaña de email desde `/admin` a toda la base acumulada de `/evaluar-cv` con oferta Pack S/ 79). Conseguir 20+ reseñas en Chrome Web Store. | **S/ 11,500 – S/ 15,000** |
| **Sem 9–12** | Cerrar 2–3 acuerdos B2B medianos (escuelas/institutos usando testimonios reales de los primeros clientes), activar renovaciones/referidos y — **solo si hace falta el último empujón y ya hay caja positiva** — encender **Motor 4 (Retargeting Meta S/ 5–S/ 10/día al Pack S/ 79)** con corte estricto a los 7 días si ROAS < 2.2×. | **S/ 16,850 – S/ 22,850** |

---

## 5. Controles de riesgo y criterios de corte semanales

Cada domingo revisamos 5 métricas reales en PostgreSQL + GA4. Si algo falla, se corrige esa misma semana — nunca se sigue empujando a ciegas:

1. **Tasa de conversión Free activo → Pago < 5%:** calibrar prueba gratis de 10 a **5 envíos base** (+5 extra al invitar un amigo o usar código de creador) para proteger el margen de Gemini API.
2. **Respuesta B2B < 15% tras los primeros 30 mensajes:** cambiar el primer mensaje de venta directa a *"Te regalo 5 licencias completas para probar con tus alumnos esta semana sin compromiso"* y cerrar al día 5 cuando vean el resultado.
3. **Creadores con código que no publican en 7 días:** entregarles los 2 clips de pantalla ya grabados + guion palabra por palabra para que solo pongan su voz encima (reduce su fricción a 3 minutos).
4. **Abandono > 50% entre `/evaluar-cv` y compra/registro:** simplificar el resultado visual y mostrar 1 ejemplo real de "antes vs después" de un CV ATS optimizado.
5. **Retargeting Mes 3 (S/ 5–S/ 10/día):** si tras S/ 50–S/ 70 invertidos no produce al menos 2 ventas del Pack S/ 79 (S/ 158 brutos), **se pausa inmediatamente**.

---

## 6. Checklist inmediato para arrancar Sprint 0 hoy

1. **Autorización de arranque:** dime *"arranca"* y empiezo inmediatamente por **Sprint 0** (instalar `pbakaus/impeccable` + `anthropics/frontend-design` gratis en `.agents/skills/` y crear `DESIGN.md` + `.agents/product-marketing.md`) seguido del **Sprint 1** (rediseño anti-IA de la landing + flujo móvil + tracking GA4).
2. **Línea base real (opcional pero ideal hoy):** pega la salida del query de PostgreSQL en tu VPS para calibrar las metas con tus números reales desde el día 1.
3. **Capturas reales de Chrome (para Sprint 1):** cuando te lo pida en Sprint 1, o bien tomo capturas limpias de tu entorno o usamos tus capturas reales de Submitt funcionando sobre Computrabajo y Bumeran para reemplazar los mockups falsos de `web/index.html`.
