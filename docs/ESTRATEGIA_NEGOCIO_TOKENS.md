# Unit Economics, Costos de API y Estrategia de Precios — Submitt

> Documento financiero actualizado con **telemetría real medida en producción (PostgreSQL)** sobre el modelo oficial **`gemini-3.5-flash`**, tarifas reales de Google Gemini API (`ai.google.dev`), comisiones de Mercado Pago Perú y costos fijos de infraestructura. Tipo de cambio de referencia en servidor: **USD 1.00 = S/ 3.75** (`server/config.js`).

---

## 1. Medición real en producción (`gemini-3.5-flash` vs. `gemini-3.5-flash-lite`)

Pruebas reales ejecutadas en producción sobre Computrabajo (PostgreSQL `applications`, 5 dic 2026):

| Modelo | Envíos `applied` | Promedio Entrada / Salida | Costo real por `applied` | Calidad observada en formularios |
|---|---:|---|---:|---|
| **`gemini-3.5-flash` (Oficial)** | 7 | `27,346` in / `1,358` out | **S/ 0.200** *(+10% colchón ≈ **S/ 0.220**)* | **Casi cero fallas**, navegación directa |
| **`gemini-3.5-flash-lite` (Descartado)** | 3 *(+3 skipped)* | `39,741` in / `2,362` out | **S/ 0.067** *(+`skipped` ≈ S/ 0.076)* | Falló con mayor frecuencia y consumió +45% tokens de entrada por reintentos |

Tarifas aplicadas en `server/llm/providers.js` (`gemini-3.5-flash`): **USD 1.50 / 1M input** y **USD 9.00 / 1M output** (`cachedContentTokenCount = 0` observado en estas corridas; no se asumen descuentos de caché en los márgenes).

- **Costo base de cómputo por postulación (`gemini-3.5-flash`):** **S/ 0.200** por envío completado.
- **Costo conservador con colchón (+10% por CV escaneados, pre-filtros y reembolsos reales):** **S/ 0.220** por crédito cobrado.

---

## 2. Comisiones reales de Mercado Pago Perú

Tarifa estándar online en Perú (Yape y tarjetas, acreditación al instante):
- **Tasa base:** `3.49% + S/ 1.00` por cobro aprobado + `18% IGV` sobre la comisión = **`4.12% + S/ 1.18` por transacción**.

| Plan | Precio bruto | Comisión MP (`4.12% + S/ 1.18`) | Ingreso neto real |
|---|---:|---:|---:|
| **Free** | S/ 0.00 | S/ 0.00 | **S/ 0.00** |
| **Starter** | S/ 15.00 | S/ 1.80 (12.0%) | **S/ 13.20** |
| **Plus** *(Recomendado)* | S/ 25.00 | S/ 2.21 (8.8%) | **S/ 22.79** |
| **Pro** | S/ 35.00 | S/ 2.62 (7.5%) | **S/ 32.38** |

---

## 3. Costos fijos mensuales de infraestructura

| Concepto | Estimado mensual |
|---|---:|
| VPS Linux compartido actualmente con otros proyectos (hoy) + dominio `.com` prorrateado (`~USD 15/año`) | **~S/ 5 / mes** |
| VPS Linux dedicado cuando Submitt escale solo + dominio `.com` | **~S/ 45 / mes** |

---

## 4. Estructura de planes definitiva para `gemini-3.5-flash` (30 días no acumulables)

Manteniendo los precios competitivos (`S/ 0 / S/ 15 / S/ 25 / S/ 35`) y calibrando los cupos al costo real medido (`S/ 0.200` puro / `S/ 0.220` con colchón) para garantizar **46%–62% de margen neto por cliente incluso al 100% de uso**:

| Plan | Créditos / Límite diario (30 días, no acumulables) | Precio (por envío) | Neto tras MP | Costo API 100% uso (`S/ 0.20` – `S/ 0.22`) | Margen neto tuyo (uso 100%) |
|---|---|---:|---:|---:|---:|
| **Free** | **3 envíos** (`3/día`) | **S/ 0** | S/ 0.00 | S/ 0.60 – S/ 0.66 | `-S/ 0.60` a `-S/ 0.66` *(adquisición)* |
| **Starter** | **25 envíos** (`10/día`) | **S/ 15** (`S/ 0.60/envío`) | S/ 13.20 | S/ 5.00 – S/ 5.50 | **+S/ 8.20 (62%)** a **+S/ 7.70 (58%)** |
| **Plus** *(Recomendado — 2× Starter)* | **50 envíos** (`15/día`) | **S/ 25** (`S/ 0.50/envío`) | S/ 22.79 | S/ 10.00 – S/ 11.00 | **+S/ 12.79 (56%)** a **+S/ 11.79 (52%)** |
| **Pro** | **80 envíos** (`25/día`) | **S/ 35** (`S/ 0.44/envío`) | S/ 32.38 | S/ 16.00 – S/ 17.60 | **+S/ 16.38 (51%)** a **+S/ 14.78 (46%)** |

