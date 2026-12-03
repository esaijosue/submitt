# Framework de Dominancia de Producto & Captura de Clientes (YAMP)

El objetivo de esta inteligencia competitiva NO es "copiar lo que hacen otros", sino **detectar dónde fallan sistemáticamente los líderes (`iLovePDF`, `Smallpdf`, `Adobe`) y construir un producto objetivamente superior** que haga obvia la migración hacia YAMP.

---

## 1. Los 5 Vectores de Fricción Donde Pierden Usuarios Hoy

| Vector de dolor en competidores | Qué hace mal la competencia | Cómo YAMP debe superarlos (Producto + Mensaje) |
|---|---|---|
| **1. Cobros sorpresa y trials trampa** | Te piden tarjeta para "prueba gratis de 7 días" y cobran \$90–\$120 anuales sin aviso claro o esconden el botón de cancelar (ej. patrón masivo en Smallpdf y Adobe en Trustpilot/App Store). | **Precios transparentes y sin trampas:** Compra por paquete o suscripción clara con cancelación a 1 clic, **20 créditos gratis al entrar con Google sin pedir tarjeta**, y copy explícito: *"Sin suscripciones trampa ni cobros sorpresa"*. |
| **2. Límites diarios agresivos / Muro al final** | Te dejan subir 1 archivo, esperas la conversión, y al final aparece paywall o tope de 1–2 tareas al día. | **Procesamiento local ilimitado ($0 costo servidor)** en herramientas WASM (`unir`, `dividir`, `ordenar`, `eliminar páginas`, `rotar`, `comprimir básico`, `censurar`, `metadatos`, `marca de agua`) + espacios abiertos en herramientas Office donde ordenas y combinas antes de gastar créditos. |
| **3. Flujos multi-formato fragmentados** | En iLovePDF/Smallpdf si tienes 2 DOCX y 3 PDFs debes ir a Word-a-PDF, bajar 2 PDFs y luego ir a Unir PDF. | **Workflows únicos como `unir-pdf-y-word` y `compilar-documentos`:** mezclar Word + PDF + Imágenes + Excel en un único orden drag-and-drop y obtener 1 PDF limpio en 1 clic. |
| **4. Calidad rota al convertir / Tamaño gigante** | Tablas de Excel partidas en varias páginas, `PDF a Word` con cajas de texto flotantes imposibles de editar, o compresión que pixela todo. | Diferenciarse por **calidad visible:** vistas previas antes/después del peso real en `comprimir-pdf`, modo *Alta Fidelidad vs Editable* en Office, y soporte nativo Google Drive + Dropbox import/export. |
| **5. Miedo de privacidad con documentos sensibles** | Usuarios legales, RRHH y contables desconfían de subir contratos/DNI a servidores remotos en herramientas básicas. | Etiqueta clara y real: ***"100% procesado en tu navegador — tus archivos nunca salen de tu dispositivo"*** en las herramientas client-side, + borrado automático garantizado en conversiones de servidor. |

---

## 2. Cómo Traducir Cada Queja en Feature Spec Accionable

Antes de recomendar cualquier cambio en YAMP, responder 4 preguntas con evidencia:
1. **¿Qué competidor está perdiendo usuarios por esto y cuántas menciones reales hay?**
2. **¿Afecta una herramienta que YAMP YA tiene (mejora de producto core -> retención/conversión inmediata) o una herramienta faltante (nuevo tráfico orgánico)?**
3. **¿Cómo podemos hacerlo 10x mejor o más rápido que el competidor sin romper 0 acoplamiento ni aumentar costo de servidor sin retorno?**
4. **¿Qué página comparativa / headline / CTA captura directamente a ese usuario frustrado en Google y dentro de la app?**
