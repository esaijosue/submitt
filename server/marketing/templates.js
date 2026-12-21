import { resolveEmailPublicOrigin } from './origin.js';
import { createClickTrackingUrl, createOpenTrackingUrl } from './tracking.js';

export function escapeEmailHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHref(rawUrl, baseUrl) {
  const val = String(rawUrl || '').trim();
  if (!val) return `${baseUrl}/`;
  if (val.startsWith('/')) return `${baseUrl}${val}`;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Fallback to root
  }
  return `${baseUrl}/`;
}

function formatInlineMarkdown(rawText, baseUrl) {
  let escaped = escapeEmailHtml(rawText);
  escaped = escaped.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_m, label, url) => {
      const safeHref = escapeEmailHtml(sanitizeHref(url, baseUrl));
      return `<a href="${safeHref}" target="_blank" style="color:#000DFF;text-decoration:underline;font-weight:500;">${label}</a>`;
    }
  );
  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong style="font-weight:600;color:#1A1917;">$1</strong>');
  return escaped;
}

function renderRichBodyBlocks(blocks, baseUrl) {
  return blocks
    .map((block) => {
      const lines = String(block || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (!lines.length) return '';
      const isBulletList = lines.every((l) => l.startsWith('- ') || l.startsWith('• '));
      if (isBulletList) {
        const itemsHtml = lines
          .map((l) => `<li style="margin:0 0 8px;">${formatInlineMarkdown(l.slice(2).trim(), baseUrl)}</li>`)
          .join('');
        return `<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.6;color:#3A3833;">${itemsHtml}</ul>`;
      }
      return `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#3A3833;">${formatInlineMarkdown(lines.join(' '), baseUrl)}</p>`;
    })
    .filter(Boolean)
    .join('\n');
}

export function interpolateTemplateTokens(text, vars = {}) {
  return String(text ?? '')
    .replace(/\{nombre\}|\{name\}/gi, vars.safeName || 'hola')
    .replace(/\{email\}/gi, vars.email || '')
    .replace(/\{plan\}/gi, vars.planName || 'Free')
    .replace(/\{creditos\}|\{credits\}/gi, String(vars.creditsBalance ?? 0))
    .replace(/\{limite_diario\}|\{daily_limit\}/gi, String(vars.dailyLimit ?? 3));
}

function getPlanLabel(planId) {
  const key = String(planId || 'free').toLowerCase();
  if (key === 'pack_30') return 'Starter';
  if (key === 'plus_90') return 'Plus';
  if (key === 'pro_150') return 'Pro';
  if (key === 'accelerator_250') return 'Pack Acelerador';
  return 'Free';
}

function formatExpiryEs(isoDate) {
  if (!isoDate) return '30 días';
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return '30 días';
  return new Date(ms).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
}

const TEMPLATES = {
  // 1. REGISTERED_NO_CV
  nocv_quick_upload: ({ safeName }) => ({
    subject: `${safeName}, sube tu CV en PDF en 20 segundos y prueba Submitt`,
    preheader: 'Tu plan gratuito ya está listo para usar en Computrabajo y Bumeran.',
    headline: `Tu cuenta está lista, ${safeName}`,
    paragraphs: [
      'Creaste tu cuenta gratuita en Submitt, pero todavía falta el paso principal: **cargar tu CV en PDF**.',
      'Apenas lo subas, Submitt extrae tus habilidades, años de experiencia y pretensiones para llenar formularios de Computrabajo y Bumeran en segundos.'
    ],
    highlightBox: 'Paso único: entra a Mi Cuenta → Perfil y CV → Cargar CV (PDF máx. 5 MB).',
    ctaLabel: 'Subir mi CV ahora',
    ctaPath: '/cuenta?tab=profile',
    psNote: 'P.D. Tu plan gratuito de bienvenida sigue listo para tu primera postulación.'
  }),

  nocv_install_extension: ({ safeName }) => ({
    subject: 'Cómo postular en Computrabajo y Bumeran en 3 pasos desde Chrome',
    preheader: 'CV en PDF + Extensión Chrome = cero formularios repetidos a mano.',
    headline: 'Ahorra horas llenando cuestionarios',
    paragraphs: [
      `Hola ${safeName}, si postulas seguido en Computrabajo o Bumeran, sabes lo pesado que es responder las mismas preguntas de sueldo, distrito y experiencia en cada aviso.`,
      'Con Submitt solo haces esto una vez:\n- Subes tu CV en PDF y fijas tu salario mínimo.\n- Abres la extensión de Chrome frente a una vacante.\n- Revisas las respuestas propuestas antes de enviar.'
    ],
    ctaLabel: 'Ir a Mi Cuenta y completar pasos',
    ctaPath: '/cuenta'
  }),

  nocv_truthful_answers: ({ safeName }) => ({
    subject: '¿Cómo responde Submitt las preguntas filtro?',
    preheader: 'Responde con los datos de tu CV y te pregunta antes de enviar si falta algo.',
    headline: 'Control total antes de enviar cada postulación',
    paragraphs: [
      `Hola ${safeName}, en Submitt tú mantienes el control de cada respuesta.`,
      'Si una vacante pregunta por una licencia o requisito que no aparece en tu CV, la extensión se detiene y te pregunta antes de enviar. Además, guarda tu respuesta para futuros avisos.'
    ],
    highlightBox: 'Tú decides si revisar cada envío paso a paso o activar el filtro automático por salario.',
    ctaLabel: 'Cargar mi CV y probar gratis',
    ctaPath: '/cuenta?tab=profile'
  }),

  nocv_human_checkin: ({ safeName }) => ({
    subject: `¿Tuviste algún problema subiendo tu CV, ${safeName}?`,
    preheader: 'Respuesta rápida: cuéntanos si algo falló con tu PDF.',
    headline: '¿Hubo algún inconveniente?',
    paragraphs: [
      `Hola ${safeName}, vi que abriste tu cuenta hace un par de semanas pero aún no cargaste tu currículum.`,
      'Si tu PDF dio error, pesa más de 5 MB o usas un portal distinto, respóndeme este correo y lo revisamos contigo.'
    ],
    ctaLabel: 'Escribir a soporte',
    ctaPath: '/contacto',
    psNote: 'Después de este mensaje pausaremos los recordatorios automáticos para no llenar tu bandeja.'
  }),

  // 2. CV_READY_INACTIVE
  cvready_first_apply: ({ safeName, creditsBalance }) => ({
    subject: `${safeName}, tu CV ya está listo: haz tu primera postulación hoy`,
    preheader: `Tienes ${creditsBalance} envíos gratuitos disponibles para Computrabajo y Bumeran.`,
    headline: 'Solo falta probarlo en una vacante real',
    paragraphs: [
      `¡Bien hecho, ${safeName}! Tu CV ya está procesado en Submitt y tienes **${creditsBalance} postulaciones gratis** disponibles.`,
      'Abre cualquier oferta en Computrabajo o Bumeran, pulsa el ícono de Submitt en Chrome y mira cómo evalúa tu afinidad y completa las preguntas filtro en segundos.'
    ],
    ctaLabel: 'Ver mi panel en Mi Cuenta',
    ctaPath: '/cuenta'
  }),

  cvready_salary_filter: ({ safeName }) => ({
    subject: 'Truco: evita perder tiempo en avisos que pagan menos de tu mínimo',
    preheader: 'Configura tu pretensión salarial y palabras a excluir una sola vez.',
    headline: 'Filtra ofertas antes de postular',
    paragraphs: [
      `Hola ${safeName}, en tu pestaña Perfil y CV puedes fijar tu **pretensión salarial mínima (S/)** y palabras a excluir (por ejemplo: prácticas, trainee, ad honorem).`,
      'Cuando recorras páginas de resultados con Submitt, las vacantes por debajo de tu monto se omiten solas para no gastar tus envíos ni tu tiempo.'
    ],
    ctaLabel: 'Ajustar mis filtros salariales',
    ctaPath: '/cuenta?tab=profile'
  }),

  cvready_credits_waiting: ({ safeName, creditsBalance, expiryLabel }) => ({
    subject: `Tienes ${creditsBalance} envíos gratis activos (vigencia hasta ${expiryLabel})`,
    preheader: 'Úsalos en tus próximas postulaciones en Computrabajo o Bumeran.',
    headline: 'No dejes pasar tus envíos de prueba',
    paragraphs: [
      `Hola ${safeName}, te recordamos que conservas **${creditsBalance} créditos gratuitos** vigentes hasta el ${expiryLabel}.`,
      'Pruébalos hoy en una búsqueda real: cada postulación guarda las respuestas enviadas en tu historial para cuando te llamen a entrevista.'
    ],
    ctaLabel: 'Abrir Mi Cuenta',
    ctaPath: '/cuenta'
  }),

  cvready_portal_help: ({ safeName }) => ({
    subject: '¿Alguna duda instalando la extensión de Chrome?',
    preheader: 'Guía rápida para conectar Submitt con Computrabajo y Bumeran.',
    headline: '¿Necesitas ayuda para arrancar?',
    paragraphs: [
      `Hola ${safeName}, notamos que tu CV ya está cargado pero aún no registras tu primera postulación.`,
      'Si necesitas ayuda conectando la extensión de Chrome o ajustando tus preferencias, entra a Mi Cuenta donde tienes los enlaces directos paso a paso, o responde a este correo.'
    ],
    ctaLabel: 'Ver guía de primeros pasos',
    ctaPath: '/cuenta'
  }),

  // 3. FREE_EXPLORING
  exploring_batch_tips: ({ safeName, creditsBalance }) => ({
    subject: `¡Buen inicio, ${safeName}! Aprovecha mejor tus ${creditsBalance} envíos restantes`,
    preheader: 'Revisa tus respuestas guardadas y afina tu afinidad mínima.',
    headline: 'Sácale el máximo provecho a tu perfil',
    paragraphs: [
      `Qué bueno ver tu primera postulación en Submitt, ${safeName}. Aún te quedan **${creditsBalance} envíos** en tu cuenta gratuita.`,
      'Consejo práctico: revisa tu historial en Mi Cuenta y ajusta tus **palabras obligatorias** y **afinidad mínima (%)** en Perfil y CV para apuntar solo a vacantes donde tengas más chances de entrevista.'
    ],
    ctaLabel: 'Revisar mi historial y filtros',
    ctaPath: '/cuenta'
  }),

  exploring_batch_mode: ({ safeName }) => ({
    subject: 'Cómo postular a toda una página de resultados en automático',
    preheader: 'Pasa de postular aviso por aviso a recorrer páginas enteras filtrando por sueldo.',
    headline: 'Deja que el lote trabaje por ti',
    paragraphs: [
      `Hola ${safeName}, además de postular oferta por oferta, Submitt incluye el **modo por lote** en la extensión.`,
      'Abres tu búsqueda en Computrabajo o Bumeran, presionas iniciar lote y Submitt evalúa cada aviso, salta los que no cumplen tu salario o palabras clave y postula en orden manteniendo pausas seguras.'
    ],
    highlightBox: 'Con el Plan Starter (S/ 15/mes) desbloqueas 60 postulaciones y hasta 15 envíos diarios.',
    ctaLabel: 'Ver planes y límites',
    ctaPath: '/cuenta?tab=billing'
  }),

  exploring_starter_anchor: ({ safeName }) => ({
    subject: 'Starter (S/ 15/mes): 60 postulaciones listas sin llenar formularios',
    preheader: 'S/ 0.25 por postulación con pago directo por Yape o tarjeta.',
    headline: 'Más entrevistas en menos tiempo',
    paragraphs: [
      `Hola ${safeName}, ya probaste cómo Submitt responde formularios desde tu CV.`,
      'Cuando quieras acelerar tu búsqueda, el **Plan Starter (S/ 15)** te da 60 postulaciones al mes (hasta 15 por día), equivalente a S/ 0.25 por postulación, con activación inmediata por Yape o tarjeta.'
    ],
    ctaLabel: 'Ver Plan Starter (S/ 15)',
    ctaPath: '/cuenta?tab=billing'
  }),

  exploring_autopilot_pitch: ({ safeName }) => ({
    subject: 'Piloto automático en Chrome: programa rondas cada pocas horas',
    preheader: 'Guarda tus búsquedas filtradas y deja que Submitt postule mientras trabajas.',
    headline: 'Tu búsqueda laboral en piloto automático',
    paragraphs: [
      `Hola ${safeName}, si quieres estar entre los primeros postulantes apenas salen nuevas vacantes, el **Piloto Automático** de Submitt te permite guardar hasta 10 búsquedas ya filtradas y programar rondas dentro de tu tope diario.`,
      'Está disponible con nuestros planes Starter (60 envíos · S/ 15), Plus (120 envíos · S/ 25) y Pro (180 envíos · S/ 35).'
    ],
    ctaLabel: 'Comparar planes en Mi Cuenta',
    ctaPath: '/cuenta?tab=billing'
  }),

  // 4. FREE_EXHAUSTED
  exhausted_unlock_starter: ({ safeName }) => ({
    subject: `${safeName}, completaste tus envíos gratis: sigue hoy desde S/ 15`,
    preheader: 'Activa 60 o 120 postulaciones al instante con Yape o tarjeta.',
    headline: 'No frenes tu búsqueda laboral',
    paragraphs: [
      `¡Excelente ritmo, ${safeName}! Aprovechaste todos tus envíos gratuitos en Submitt.`,
      'Para seguir postulando a vacantes recién publicadas sin llenar formularios a mano, activa al instante **Starter (60 envíos · S/ 15)** o **Plus (120 envíos · S/ 25)** con Yape o tarjeta desde Mi Cuenta.'
    ],
    highlightBox: 'Starter: S/ 15 (60 envíos) · Plus Recomendado: S/ 25 (120 envíos) · Pro: S/ 35 (180 envíos) · Pack Acelerador: S/ 79 (250 envíos / 60 días + CV ATS).',
    ctaLabel: 'Recargar créditos ahora',
    ctaPath: '/cuenta?tab=billing'
  }),

  exhausted_time_roi: ({ safeName }) => ({
    subject: '¿Cuántas horas toma postular a 120 empleos a mano?',
    preheader: 'Por S/ 25 (Plan Plus), Submitt automatiza 120 postulaciones filtradas por tu sueldo.',
    headline: 'Dedica tu energía a las entrevistas, no a los formularios',
    paragraphs: [
      `Hola ${safeName}, completar 120 formularios entre Computrabajo y Bumeran manualmente puede tomar más de 15 horas entre filtros, preguntas repetidas y sueldos ocultos.`,
      'Con el **Plan Plus (S/ 25)** obtienes 120 postulaciones (S/ 0.21 cada una), hasta 20 al día y piloto automático en Chrome para llegar primero a cada convocatoria.'
    ],
    ctaLabel: 'Activar Plan Plus (S/ 25)',
    ctaPath: '/cuenta?tab=billing'
  }),

  exhausted_plan_comparison: ({ safeName }) => ({
    subject: 'Elige el plan exacto para tu ritmo de búsqueda',
    preheader: 'Starter 60, Plus 120 o Pro 180 envíos, sin renovación automática oculta.',
    headline: 'Planes claros en soles, pago con Yape o tarjeta',
    paragraphs: [
      `Hola ${safeName}, aquí tienes el resumen rápido para elegir según cuántas vacantes postules por semana:\n- **Starter (S/ 15 / 30 días):** 60 envíos · máx. 15 por día.\n- **Plus Recomendado (S/ 25 / 30 días):** 120 envíos · máx. 20 por día.\n- **Pro (S/ 35 / 30 días):** 180 envíos · máx. 30 por día.\n- **Pack Acelerador (S/ 79 / 60 días):** 250 envíos · incluye descarga de tu CV formato ATS en PDF.`
    ],
    ctaLabel: 'Elegir mi plan en Mi Cuenta',
    ctaPath: '/cuenta?tab=billing'
  }),

  exhausted_history_safe: ({ safeName }) => ({
    subject: 'Tu historial de postulaciones y CV siguen disponibles en Submitt',
    preheader: 'Consulta tus respuestas enviadas cuando te llamen a entrevista.',
    headline: 'Todo tu historial sigue a un clic',
    paragraphs: [
      `Hola ${safeName}, aunque tu saldo actual está en 0 envíos, tu CV estructurado, tus respuestas aprendidas y el historial completo de puestos a los que ya postulaste siguen disponibles gratis en Mi Cuenta.`,
      'Cuando quieras retomar una nueva ola de postulaciones, puedes activar un paquete mensual en segundos.'
    ],
    ctaLabel: 'Ver mi historial de postulaciones',
    ctaPath: '/cuenta'
  }),

  exhausted_no_lockin: ({ safeName }) => ({
    subject: 'Sin contratos largos: usa Submitt solo el mes que buscas empleo',
    preheader: 'Pagos de 30 días por Yape o tarjeta sin ataduras.',
    headline: 'Flexibilidad total mientras encuentras trabajo',
    paragraphs: [
      `Hola ${safeName}, en Submitt no creemos en suscripciones difíciles de cancelar. Compras tu ciclo de 30 días cuando estás en búsqueda activa y listo.`,
      'Si esta semana salieron buenas ofertas en tu rubro, puedes activar Starter (S/ 15) en menos de 1 minuto con tu código de aprobación de Yape.'
    ],
    ctaLabel: 'Ir a Créditos',
    ctaPath: '/cuenta?tab=billing'
  }),

  // 5. PAID_ACTIVE
  paid_vip_onboarding: ({ safeName, planName, creditsBalance, dailyLimit }) => ({
    subject: `¡Plan ${planName} activo, ${safeName}! Así le sacas el máximo partido`,
    preheader: `Tienes ${creditsBalance} postulaciones y hasta ${dailyLimit} envíos diarios.`,
    headline: `Bienvenido a Submitt ${planName}`,
    paragraphs: [
      `Gracias por confiar en Submitt, ${safeName}. Tu plan **${planName}** está activo con **${creditsBalance} envíos** disponibles y un límite seguro de hasta **${dailyLimit} postulaciones por día**.`,
      'Te recomendamos revisar que tu pretensión salarial y palabras excluidas estén actualizadas en Perfil y CV para que cada envío vaya directo a ofertas que sí te interesan.'
    ],
    ctaLabel: 'Revisar mi panel y filtros',
    ctaPath: '/cuenta?tab=profile'
  }),

  paid_autopilot_setup: ({ safeName, planName }) => ({
    subject: `Tip ${planName}: configura tus búsquedas en Piloto Automático`,
    preheader: 'Postula de forma ordenada con pausas seguras anti-bloqueo.',
    headline: 'Llega primero a las vacantes nuevas',
    paragraphs: [
      `Hola ${safeName}, con tu plan **${planName}** puedes aprovechar al máximo el **Piloto Automático** desde la extensión Chrome.`,
      'Abre Computrabajo o Bumeran con tus filtros de puesto, ciudad y fecha aplicados, guarda esa URL en Piloto y programa cada cuántas horas quieres que corra dentro de tu tope diario.'
    ],
    highlightBox: 'Si un portal muestra CAPTCHA, Submitt pausa automáticamente para proteger tu cuenta.',
    ctaLabel: 'Abrir Mi Cuenta',
    ctaPath: '/cuenta'
  }),

  paid_interview_tracking: ({ safeName }) => ({
    subject: 'Prepárate para entrevistas revisando tus respuestas exactas',
    preheader: 'Cada puesto guarda sueldo pretendido, afinidad y respuestas enviadas.',
    headline: 'Cuando te llamen, ten todo a la mano',
    paragraphs: [
      `Hola ${safeName}, en tu tabla de Postulaciones en Mi Cuenta puedes cambiar el estado de cada aviso (Vista, Entrevista, Descartada) y abrir el detalle de **Respuestas**.`,
      'Así, antes de contestar la llamada de RR.HH., sabes exactamente qué pretensión salarial y disponibilidad enviaste en esa postulación.'
    ],
    ctaLabel: 'Ver mis postulaciones',
    ctaPath: '/cuenta'
  }),

  paid_cycle_summary: ({ safeName, planName, creditsBalance, expiryLabel }) => ({
    subject: `Balance de tu ciclo ${planName}: te quedan ${creditsBalance} envíos`,
    preheader: `Tu ciclo actual vence el ${expiryLabel}.`,
    headline: 'Resumen de tu mes en Submitt',
    paragraphs: [
      `Hola ${safeName}, te compartimos el estado de tu ciclo **${planName}**: aún tienes **${creditsBalance} postulaciones disponibles** vigentes hasta el **${expiryLabel}**.`,
      'Aprovecha tus envíos restantes en las convocatorias de esta semana antes del cierre del ciclo.'
    ],
    ctaLabel: 'Ir a Mi Cuenta',
    ctaPath: '/cuenta'
  }),

  // 6. PAID_EXPIRING_SOON
  expiring_heads_up: ({ safeName, planName, creditsBalance, expiryLabel }) => ({
    subject: `Aviso: tu plan ${planName} vence el ${expiryLabel} (${safeName})`,
    preheader: `Te quedan ${creditsBalance} envíos por usar antes del cierre del ciclo.`,
    headline: `Tu ciclo ${planName} está por terminar`,
    paragraphs: [
      `Hola ${safeName}, te avisamos con tiempo que tu plan **${planName}** finaliza el **${expiryLabel}** y todavía cuentas con **${creditsBalance} envíos disponibles**.`,
      'Aprovéchalos antes de esa fecha y renueva solo cuando quieras continuar.'
    ],
    ctaLabel: 'Ver mi saldo y renovar',
    ctaPath: '/cuenta?tab=billing'
  }),

  expiring_use_remaining: ({ safeName, creditsBalance }) => ({
    subject: `Aprovecha tus últimos ${creditsBalance} envíos antes del corte`,
    preheader: 'Activa una ronda rápida en Computrabajo y Bumeran hoy.',
    headline: 'No dejes envíos sin usar',
    paragraphs: [
      `Hola ${safeName}, aún conservas **${creditsBalance} postulaciones** de tu ciclo actual.`,
      'Lanza una ronda en lote o piloto hoy mismo para que ninguna buena oferta se quede sin tu postulación antes de que la cuenta regrese al plan Free.'
    ],
    ctaLabel: 'Renovar o ajustar plan',
    ctaPath: '/cuenta?tab=billing'
  }),

  expiring_last_call: ({ safeName, planName }) => ({
    subject: `Últimos días de tu plan ${planName}: renueva o cambia a Starter (S/ 15)`,
    preheader: 'Elige el plan que mejor se ajuste a tu siguiente mes.',
    headline: 'Mantén tu ritmo sin interrupciones',
    paragraphs: [
      `Hola ${safeName}, tu ciclo ${planName} está en sus últimos días.`,
      'Puedes renovar tu mismo plan con Yape o tarjeta desde Mi Cuenta, o elegir **Starter (S/ 15 / 60 envíos)** si ahora necesitas un volumen más moderado.'
    ],
    ctaLabel: 'Elegir plan para mi próximo ciclo',
    ctaPath: '/cuenta?tab=billing'
  }),

  // 7. CHURNED_EXPIRED
  churned_profile_preserved: ({ safeName }) => ({
    subject: 'Tu ciclo venció, pero tu CV e historial siguen guardados en Submitt',
    preheader: 'Tu CV, preferencias e historial siguen guardados en tu cuenta.',
    headline: 'Todo tu progreso sigue intacto',
    paragraphs: [
      `Hola ${safeName}, tu ciclo de 30 días finalizó y tu saldo quedó en 0 créditos disponibles.`,
      'Tu CV en PDF, tus preferencias salariales, respuestas aprendidas y todo tu historial de postulaciones siguen guardados para cuando decidas retomar.'
    ],
    ctaLabel: 'Ver Mi Cuenta',
    ctaPath: '/cuenta'
  }),

  churned_starter_return: ({ safeName }) => ({
    subject: `${safeName}, ¿sigues buscando empleo? Reactiva 60 envíos por S/ 15`,
    preheader: 'Activa Starter o Plus en segundos con Yape o tarjeta.',
    headline: 'Retoma tus postulaciones en segundos',
    paragraphs: [
      `Hola ${safeName}, si todavía estás evaluando oportunidades en Computrabajo o Bumeran, puedes reactivar **Starter (60 envíos · S/ 15)** o **Plus (120 envíos · S/ 25)** al instante.`,
      'Tu perfil y filtros ya están configurados: apenas actives tu plan, la extensión vuelve a postular a toda velocidad.'
    ],
    ctaLabel: 'Reactivar mi plan',
    ctaPath: '/cuenta?tab=billing'
  }),

  churned_whats_improved: ({ safeName }) => ({
    subject: 'Mejoras recientes en Submitt para Computrabajo y Bumeran',
    preheader: 'Mayor precisión en preguntas filtro y estabilidad en listas SPA.',
    headline: 'Seguimos afinando el agente de postulación',
    paragraphs: [
      `Hola ${safeName}, en las últimas semanas mejoramos la precisión al responder preguntas de experiencia acumulada, filtros numéricos de pretensión salarial y el manejo de listas en Computrabajo y Bumeran.`,
      'Si quieres probar las mejoras, tienes tus envíos Free listos o puedes activar Starter cuando tengas una buena búsqueda.'
    ],
    ctaLabel: 'Entrar a Submitt',
    ctaPath: '/cuenta'
  }),

  churned_feedback: ({ safeName }) => ({
    subject: `¿Ya conseguiste trabajo, ${safeName}? Cuéntanos cómo te fue`,
    preheader: 'Una respuesta de 1 línea nos ayuda muchísimo a mejorar Submitt.',
    headline: '¿Cómo va tu búsqueda?',
    paragraphs: [
      `Hola ${safeName}, te escribo personalmente para saber cómo te fue con tu búsqueda laboral.`,
      'Si ya conseguiste empleo, ¡felicidades! Y si hubo algo que le faltó a Submitt o algún portal donde te gustaría usarlo, responde este correo con toda confianza.'
    ],
    ctaLabel: 'Contarnos tu experiencia',
    ctaPath: '/contacto'
  }),

  // TRANSACTIONAL TEMPLATES
  tx_welcome: ({ safeName }) => ({
    subject: `¡Bienvenido a Submitt, ${safeName}! Tu cuenta ya está lista`,
    preheader: 'Sube tu CV en PDF y postula en Computrabajo y Bumeran sin llenar formularios a mano.',
    headline: `Bienvenido a Submitt, ${safeName}`,
    paragraphs: [
      'Tu cuenta fue creada correctamente. Ya tienes acceso a tu **plan gratuito** para probar la plataforma.',
      'Para empezar en menos de 1 minuto:\n- Sube tu CV en PDF en **Mi Cuenta → Perfil y CV**.\n- Instala la extensión de Chrome y fija tu pretensión salarial mínima.\n- Abre una oferta en Computrabajo o Bumeran y revisa tus respuestas antes de enviar.'
    ],
    ctaLabel: 'Subir mi CV y empezar',
    ctaPath: '/cuenta?tab=profile',
    psNote: '¿Dudas? Escríbenos a hola@submittcv.com o responde este correo.'
  }),

  tx_payment_approved: ({ safeName, planName, creditsBalance, dailyLimit, expiryLabel, amountLabel }) => ({
    subject: `Pago confirmado: tu plan ${planName} ya está activo (${creditsBalance} envíos)`,
    preheader: `Recibimos tu pago${amountLabel ? ` (${amountLabel})` : ''} y acreditamos tus envíos.`,
    headline: `¡Plan ${planName} activado!`,
    paragraphs: [
      `Hola ${safeName}, confirmamos tu pago${amountLabel ? ` de **${amountLabel}**` : ''} y ya acreditamos tu ciclo **${planName}**.`,
      `Resumen de tu cuenta:\n- **Plan activo:** ${planName}\n- **Créditos disponibles:** ${creditsBalance} postulaciones\n- **Tope diario seguro:** hasta ${dailyLimit} envíos por día\n- **Vigencia del ciclo:** hasta el ${expiryLabel}`
    ],
    highlightBox: 'Tip: recuerda configurar tu pretensión salarial y palabras excluidas en Perfil y CV antes de lanzar un lote.',
    ctaLabel: 'Ir a Mi Cuenta',
    ctaPath: '/cuenta'
  }),

  tx_password_reset: ({ safeName, resetUrl }) => ({
    subject: 'Restablece tu contraseña en Submitt',
    preheader: 'Usa este enlace de un solo uso (válido por 24 horas) para definir una nueva contraseña.',
    headline: 'Restablecer contraseña',
    paragraphs: [
      `Hola ${safeName}, recibimos una solicitud para restablecer la contraseña de tu cuenta en Submitt.`,
      'Pulsa el botón de abajo para elegir una nueva contraseña. Este enlace es de un solo uso y caduca en 24 horas.'
    ],
    highlightBox: 'Si no solicitaste este cambio, ignora este correo; tu contraseña actual seguirá intacta.',
    ctaLabel: 'Restablecer contraseña',
    ctaPath: resetUrl || '/login',
    psNote: '¿Necesitas ayuda? Escríbenos a soporte@submittcv.com.'
  }),

  tx_verify_email: ({ safeName, verifyUrl }) => ({
    subject: 'Confirma tu correo para activar tus 10 créditos gratis',
    preheader: 'Haz clic en este enlace para verificar tu correo y activar tus créditos gratis en Submitt.',
    headline: 'Confirma tu correo en Submitt',
    paragraphs: [
      `Hola ${safeName}, gracias por registrarte en Submitt.`,
      'Para proteger la plataforma y activar tus **10 créditos gratis**, confirma tu correo pulsando el botón de abajo (válido por 24 horas).'
    ],
    highlightBox: 'Apenas confirmes tu correo, tus 10 créditos gratis aparecerán automáticamente en Mi Cuenta.',
    ctaLabel: 'Confirmar correo y activar créditos',
    ctaPath: verifyUrl || '/cuenta',
    psNote: 'Si no creaste esta cuenta, puedes ignorar este mensaje.'
  })
};

export function renderEmailShell({
  subject,
  preheader = '',
  headline,
  paragraphs = [],
  highlightBox = '',
  ctaLabel = 'Ir a Submitt',
  ctaUrl,
  psNote = '',
  unsubscribeUrl = '',
  baseUrl,
  isTransactional = false,
  tracking = null
}) {
  const cleanBase = String(baseUrl || 'https://submittcv.com').replace(/\/+$/, '');
  const logoSrc = `${cleanBase}/public/LogoSubmittBlue.png`;
  const prefsUrl = `${cleanBase}/cuenta?tab=profile`;
  const resolvedCta = sanitizeHref(ctaUrl, cleanBase);
  const finalCtaUrl =
    tracking?.enabled && tracking?.logId && tracking?.secret
      ? createClickTrackingUrl({
          baseUrl: cleanBase,
          logId: tracking.logId,
          targetUrl: resolvedCta,
          secret: tracking.secret
        })
      : resolvedCta;

  const pixelHtml =
    tracking?.enabled && tracking?.logId && tracking?.secret
      ? `<img src="${escapeEmailHtml(createOpenTrackingUrl({ baseUrl: cleanBase, logId: tracking.logId, secret: tracking.secret }))}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;opacity:0;" />`
      : '';

  const bodyHtml = renderRichBodyBlocks(paragraphs, cleanBase);

  const highlightHtml = highlightBox
    ? `<div style="margin:20px 0 24px;padding:14px 16px;background-color:#F5F4EE;border:1px solid #E5E3DA;border-radius:8px;font-size:13.5px;line-height:1.55;color:#1A1917;font-weight:500;">${formatInlineMarkdown(highlightBox, cleanBase)}</div>`
    : '';

  const psHtml = psNote
    ? `<p style="margin:22px 0 0;padding-top:16px;border-top:1px solid #ECEAE2;font-size:13px;line-height:1.55;color:#6B6860;">${formatInlineMarkdown(psNote, cleanBase)}</p>`
    : '';

  const footerReason = isTransactional
    ? 'Recibes este aviso transaccional por la actividad de tu cuenta en Submitt (submittcv.com).'
    : 'Recibes este correo porque creaste una cuenta en Submitt (submittcv.com).';

  const unsubLinksHtml = !isTransactional && unsubscribeUrl
    ? `<p style="margin:0;font-size:12px;line-height:1.5;color:#6B6860;">
         <a href="${escapeEmailHtml(unsubscribeUrl)}" target="_blank" style="color:#1A1917;text-decoration:underline;font-weight:500;">Dejar de recibir estos correos</a>
         &nbsp;·&nbsp;
         <a href="${escapeEmailHtml(prefsUrl)}" target="_blank" style="color:#6B6860;text-decoration:underline;">Gestionar preferencias</a>
       </p>`
    : `<p style="margin:0;font-size:12px;line-height:1.5;color:#6B6860;">
         <a href="${escapeEmailHtml(prefsUrl)}" target="_blank" style="color:#6B6860;text-decoration:underline;">Ir a Mi Cuenta</a>
       </p>`;

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:28px 16px;background-color:#F5F5F5;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1A1917;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeEmailHtml(preheader)}</div>
  <table width="100%" border="0" cellspacing="0" cellpadding="0">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E4E4E4;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:22px 28px 16px;border-bottom:1px solid #EFEFEF;">
              <a href="${escapeEmailHtml(cleanBase)}" target="_blank" style="text-decoration:none;display:inline-block;">
                <img src="${escapeEmailHtml(logoSrc)}" alt="Submitt" width="96" height="19" style="display:block;border:0;height:19px;width:auto;" />
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 24px;">
              <h1 style="margin:0 0 18px;font-size:20px;line-height:1.35;font-weight:600;color:#1A1917;">
                ${escapeEmailHtml(headline)}
              </h1>
              ${bodyHtml}
              ${highlightHtml}
              <div style="margin:24px 0 6px;">
                <a href="${escapeEmailHtml(finalCtaUrl)}" target="_blank" style="display:inline-block;background-color:#000DFF;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:7px;">
                  ${escapeEmailHtml(ctaLabel)}
                </a>
              </div>
              ${psHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 22px;background-color:#F5F4EE;border-top:1px solid #E5E3DA;text-align:center;">
              <p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#6B6860;">
                ${escapeEmailHtml(footerReason)}
              </p>
              ${unsubLinksHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
  ${pixelHtml}
</body>
</html>`;

  const textParts = [
    headline,
    '',
    ...paragraphs.map((p) => String(p).replace(/\*\*([^*]+)\*\*/g, '$1')),
    highlightBox ? `\n* ${highlightBox.replace(/\*\*([^*]+)\*\*/g, '$1')}` : '',
    '',
    `${ctaLabel}: ${resolvedCta}`,
    psNote ? `\n${psNote.replace(/\*\*([^*]+)\*\*/g, '$1')}` : '',
    '',
    '---',
    footerReason,
    !isTransactional && unsubscribeUrl ? `Dejar de recibir correos: ${unsubscribeUrl}` : `Mi Cuenta: ${prefsUrl}`
  ].filter(Boolean);

  return { html, text: textParts.join('\n') };
}

export function renderLifecycleTemplate(templateKey, ctx = {}) {
  const builder = TEMPLATES[templateKey];
  if (!builder) {
    throw new Error(`Unknown template: ${templateKey}`);
  }

  const baseUrl = resolveEmailPublicOrigin(ctx.config) && !ctx.baseUrl
    ? resolveEmailPublicOrigin(ctx.config)
    : String(ctx.baseUrl || 'https://submittcv.com').replace(/\/+$/, '');

  const firstName = String(ctx.fullName || ctx.firstName || '').trim().split(/\s+/)[0] || '';
  const safeName = firstName && firstName !== ctx.email ? firstName : 'hola';
  const planName = getPlanLabel(ctx.planId);
  const creditsBalance = Number(ctx.creditsBalance ?? 3);
  const dailyLimit = Number(ctx.dailyLimit ?? 3);
  const expiryLabel = formatExpiryEs(ctx.creditsExpiresAt);

  const copy = builder({
    ...ctx,
    safeName,
    planName,
    creditsBalance,
    dailyLimit,
    expiryLabel
  });

  const ctaUrl = sanitizeHref(copy.ctaPath || '/', baseUrl);
  const isTransactional = templateKey.startsWith('tx_');

  const { html, text } = renderEmailShell({
    subject: copy.subject,
    preheader: copy.preheader,
    headline: copy.headline,
    paragraphs: copy.paragraphs,
    highlightBox: copy.highlightBox,
    ctaLabel: copy.ctaLabel,
    ctaUrl,
    psNote: copy.psNote,
    unsubscribeUrl: ctx.unsubscribeUrl,
    baseUrl,
    isTransactional,
    tracking: ctx.tracking
  });

  return {
    subject: copy.subject,
    preheader: copy.preheader || '',
    html,
    text,
    templateKey
  };
}

export function renderCustomBroadcastEmail(input = {}) {
  const baseUrl = String(input.baseUrl || 'https://submittcv.com').replace(/\/+$/, '');
  const firstName = String(input.fullName || input.firstName || '').trim().split(/\s+/)[0] || '';
  const safeName = firstName && firstName !== input.email ? firstName : 'hola';
  const planName = getPlanLabel(input.planId);
  const vars = {
    safeName,
    email: input.email || '',
    planName,
    creditsBalance: Number(input.creditsBalance ?? 0),
    dailyLimit: Number(input.dailyLimit ?? 3)
  };

  const subject = interpolateTemplateTokens(String(input.subject || '').trim() || 'Submitt', vars);
  const preheader = interpolateTemplateTokens(String(input.preheader || '').trim(), vars);
  const headline = interpolateTemplateTokens(String(input.headline || '').trim() || subject, vars);
  const rawBody = interpolateTemplateTokens(String(input.bodyText || ''), vars);
  const blocks = rawBody
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const highlightBox = input.highlightBox?.trim()
    ? interpolateTemplateTokens(input.highlightBox.trim(), vars)
    : '';
  const psNote = input.psNote?.trim()
    ? interpolateTemplateTokens(input.psNote.trim(), vars)
    : '';
  const ctaLabel = interpolateTemplateTokens(String(input.ctaLabel || 'Ir a Submitt').trim(), vars);
  const ctaUrl = sanitizeHref(input.ctaPathOrUrl || '/', baseUrl);

  const { html, text } = renderEmailShell({
    subject,
    preheader,
    headline,
    paragraphs: blocks.length ? blocks : [''],
    highlightBox,
    ctaLabel,
    ctaUrl,
    psNote,
    unsubscribeUrl: input.unsubscribeUrl,
    baseUrl,
    isTransactional: false,
    tracking: input.tracking
  });

  return {
    subject,
    preheader,
    html,
    text,
    templateKey: 'manual_broadcast'
  };
}
