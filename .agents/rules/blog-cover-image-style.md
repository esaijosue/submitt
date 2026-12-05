# ESTILO ESTABLECIDO DE PORTADAS DEL BLOG — SUBMITT

Toda portada nueva o reemplazada para `/blog` debe seguir exactamente esta guía visual para mantener coherencia de marca editorial SaaS.

## 1. Formato, Carpeta y Detección Automática
- **Relación de aspecto**: `16:9` horizontal (renderizado a `1280x720`).
- **Ubicación**: `/home/josue/submitt/public/blog/`
- **Nombre de archivo obligatorio**: `<slug-del-articulo>.<ext>` (extensiones admitidas: `.webp`, `.png`, `.jpg`, `.jpeg`, `.svg`; preferencia `.jpg` o `.webp`).
- **Ruta en HTML**: referenciar SIEMPRE sin extensión como `/public/blog/<slug-del-articulo>` en `<img>`, `og:image`, `twitter:image` y JSON-LD. El servidor ([static.js](file:///home/josue/submitt/server/http/static.js)) resuelve automáticamente el archivo con fecha de modificación más reciente (`mtimeMs`) para ese slug.

## 2. Prompt Base y Dirección Visual
Usar este estilo gráfico cuando se genere una portada con `image-generator`:

- **Estilo**: Ilustración gráfica editorial minimalista para SaaS moderno (referencia visual: Linear, Stripe, Notion). Superficie plana limpia con ligera elevación geométrica, cero estética recargada.
- **Paleta obligatoria**:
  - Fondo: blanco cálido / alabastro suave (`#F7F8FA` a `#FFFFFF`) con abundante aire limpio (mínimo 35% a 40% de margen despejado).
  - Trazos y estructura: gris pizarra oscuro (`#1E293B` / `#334155`) y bordes finos gris claro (`#E2E8F0`).
  - Acento principal: azul cobalto Submitt (`#2563EB`) con rellenos suaves en azul hielo (`#DBEAFE` / `#EFF6FF`) y sombras sutiles azuladas de baja opacidad.
- **Composición**:
  - 1 foco conceptual central claro que represente visualmente el tema del artículo (ej. tarjeta de CV de una columna pasando por un escáner ATS geométrico, indicador salarial entero frente a bloque descartado, embudo de filtros de postulación).
  - Tarjetas UI flotantes minimalistas, barras abstractas de texto, iconos geométricos limpios y microindicadores de estado (check azul limpio).

## 3. Prohibiciones Estrictas en la Imagen
- **CERO texto legible, letras inventadas (gibberish) o párrafos largos** dibujados dentro de la imagen; si aparecen líneas de documento o campos, usar barras geométricas limpias o cifras simbólicas mínimas.
- **CERO logotipos de terceros o marca** (sin logos de Computrabajo, Bumeran, Google ni Submitt incrustados).
- **CERO fotografías de stock, caras humanas, manos o escritorios fotorrealistas**.
- **CERO neones, fondos oscuros cyberpunk o degradados estridentes**.
