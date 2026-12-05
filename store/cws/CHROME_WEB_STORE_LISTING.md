# Guía completa de publicación en Chrome Web Store — Submitt

Paquete listo para subir: `dist/submitt-cws-v1.0.0.zip`  
Para regenerar el `.zip` y los recursos visuales tras cualquier cambio: `npm run package:cws`

---

## 1. Archivos visuales para subir (ya en dimensiones exactas)

En la carpeta `store/cws/assets/`:

| Campo en Chrome Web Store | Archivo | Dimensiones |
|---|---|---|
| Ícono de tienda | `extension/icons/icon-128.png` | 128 × 128 px |
| Captura 1 (Asistente con CV) | `store/cws/assets/screenshot-1-asistente-1280x800.png` | 1280 × 800 px |
| Captura 2 (Filtros por página) | `store/cws/assets/screenshot-2-filtros-1280x800.png` | 1280 × 800 px |
| Captura 3 (Piloto programado) | `store/cws/assets/screenshot-3-piloto-1280x800.png` | 1280 × 800 px |
| Captura 4 (Historial en cuenta) | `store/cws/assets/screenshot-4-historial-1280x800.png` | 1280 × 800 px |
| Mosaico promocional pequeño *(Small promo tile)* | `store/cws/assets/promo-small-440x280.png` | 440 × 280 px |
| Mosaico promocional destacado *(Marquee promo tile)* | `store/cws/assets/promo-marquee-1400x560.png` | 1400 × 560 px |

---

## 2. Ficha de la tienda (Store Listing) — Copiar y pegar

- **Nombre de la extensión:**  
  `Submitt: Postular en Computrabajo y Bumeran` *(toma del `manifest.json`)*
- **Resumen (Summary — máx. 132 caracteres):**  
  `Postula en Computrabajo y Bumeran con tu CV en PDF. Filtra vacantes por sueldo, completa formularios y guarda tus respuestas.`
- **Descripción detallada:**

```text
Submitt lee tu CV en PDF y completa formularios en Computrabajo y Bumeran desde el panel lateral de Chrome, sin inventar experiencia y usando tus sesiones ya abiertas.

Cómo te ayuda al postular:

• Lectura de CV en PDF o importación del portal
Extrae tu trayectoria, formación y habilidades una sola vez. Si ya tienes un perfil completo en Computrabajo o Bumeran, puedes importarlo con un clic.

• Filtro por sueldo y términos clave antes de abrir el formulario
Fija tu salario mínimo esperado y las palabras que buscas o prefieres evitar. Submitt revisa la lista de resultados y omite los avisos fuera de rango sin gastar tus créditos.

• Respuestas fieles a tu perfil
Completa sueldo pretendido, disponibilidad y requisitos usando únicamente tu CV y tus preferencias confirmadas. Cuando un aviso pide un dato nuevo, se detiene para preguntarte y lo recuerda para las siguientes postulaciones.

• Tres formas de postular
1. Aviso individual: revisa y edita cualquier respuesta en pantalla antes de enviar.
2. En lote por página: recorre los avisos aptos de una búsqueda con pausas entre envíos.
3. Piloto programado: guarda hasta 10 enlaces de búsqueda filtrados para ejecutarlos por horario mientras tengas Chrome abierto.

• Historial y devolución ante imprevistos
Todo lo enviado queda guardado en https://submittcv.com/cuenta para revisarlo antes de tus entrevistas. Si una vacante cerró o cancelas ante un CAPTCHA, el crédito reservado vuelve a tu saldo.

Al crear tu cuenta recibes 5 postulaciones gratuitas para probarlo.
```

- **Categoría:** `Productividad` -> `Flujo de trabajo y planificación` *(Workflow & Planning)*
- **Idioma:** `Español (Latinoamérica)` *(o `Español`)*
- **URL oficial (Official URL):** `https://submittcv.com` *(verificar dominio en Search Console con la misma cuenta Google del Developer Dashboard)*
- **URL de página principal:** `https://submittcv.com`
- **URL de soporte:** `https://submittcv.com/contacto` (`soporte@submittcv.com` / `hola@submittcv.com`)
- **URL de política de privacidad:** `https://submittcv.com/privacidad`

---

## 3. Pestaña Privacidad (Privacy Practices) — Respuestas exactas para aprobar revisión

### Descripción de propósito único *(Single purpose description)*
```text
Ayudar a los usuarios a filtrar ofertas laborales por salario y requisitos y completar formularios de postulación en Computrabajo y Bumeran a partir de su propio CV en PDF desde el panel lateral de Chrome.
```