> **Regla de vencimiento y cero acumulación (`credits_expires_at`):** todos los planes tienen vigencia exacta de 30 días desde la activación o renovación manual. Al pagar un nuevo plan, el saldo se fija al cupo de ese plan (no suma remanentes anteriores) y si vence el mes sin renovarse, regresa al ciclo Free sin arrastrar créditos no usados.

---

## 5. Corridas financieras y Punto de Equilibrio (Break-even)

*(Mix base asumido: 40% Starter / 40% Plus / 20% Pro; mix mejor escenario: 25% Starter / 50% Plus / 25% Pro).*

1. **Punto de equilibrio de conversión (para cubrir las cuentas `Free` sin perder dinero):**
   - A costo medido **S/ 0.200/envío**: **3.3% de conversión** (1 venta promedio financia ~30 usuarios `Free`).
   - A costo conservador **S/ 0.220/envío**: **3.8% de conversión**.
2. **Escenarios mensuales proyectados (`S/ 0.200` medido / `S/ 0.220` colchón):**
   - **Peor escenario (`300` usuarios, solo `2%` conversión = `6` pagos, `100%` consumo):** pérdida acotada de **-S/ 118 a -S/ 141** (por el exceso de `294` cuentas Free). *Mitigación: límite de gasto mensual en Google AI Studio.*
   - **Escenario base (`300` usuarios, `4%` conversión = `12` pagos, `80%` uso Free / `75%` Pago, fijo hoy `S/ 5`):** **+S/ 21.20** (`S/ 0.200`) / **-S/ 0.60** (`S/ 0.220`, equilibrio).
   - **Escenario base escalando (`500` usuarios, `5%` conversión = `25` pagos, ya pagando VPS propio `S/ 45`):** **+S/ 76.30** (`S/ 0.200`) / **+S/ 36.30** (`S/ 0.220`).
   - **Mejor escenario (`1,000` usuarios, `7%` conversión = `70` pagos, `70%` uso Free / `65%` Pago, VPS `S/ 45`):** **+S/ 687.30** (`S/ 0.200`) / **+S/ 602.00** (`S/ 0.220`).

---

## 6. Controles anti-abuso implementados para proteger el plan `Free`

1. **Bloqueo de alias de correo (`+tag` y puntos en Gmail):** `server/auth/email-guard.js` normaliza `canonical_email` al registrarse y al entrar con Google OAuth (`usuario+1@gmail.com` y `u.s.u.a.r.i.o@gmail.com` colapsan a la misma cuenta única en PostgreSQL/JSON).
2. **Bloqueo de correos desechables:** lista de dominios temporales bloqueada en `POST /api/auth/register` (`400`).
3. **Límite diario de registros por IP:** máximo `3` cuentas nuevas cada 24 horas desde la misma IP (`RATE_LIMIT_REGISTER_DAILY_IP`, `429`).
4. **Reserva atómica y bloqueo de recarga/refresco:** `/api/apply/reserve` descuenta el crédito dentro de una transacción con lock (`FOR UPDATE` en PostgreSQL) antes de iniciar; refrescar la página no devuelve el crédito ni salta el límite diario.
5. **Tope diario de intentos y reembolsos en `/api/apply/refund`:** un usuario gratis solo puede ejecutar máximo `3` reembolsos por día (cancelaciones/errores reales) y no puede encadenar llamadas a Gemini Vision cancelando infinitamente; los planes pagos tienen tope diario proporcional (`4` a `10`/día). Además `MAX_AGENT_STEPS` se fijó en `10` pasos máximos por aviso.
6. **Validación de saldo para subir/reprocesar CV:** `POST /api/profile/cv` y `POST /api/profile/merge-portal` rechazan solicitudes con `402` si `creditsBalance <= 0`, evitando que usuarios sin créditos quemen parsing multimodal de PDFs escaneados.
