# Submitt

Extensión de Chrome (Side Panel) y plataforma web para postular en **Computrabajo** y **Bumeran** a partir de tu CV en PDF.

## Estructura del proyecto

- `extension/` — Extensión Chrome Manifest V3 lista para cargar en Modo Desarrollador.
  - `shared/` — Constantes, mensajes centralizados, cliente HTTP y utilidades DOM (`constants.js`, `copy.es.js`, `api.js`, `dom-utils.js`).
  - `portals/` — Módulos aislados por portal (`dom-helpers.js`, `generic-form.js`, `computrabajo.js`, `bumeran.js`, `registry.js`).
  - `sidepanel/` — Panel lateral modularizado (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`, `state.js`, `theme.js`, `feed-renderer.js`, `apply-runner.js`, `auth-cv-view.js`).
- `server/` — Backend HTTP en Node.js puro (`server.js`), modularizado en `config.js`, `constants/messages.es.js`, `auth/`, `http/`, `db/`, `routes/`, `llm-gateway.js` y `pdf-parser.js`.
- `web/` — Interfaz web modular (`index.html`, `account.html`, `admin.html`, `styles.css`, `app.js`, `js/*`).
- `docs/` — Plan de negocio, matemática de márgenes y estrategia anti-desfalco.

## Cómo probar hoy en Chrome (Modo Desarrollador)

1. **Configura e inicia el servidor local** (en `/home/josue/submitt`):
   - Copia `server/.env.example` a `server/.env` y agrega tu `OPENROUTER_API_KEY` (o usa `LLM_PROVIDER=local_heuristic` en desarrollo local sin clave API).
   - Ejecuta:
   ```bash
   node server/server.js
   ```
   Queda escuchando en `http://localhost:6200`.

2. **Carga la extensión en Google Chrome**:
   - Abre `chrome://extensions/`
   - Activa **Modo de desarrollador** (esquina superior derecha).
   - Haz clic en **Cargar descomprimida** (*Load unpacked*) y selecciona `/home/josue/submitt/extension`.

3. **Úsala en Computrabajo o Bumeran**:
   - Haz clic en el ícono **S** de Submitt o abre `http://localhost:6200`.
   - El primer usuario que registres en un entorno vacío recibe rol `admin` automáticamente (o configura `ADMIN_EMAIL` y `ADMIN_PASSWORD` en `server/.env`).
   - Sube tu CV en PDF y abre Computrabajo o Bumeran con tu sesión iniciada para postular individualmente o en lote.
