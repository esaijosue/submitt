# Unit Economics, Costos de API y Estrategia de Precios — Submitt

> Documento financiero basado en el consumo real de tokens del agente Vision (`server/llm-gateway.js`), tarifas oficiales de Google Gemini API, comisiones reales de Mercado Pago Perú y costos fijos de infraestructura. Tipo de cambio de referencia en servidor: **USD 1.00 = S/ 3.75** (`server/config.js`).

---

## 1. Costo real de tokens por postulación (Google Gemini API)

Cada paso del agente (`/api/agent/step`) envía al modelo:
- **System prompt (`agentSystemPrompt`):** ~950 tokens.
- **Estado del perfil + resumen de vacante (`<= 1,100` chars) + `arbolAX` (`<= 5,500` chars) + historial (hasta 6 pasos):** ~1,800 a 2,500 tokens.
- **Captura JPEG (`MEDIA_RESOLUTION_LOW` en `server/llm/providers.js`):** 258 tokens por mosaico de imagen (~258 a 516 tokens).
- **Salida del modelo (`maxOutputTokens: 1100`, acción JSON + pensamiento interno):** ~350 a 450 tokens promedio por paso.

Total promedio por llamada `/api/agent/step`: **~3,500 tokens de entrada + ~400 tokens de salida**.  
Total promedio por postulación completada (**4 pasos**): **~14,000 tokens de entrada + ~1,600 tokens de salida**.  
Postulación compleja / multipágina (**8 pasos**): **~28,000 tokens de entrada + ~3,200 tokens de salida**.  
Tope máximo por postulación (`MAX_AGENT_STEPS = 10`): **~35,000 tokens de entrada + ~4,000 tokens de salida**.

### Comparativa de modelos (`server/llm/providers.js`)

| Modelo | Input / 1M | Output / 1M | Promedio (4 pasos) | Compleja (8 pasos) | Tope (10 pasos) |
|---|---:|---:|---:|---:|---:|
| **`gemini-3.5-flash`** (default si no se cambia `LLM_MODEL`) | USD 1.50 | USD 9.00 | USD 0.0354 (**S/ 0.133**) | USD 0.0708 (**S/ 0.265**) | USD 0.0885 (**S/ 0.332**) |
| **`gemini-2.5-flash`** (recomendado para producción) | USD 0.30 | USD 2.50 | USD 0.0082 (**S/ 0.031**) | USD 0.0164 (**S/ 0.061**) | USD 0.0205 (**S/ 0.077**) |
| **`gemini-2.5-flash-lite`** (solo extracción de CV/texto) | USD 0.10 | USD 0.40 | USD 0.0020 (**S/ 0.008**) | — | — |

### Operaciones adicionales (por usuario, una sola vez o esporádicas)
- **Subida de CV (`/api/profile/cv`):** si el PDF es de texto puro, usa parser local (`pdf-parse`, **S/ 0**). Si es PDF escaneado/imagen (hasta 5 MB), hace 1 llamada multimodal (~4,000 input + 900 output = **S/ 0.053** en `gemini-3.5-flash` o **S/ 0.013** en `gemini-2.5-flash`).
- **Pre-filtro de vacante (`/api/job/prepare`):** usa heurística determinista primero; solo consulta texto cuando falta salario/área y guarda caché en PostgreSQL (`prepare_cache` / `job_spec_cache`).

> **Conclusión crítica de tokens:** el borrador anterior subestimaba el costo en más de 60× porque asumía 1 llamada de texto en Flash-Lite (S/ 0.002). Con el agente Vision real de 4 a 8 pasos en `gemini-3.5-flash`, **cada postulación cuesta S/ 0.133 a S/ 0.265**. Cambiar `LLM_MODEL=gemini-2.5-flash` en el VPS reduce el gasto en **4.3×** (a **S/ 0.031 – S/ 0.061**) sin perder soporte multimodal ni structured outputs.

---

## 2. Comisiones reales de Mercado Pago Perú

Tarifa estándar online en Perú (Yape y tarjetas, acreditación al instante):
- **Tasa base:** `3.49% + S/ 1.00` por cobro aprobado + `18% IGV` sobre la comisión = **`4.12% + S/ 1.18` por transacción**.

El cargo fijo de **S/ 1.18** castiga tickets muy pequeños:
- En un pago de **S/ 15**: Mercado Pago descuenta **S/ 1.80 (12.0%)** -> entra neto **S/ 13.20**.
- En un pago de **S/ 19**: Mercado Pago descuenta **S/ 1.96 (10.3%)** -> entra neto **S/ 17.04**.
- En un pago de **S/ 39**: Mercado Pago descuenta **S/ 2.79 (7.2%)** -> entra neto **S/ 36.21**.

---

## 3. Costos fijos mensuales de infraestructura (VPS)

| Concepto | Estimado mensual |
|---|---:|
| VPS Linux (2 vCPU / 4 GB RAM, Node.js + PostgreSQL 16 + Caddy Docker) | USD 6 – USD 12 (**S/ 22 – S/ 45**) |
| Dominio `.com` (`submittcv.com`, prorrateo anual) | ~**S/ 4 / mes** |
| **Total costo fijo mensual** | **S/ 26 – S/ 49 / mes** |

---

## 4. Por qué los precios borrador actuales (`5 gratis`, `S/ 15`, `S/ 35` por 150) tienen riesgo de pérdida

Comparativa directa con el usuario promedio (4 pasos/postulación) y el usuario intensivo (8 pasos/postulación):

