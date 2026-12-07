# Unit Economics, Costos de API y Estrategia de Precios — Submitt

> Documento financiero actualizado con **telemetría real medida en producción (PostgreSQL)** tras las optimizaciones del `6 dic` (`98958cd`) sobre el modelo oficial **`gemini-3.5-flash`**, tarifas reales de Google Gemini API (`ai.google.dev`), comisiones de Mercado Pago Perú y costos fijos de infraestructura. Tipo de cambio de referencia: **USD 1.00 = S/ 3.75** (`server/config.js`).

---

## 1. Medición real en producción (`gemini-3.5-flash`, `6–7 dic 2026`)

Pruebas reales ejecutadas en producción sobre Computrabajo y Bumeran después de compactar el prompt, podar el árbol 80/20 y aislar modales (`98958cd`):

| Modelo | Portal | Envíos `applied` | Promedio Entrada / Salida | Costo real por `applied` |
|---|---|---:|---|---:|
| **`gemini-3.5-flash` (Oficial)** | Bumeran | 4 | `11,034` in / `481` out | **S/ 0.0783** |
| **`gemini-3.5-flash` (Oficial)** | Computrabajo | 4 | `14,905` in / `412` out | **S/ 0.0978** |

- **Promedio real combinado (50% Bumeran / 50% Computrabajo):** **S/ 0.088** por envío completado.
- **Costo conservador con colchón (+13% por CVs escaneados y reintentos):** **S/ 0.100** por crédito cobrado.

---

## 2. Comisiones reales de Mercado Pago Perú

Tarifa estándar online en Perú (Yape y tarjetas, acreditación al instante):
- **Tasa base:** `3.49% + S/ 1.00` por cobro aprobado + `18% IGV` sobre la comisión = **`4.12% + S/ 1.18` por transacción**.

| Plan | Precio bruto | Comisión MP (`4.12% + S/ 1.18`) | Ingreso neto real |
|---|---:|---:|---:|
| **Free** *(prueba única)* | S/ 0.00 | S/ 0.00 | **S/ 0.00** |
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

## 4. Estructura de planes vigente en producción (`10 única vez / 60 / 120 / 180`)

| Plan | Créditos / Límite diario | Precio (por envío) | Neto tras MP | Costo API 100% uso (`S/ 0.088` – `S/ 0.10`) | Margen neto tuyo (uso 100%) |
|---|---|---:|---:|---:|---:|
| **Free** *(única vez)* | **10 envíos** (`10/día`) | **S/ 0** | S/ 0.00 | S/ 0.88 – S/ 1.00 | `-S/ 0.88` a `-S/ 1.00` *(adquisición)* |
| **Starter** *(30 días)* | **60 envíos** (`15/día`) | **S/ 15** (`S/ 0.25/envío`) | S/ 13.20 | S/ 5.28 – S/ 6.00 | **+S/ 7.92 (60%)** a **+S/ 7.20 (55%)** |
| **Plus** *(Recomendado · 30 días)* | **120 envíos** (`20/día`) | **S/ 25** (`S/ 0.21/envío`) | S/ 22.79 | S/ 10.56 – S/ 12.00 | **+S/ 12.23 (54%)** a **+S/ 10.79 (47%)** |
| **Pro** *(30 días)* | **180 envíos** (`30/día`) | **S/ 35** (`S/ 0.19/envío`) | S/ 32.38 | S/ 15.84 – S/ 18.00 | **+S/ 16.54 (51%)** a **+S/ 14.38 (44%)** |

> **Regla de vencimiento y prueba única (`credits_expires_at`):** la prueba gratuita de 10 créditos se otorga una sola vez (protegida por huella de CV + teléfono normalizado); al vencer los 30 días sin renovar, el saldo restante expira a `0` sin reiniciar créditos gratis mensuales. Al activar un plan pago, el saldo se fija al cupo del plan durante 30 días (no acumulable).

---

## 5. Punto de equilibrio (Break-even) y vigilancia de adquisición

1. **Margen de planes pagos:** con `S/ 0.088 – S/ 0.100` reales en `gemini-3.5-flash`, los 3 planes pagos dejan **44% a 60%** de margen neto incluso al 100% de consumo (y **58% a 70%** al 75% de consumo promedio).
2. **Punto de equilibrio por el trial gratuito (`10` envíos por cuenta nueva):**
   - Si cada cuenta nueva consume ~8 de sus 10 envíos gratis (`-S/ 0.70` a `-S/ 0.80`), necesitas entre **4.9% y 5.9% de conversión** de cuentas con CV a plan pago para que el margen de los pagos cubra el costo total del trial gratuito.
   - Si observas que entra mucho tráfico frío por debajo del 5% de conversión, el único ajuste necesario (sin tocar `60 / 120 / 180`) es calibrar la prueba única a 5 créditos (baja el break-even a ~2.5%–3.0%).

---

## 6. Controles anti-abuso implementados para proteger el trial de 10 envíos

1. **Bloqueo de prueba duplicada por CV y teléfono (`b196341`):** `server/routes/profile.routes.js` verifica huella SHA-256 del CV (`cv_fingerprint`) y cola de teléfono (`normalizePhoneTail`) para bloquear cuentas gratuitas repetidas con la misma identidad (`402`).
2. **Bloqueo de alias de correo (`+tag` y puntos en Gmail):** `server/auth/email-guard.js` normaliza `canonical_email` al registrarse y con Google OAuth.
3. **Bloqueo de correos desechables e IP:** dominios temporales rechazados (`400`) y tope de `3` registros cada 24 h por IP (`429`).
4. **Reserva atómica y tope de reembolsos:** `/api/apply/reserve` bloquea fila en transacción (`FOR UPDATE`); tope de `3` reembolsos diarios en cuenta gratuita y `MAX_AGENT_STEPS = 10`.
5. **Validación de saldo para CV/merge:** `POST /api/profile/cv` y `POST /api/profile/merge-portal` rechazan solicitudes con `402` si `creditsBalance <= 0`.
