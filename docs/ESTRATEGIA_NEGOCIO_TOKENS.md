# Estrategia de Negocio, Márgenes de Tokens y Control de Riesgos — Submitt

## 1. ¿Vender tokens visibles o paquetes de postulaciones?

Aunque económicamente operas casi como un "revendedor inteligente de tokens" (pagas API al proveedor y vendes con margen), **al usuario final nunca le muestres tokens**. Quien busca empleo entiende **postulaciones**, no tokens.

* **Lo que ve el usuario:** *"Pack 30 postulaciones por S/ 15"* o *"Plan Activo 150/mes por S/ 35"*.
* **Lo que controla tu backend:** Cada postulación tiene un presupuesto máximo técnico (aviso truncado a `3,500` caracteres + Perfil JSON compacto de ~500 tokens + salida JSON corta).

## 2. Matemática real de costos (y por qué es imposible desfalcarte)

Tomando tarifas de modelos económicos vigentes (Gemini Flash-Lite / Claude Haiku / GPT mini / DeepSeek):
* Entrada promedio por aviso: ~2,000 tokens.
* Salida promedio (JSON de Match + respuestas): ~300 tokens.
* **Costo real por postulación:** entre **USD $0.00032 y $0.00050** (aprox. **S/ 0.0012 a S/ 0.0020** por postulación).

Con esos números:
* **1,000 postulaciones reales** te cuestan aprox. **S/ 1.50 a S/ 2.00**.
* **Pack 30 postulaciones (S/ 15):** tu costo de IA es ~**S/ 0.06**. Después de comisión de Mercado Pago (~4% + IGV/fijo según método), te queda un margen neto superior al **90%**.

## 3. ¿Cómo cubrir el costo de los usuarios gratis?

El usuario gratuito es tu motor de adquisición, pero mal controlado puede quemar presupuesto. Reglas aplicadas en Submitt:

1. **Tope fijo único (no mensual infinito):** El plan gratis da **5 postulaciones totales** al registrarse (no 50 cada mes). Costo máximo por usuario gratuito que usa todo: **S/ 0.01** (un céntimo de sol).
2. **Con 1 solo usuario que compre el Pack de S/ 15**, cubres el costo de IA de **más de 1,000 usuarios gratuitos**.
3. **Filtro de palabras excluyentes en local ($0):** Descartar avisos tipo "prácticas" o "ad honorem" ocurre en el navegador del usuario sin llamar al servidor ni gastar tokens.
4. **Caché por `(usuario + URL del aviso)`:** Si el usuario recarga la pestaña del mismo aviso 3 veces, el backend devuelve el resultado cacheado y no vuelve a gastar tokens ni cobrar crédito.
5. **Límite diario de seguridad:** Tope configurable (5/día gratis, 20–30/día en planes pagos) para evitar baneos por Cloudflare en Computrabajo y Bumeran.

## 4. Hoja de ruta comercial: Perú (PEN) → LATAM (USD)

* **Etapa 1 — Perú en Soles (`PEN`):**
  * Cobros con **Mercado Pago Perú** (Checkout Pro acepta tarjetas locales, PagoEfectivo y **Yape** mediante celular + código OTP).
  * Los **paquetes de créditos sin vencimiento** (S/ 15 por 30) funcionan perfecto con Yape porque Yape requiere confirmación puntual en cada compra.
  * Las **suscripciones mensuales** (S/ 35/mes) corren con tarjeta guardada en la API de Suscripciones de Mercado Pago.
* **Etapa 2 — Expansión LATAM (`USD` y moneda local):**
  * Computrabajo y Bumeran operan en Argentina, Chile, Colombia, México y Ecuador. Como los módulos en `extension/portals/` ya cubren todos sus dominios regionales, basta habilitar precios en USD (Stripe/Mercado Pago regional) cuando valides retención en Perú.