| Plan actual (borrador) | Ingreso bruto | Neto tras Mercado Pago | Costo LLM (`3.5-flash`, 4 vs 8 pasos) | Margen neto (`3.5-flash`) | Margen neto (`2.5-flash`) |
|---|---:|---:|---:|---:|---:|
| **Gratis (5 envíos)** | S/ 0.00 | S/ 0.00 | S/ 0.66 – S/ 1.33 (+ CV) | **-S/ 0.66 a -S/ 1.38** | **-S/ 0.15 a -S/ 0.32** |
| **Pack 30 (S/ 15)** | S/ 15.00 | S/ 13.20 | S/ 3.98 – S/ 7.96 | **+S/ 5.24 a +S/ 9.22** | **+S/ 11.36 a +S/ 12.28** |
| **Activo 150 (S/ 35)** | S/ 35.00 | S/ 32.38 | S/ 19.91 – **S/ 39.83** | **-S/ 7.45 (PÉRDIDA) a +S/ 12.47** | **+S/ 23.17 a +S/ 27.78** |

**El peligro real:** si dejas `gemini-3.5-flash` y un usuario del Plan Activo (150 créditos a S/ 35) postula en formularios largos de 8 pasos o aprovecha reembolsos al máximo, **genera pérdida directa desde el primer mes**. Y si además regalamos 5 postulaciones gratis, 200 curiosos sin pagar en `3.5-flash` cuestan **S/ 133 a S/ 266** de bolsillo.

---

## 5. Estructura de precios final y sustentada (estándar industria Consumer AI: 50–58% de margen)

Con base en la medición empírica en Google AI Studio (`S/ 5.41` por `415` llamadas Vision ≈ **`S/ 0.08 – S/ 0.12` reales por postulación completada**):

| Plan | Créditos / Límite diario (30 días, no acumulables) | Precio | Neto tras MP (`4.12% + S/ 1.18`) | Costo API prom. (`S/ 0.10/envío`) | Margen neto tuyo (uso 100%) |
|---|---|---:|---:|---:|---:|
| **Free** (mensual, pago único S/ 0) | **5 envíos** (5/día) | **S/ 0** | S/ 0.00 | S/ 0.50 | -S/ 0.50 (adquisición) |
| **Starter** (30 días, sin cobro auto.) | **45 envíos** (15/día) | **S/ 15** (`S/ 0.33/envío`) | S/ 13.20 | S/ 4.50 | **+S/ 8.70 (~58%)** |
| **Plus** *(30 días — Recomendado)* | **90 envíos** (20/día) | **S/ 25** (`S/ 0.28/envío`) | S/ 22.79 | S/ 9.00 | **+S/ 13.79 (~55%)** |
| **Pro** (30 días) | **150 envíos** (25/día) | **S/ 35** (`S/ 0.23/envío`) | S/ 32.38 | S/ 15.00 | **+S/ 17.38 (~50%)** |

> **Regla de vencimiento y cero acumulación (`credits_expires_at`):** todos los planes tienen vigencia exacta de 30 días desde la activación o renovación manual. Al pagar un nuevo plan, el saldo se fija al cupo de ese plan (no suma remanentes anteriores) y si vence el mes sin renovarse, regresa al ciclo Free sin arrastrar créditos no usados.

### Punto de equilibrio (Break-even)
1. **Cobertura de free-tier:** 1 sola venta de **Starter (S/ 15)** cubre ~17 cuentas gratis completas.
2. **Cobertura del VPS (~S/ 45/mes):**
   - **4 ventas de Plus (S/ 25)** (`4 × S/ 13.79 = S/ 55.16`), o
   - **3 ventas de Pro (S/ 35)** (`3 × S/ 17.38 = S/ 52.14`).
   - A partir de esa 3.ª–4.ª venta del mes, todo margen operativo pasa a utilidad neta.

---

## 6. Controles anti-abuso implementados para que nadie use gratis para siempre ni drene tokens

1. **Bloqueo de alias de correo (`+tag` y puntos en Gmail):** `server/auth/email-guard.js` normaliza `canonical_email` al registrarse y al entrar con Google OAuth (`usuario+1@gmail.com` y `u.s.u.a.r.i.o@gmail.com` colapsan a la misma cuenta única en PostgreSQL/JSON).
2. **Bloqueo de correos desechables:** lista de dominios temporales bloqueada en `POST /api/auth/register` (`400`).
3. **Límite diario de registros por IP:** máximo `3` cuentas nuevas cada 24 horas desde la misma IP (`RATE_LIMIT_REGISTER_DAILY`, `429`).
4. **Reserva atómica y bloqueo de recarga/refresco:** `/api/apply/reserve` descuenta el crédito dentro de una transacción con lock (`FOR UPDATE` en PostgreSQL) antes de iniciar; refrescar la página no devuelve el crédito ni salta el límite diario.
5. **Tope diario de intentos y reembolsos en `/api/apply/refund`:** un usuario gratis solo puede ejecutar máximo `3` reembolsos por día (cancelaciones/errores reales) y no puede encadenar llamadas a Gemini Vision cancelando infinitamente; los planes pagos tienen tope diario proporcional (`4` a `10`/día). Además `MAX_AGENT_STEPS` se fijó en `10` pasos máximos por aviso.
6. **Validación de saldo para subir/reprocesar CV:** `POST /api/profile/cv` y `POST /api/profile/merge-portal` rechazan solicitudes con `402` si `creditsBalance <= 0`, evitando que usuarios sin créditos quemen parsing multimodal de PDFs escaneados.