### Justificación de cada permiso *(Permission justifications)*

- **`sidePanel`**:  
  ```text
  Muestra la interfaz principal del asistente (carga de CV, afinidad con la oferta, controles de revisión y estado de postulación) acoplada junto a la pestaña de Computrabajo o Bumeran donde navega el usuario.
  ```
- **`tabs`**:  
  ```text
  Permite identificar cuando el usuario está viendo una oferta o búsqueda de Computrabajo/Bumeran, abrir en pestañas los enlaces guardados del piloto programado y cerrar automáticamente la pestaña de autenticación OAuth al completarse el inicio de sesión.
  ```
- **`activeTab`**:  
  ```text
  Otorga acceso temporal a la pestaña activa cuando el usuario abre el panel lateral manualmente para inspeccionar el aviso actual y capturar el estado visible del formulario antes de confirmar el envío.
  ```
- **`scripting`**:  
  ```text
  Inyecta de forma controlada el script de lectura y llenado de formularios únicamente en los dominios declarados de Computrabajo, Bumeran y submittcv.com cuando el usuario ejecuta una postulación o sincroniza su sesión.
  ```
- **`storage`**:  
  ```text
  Almacena localmente el token de sesión del usuario en Submitt, la preferencia de tema visual (claro/oscuro/sistema), las configuraciones cacheadas de selectores y las URLs de búsquedas programadas.
  ```
- **`alarms`**:  
  ```text
  Programa las rondas periódicas del piloto automático configurado explícitamente por el usuario mientras el navegador está abierto.
  ```
- **`host_permissions` (`submittcv.com`, `computrabajo.*`, `bumeran.*`)**:  
  ```text
  Se limita estrictamente a los portales laborales compatibles (Computrabajo y Bumeran en sus dominios regionales) para leer ofertas y completar formularios bajo acción del usuario, y a submittcv.com para sincronizar sesión, tema y perfil. No accede a ningún otro sitio web.
  ```
- **¿Utiliza código remoto? *(Are you using remote code?)*:**  
  Marcar **NO** (`No, I am not using remote code`). Todo el JS está empaquetado dentro del `.zip`.

### Uso de datos *(Data usage disclosures)*
Marcar únicamente las casillas reales:
- **Información personal identificable** *(nombre, correo y contenido del CV que el usuario sube voluntariamente para responder postulaciones)*
- **Información de autenticación** *(token JWT de Submitt almacenado en `chrome.storage.local`)*
- **Contenido del sitio web** *(texto de la oferta y campos del formulario en Computrabajo/Bumeran para evaluarlos y rellenarlos)*
- **Actividad del usuario** *(registro de envíos realizados por el usuario en Submitt)*

Marcar las **3 declaraciones de Uso Limitado**:
1. No vendo los datos a terceros.
2. No los uso para fines ajenos al propósito único de la extensión.
3. No los uso para solvencia crediticia ni préstamos.

---

## 4. Notas para el revisor de Chrome Web Store *(Testing instructions)*

Pegar en el cuadro de instrucciones de revisión si te lo piden:
```text
1. Install the extension and open https://submittcv.com/login to create a free test account (includes 3 free test credits) or sign in with Google.
2. Upload any sample PDF resume in the side panel or at https://submittcv.com/cuenta.
3. Open a public job listing on https://pe.computrabajo.com or https://www.bumeran.com.pe and click the Submitt extension icon to open the side panel.
4. Keep "Revisar antes de enviar" enabled to inspect how the extension matches the offer and fills form fields without submitting automatically.
```

---

## 5. Paso obligatorio al instante de publicar (CORS en VPS)

Apenas subas el borrador o publiques la extensión, Chrome Web Store te mostrará su **ID permanente de 32 letras** en la URL del dashboard (`https://chrome.google.com/webstore/devconsole/.../edit` o en **Estado** -> ID del elemento).

Agrégalo en el VPS dentro de `/opt/submitt/server/.env`:
```env
ALLOWED_EXTENSION_IDS=pon_aqui_el_id_de_32_letras
```
Y recrea el servidor:
```bash
cd /opt/submitt && docker compose up -d --force-recreate app
```
Sin ese ID en `ALLOWED_EXTENSION_IDS`, el navegador bloqueará por CORS las peticiones de la extensión publicada hacia `https://submittcv.com/api/*`.
