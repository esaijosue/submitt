export const WEB_COPY = {
  common: {
    httpError: (status) => `Error (${status})`,
    unexpectedError: 'Ocurrió un error inesperado.',
    saved: 'Guardado.',
    updated: 'Actualizado.',
    loading: 'Cargando...',
    emptyValue: '—',
    currencyPrefix: 'S/ ',
    defaultAvailability: 'Inmediata',
    defaultAvatar: 'U',
    defaultPdfName: 'cv.pdf'
  },
  sidebar: {
    expand: 'Expandir barra lateral',
    collapse: 'Contraer barra lateral'
  },
  auth: {
    loginHeading: 'Entra a tu cuenta',
    registerHeading: 'Crea tu cuenta',
    forgotHeading: 'Recuperar contraseña',
    resetHeading: 'Define tu nueva contraseña',
    extConnectedNotice: 'Sesión iniciada. Ya puedes volver al panel lateral de Submitt.',
    googleNotConfigured: 'Falta configurar GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el servidor.',
    googleFailed: 'No se pudo completar el acceso con Google.',
    googleSuspended: 'Cuenta suspendida.',
    forgotSentNotice: 'Si tu correo está registrado, recibirás un enlace para restablecer tu contraseña.',
    passwordMismatch: 'Las contraseñas no coinciden.',
    resetSuccessNotice: 'Contraseña actualizada. Ya puedes iniciar sesión con tu nueva clave.'
  },
  cv: {
    viewPdf: 'Ver CV',
    viewCv: 'Ver CV',
    loadedTitle: 'CV cargado',
    skillsCount: (count, updatedAt = '') =>
      updatedAt
        ? `${count} habilidades extraídas · Actualizado el ${updatedAt}`
        : `${count} habilidades extraídas`,
    noExtractedText: 'Sin texto extraído.',
    uploadingBtn: 'Cargando...',
    uploadBtn: 'Cargar CV',
    invalidFormat: 'Formato no permitido. Solo se acepta PDF (.pdf).',
    tooLarge: 'El PDF supera el límite de 5 MB.',
    readError: 'No se pudo leer el archivo PDF local.',
    uploadingNotice: (fileName) => `Subiendo y analizando ${fileName}...`,
    uploadedNotice: (fileName) => `✓ Listo — ${fileName} cargado correctamente.`,
    loadPdfError: 'No se pudo cargar la vista previa del PDF.'
  },
  apps: {
    emptyTable: 'Sin postulaciones todavía.',
    statusUpdateError: 'No se pudo actualizar el estado de la postulación.',
    statuses: {
      applied: 'Enviada',
      viewed: 'Vista',
      interview: 'Entrevista',
      rejected: 'Descartada',
      skipped: 'Omitida'
    }
  },
  onboarding: {
    extConnected: 'Conectada',
    extMissing: 'Pendiente',
    cvReady: 'CV listo',
    cvMissing: 'Falta PDF',
    firstAppDone: 'Enviada',
    firstAppPending: 'Sin envíos'
  },
  billing: {
    payButton: 'Comprar',
    selectedButton: 'Seleccionado',
    payLabel: 'Pagar',
    yapeInvalidPhone: 'Ingresa tu celular de 9 dígitos.',
    yapeInvalidOtp: 'Ingresa el código de 6 dígitos de Yape.',
    yapeInvalidDni: 'El DNI debe tener 8 dígitos.',
    yapeTokenError: 'No se pudo validar el código de Yape. Genera uno nuevo e intenta otra vez.',
    cardTokenError: 'Verifica los datos de tu tarjeta.',
    sdkLoadError: 'No se pudo cargar la pasarela. Recarga la página.',
    processingPayment: 'Procesando...',
    planSummary: (name, amount) => `${name} · S/ ${amount}`,
    paymentApproved: 'Pago aprobado. Tus créditos ya están en tu cuenta.',
    paymentPending: 'Pago en validación. Los créditos se sumarán al confirmarse.'
  },
  admin: {
    stats: {
      users: 'Usuarios',
      applications: 'Postulaciones',
      aiCost: 'Costo IA',
      revenue: 'Ingresos'
    },
    noPayments: 'Sin pagos pendientes.',
    noAlerts: 'Sin alertas recientes de selectores.',
    approve: 'Aprobar',
    reject: 'Rechazar',
    portalUpdated: (portal) => `${portal} actualizado.`,
    users: {
      countLabel: (shown, total) => (shown === total ? `${total} usuarios` : `${shown} de ${total}`),
      emptyMatch: 'Ningún usuario coincide con el filtro.',
      planOption: (name, credits) => `${name} (${credits} cr.)`,
      assignBtn: 'Asignar',
      planAssigned: (email, planName, credits) => `Plan ${planName} (${credits} créditos) asignado a ${email}.`,
      resetBtn: 'Restablecer clave',
      resetConfirmTitle: 'Enviar restablecimiento de contraseña',
      resetConfirmBody: (email) => `Se generará un enlace único válido por 24 horas y se enviará al correo de ${email}.`,
      resetConfirmBtn: 'Enviar enlace',
      resetEmailSent: (email) => `Enlace de restablecimiento enviado por correo a ${email}.`,
      resetLinkFallback: (email, url) => `Correo no enviado (SMTP sin configurar). Comparte este enlace con ${email}: ${url}`,
      deleteBtn: 'Eliminar',
      deleteConfirmTitle: 'Eliminar usuario permanentemente',
      deleteConfirmBody: (email) => `Se eliminará la cuenta de ${email}, su CV en PDF, postulaciones e historial de pagos. Esta acción no se puede deshacer.`,
      deleteConfirmBtn: 'Eliminar usuario',
      userDeleted: (email) => `Usuario ${email} eliminado correctamente.`,
      expiresPrefix: (dateStr) => `Vence ${dateStr}`,
      adminProtected: 'Admin'
    },
    marketing: {
      transportLabels: {
        resend: 'Resend API activo',
        smtp: 'SMTP configurado',
        mock: 'Modo pruebas',
        none: 'Sin configurar'
      },
      automationOn: 'Automatización activa',
      automationPaused: 'Automatización en pausa',
      configSaved: 'Reglas de email marketing guardadas.',
      dryRunDone: (n) => `Simulación lista: ${n} destinatarios elegibles.`,
      batchDone: (sent, failed) => `Lote completado: ${sent} enviados, ${failed} fallidos.`,
      testSent: (email) => `Correo de prueba enviado a ${email}.`,
      campaignSent: (sent, failed) => `Campaña enviada: ${sent} entregados, ${failed} fallidos.`,
      noEligible: 'No hay destinatarios elegibles en este momento.',
      noRecipientsSelected: 'Selecciona al menos un destinatario.',
      noLogs: 'Todavía no hay envíos registrados.',
      noCampaigns: 'Aún no hay campañas registradas.',
      confirmBatchTitle: 'Confirmar envío de lote',
      confirmBatchBody: (count, cooldownHours) =>
        `Se enviará el siguiente correo de secuencia a ${count} usuarios elegibles (respetando enfriamiento de ${cooldownHours}h y enlace de baja en 1 clic).`,
      confirmBroadcastTitle: 'Confirmar campaña manual',
      confirmBroadcastBody: (subject, count) =>
        `Se enviará "${subject}" a ${count} destinatarios seleccionados con saludo personalizado y baja en 1 clic.`,
      presets: [
        {
          id: 'cv_activation',
          label: 'Activar CV + Extensión',
          subject: '{nombre}, sube tu CV en PDF y empieza a postular gratis',
          preheader: 'Empieza a postular en Computrabajo y Bumeran sin llenar formularios a mano.',
          headline: 'Completa tu perfil en 20 segundos',
          bodyText:
            'Hola {nombre},\n\nVimos que ya creaste tu cuenta en Submitt y tienes tu **plan gratuito** listo para usar.\n\nPara empezar:\n- Sube tu CV en PDF en **Mi Cuenta → Perfil y CV**.\n- Fija tu pretensión salarial mínima en soles.\n- Abre una vacante en Computrabajo o Bumeran y lanza la extensión.',
          highlightBox: 'Submitt nunca inventa datos: responde solo con lo que figura en tu CV real.',
          ctaLabel: 'Subir mi CV ahora',
          ctaPathOrUrl: '/cuenta?tab=profile',
          psNote: '¿Dudas? Responde este correo y te ayudamos.'
        },
        {
          id: 'salary_tips',
          label: 'Tutorial Filtro + Piloto',
          subject: '{nombre}, truco para no postular a avisos con sueldo bajo',
          preheader: 'Configura tu mínimo salarial y palabras excluidas en 1 minuto.',
          headline: 'Postula solo a vacantes que valen la pena',
          bodyText:
            'Hola {nombre},\n\n¿Sabías que puedes decirle a Submitt que omita automáticamente avisos que paguen menos de tu mínimo o incluyan palabras como prácticas o trainee?\n\nSolo configura tu **Pretensión salarial (S/)** y **Palabras a excluir** una vez en tu perfil y déjalo correr en modo por lote o piloto automático.',
          highlightBox: 'Tip: activa "Omitir avisos sin salario publicado" para filtrar aún más rápido.',
          ctaLabel: 'Ajustar mis filtros',
          ctaPathOrUrl: '/cuenta?tab=profile',
          psNote: 'Tus postulaciones quedan guardadas en Mi Cuenta con sus respuestas exactas.'
        },
        {
          id: 'promo_upgrade',
          label: 'Promoción Planes',
          subject: '{nombre}, acelera tu búsqueda con 60 a 180 postulaciones al mes',
          preheader: 'Activa Starter (S/ 15), Plus (S/ 25) o Pro (S/ 35) al instante con Yape o tarjeta.',
          headline: 'Más entrevistas sin perder horas en formularios',
          bodyText:
            'Hola {nombre},\n\nSi estás en búsqueda activa esta semana, puedes pasar a un plan mensual con activación inmediata por Yape o tarjeta:\n- **Starter (S/ 15):** 60 envíos · máx. 15/día.\n- **Plus Recomendado (S/ 25):** 120 envíos · máx. 20/día.\n- **Pro (S/ 35):** 180 envíos · máx. 30/día.',
          highlightBox: 'Sin contratos largos ni cargos sorpresa: eliges el mes que necesitas.',
          ctaLabel: 'Ver planes en Mi Cuenta',
          ctaPathOrUrl: '/cuenta?tab=billing',
          psNote: 'Acreditación automática apenas confirmas el pago.'
        },
        {
          id: 'product_news',
          label: 'Novedad Submitt',
          subject: 'Novedades en Submitt: mayor precisión en Computrabajo y Bumeran',
          preheader: 'Mejoras en memoria de respuestas y soporte para preguntas filtro.',
          headline: 'Novedades para postular aún más rápido',
          bodyText:
            'Hola {nombre},\n\nSeguimos afinando Submitt para que consigas más entrevistas con menos esfuerzo:\n- Mejor lectura de preguntas de experiencia acumulada.\n- Memoria automática de tus respuestas nuevas (licencia, disponibilidad, distrito).\n- Estabilidad mejorada en listas dinámicas de Computrabajo y Bumeran.',
          highlightBox: 'Tu plan actual: {plan} · Saldo disponible: {creditos} envíos.',
          ctaLabel: 'Ir a Mi Cuenta',
          ctaPathOrUrl: '/cuenta',
          psNote: 'Cuéntanos qué otro portal te gustaría que integremos respondiendo este correo.'
        },
        {
          id: 'blank',
          label: 'En blanco',
          subject: '',
          preheader: '',
          headline: '',
          bodyText: 'Hola {nombre},\n\nEscribe aquí tu mensaje...',
          highlightBox: '',
          ctaLabel: 'Ir a Submitt',
          ctaPathOrUrl: '/cuenta',
          psNote: ''
        }
      ],
      quickRoutes: [
        { label: 'Mi Cuenta', value: '/cuenta' },
        { label: 'Perfil y CV', value: '/cuenta?tab=profile' },
        { label: 'Créditos y Planes', value: '/cuenta?tab=billing' },
        { label: 'Inicio', value: '/' },
        { label: 'Precios', value: '/#precios' },
        { label: 'Contacto', value: '/contacto' }
      ]
    }
  },
  account: {
    marketingSaved: 'Preferencia de correos actualizada.'
  },
  unsubscribe: {
    loading: 'Verificando enlace...',
    invalidToken: 'Este enlace de suscripción no es válido o ya expiró.',
    subscribedTitle: 'Tu suscripción está activa',
    subscribedDesc: (email) => `El correo ${email} actualmente recibe consejos, avisos de ciclo y novedades de Submitt.`,
    unsubscribedTitle: 'Te diste de baja correctamente',
    unsubscribedDesc: (email) => `El correo ${email} no volverá a recibir correos promocionales ni de ciclo de vida de Submitt.`,
    unsubBtn: 'Dejar de recibir correos de marketing',
    resubBtn: 'Volver a suscribirme',
    confirmDone: 'Preferencia actualizada correctamente.'
  },
  landing: {
    navAccount: 'Mi cuenta',
    ctaAccount: 'Mi cuenta',
    previewModes: {
      single: {
        heading: 'Frena si falta algún dato',
        summary: 'Abre una vacante y lanza el panel lateral. Completa los campos con tu CV y se detiene a preguntarte si aparece un requisito nuevo.',
        browserUrl: 'bumeran.com.pe/empleos/analista-operaciones.html',
        portalTag: 'Bumeran',
        portalTitle: 'Analista de Operaciones',
        portalMeta: 'Lince · Presencial',
        matchBadge: '88% afinidad',
        stepState: 'Listo para revisar',
        row1Label: 'Conocimiento en SAP',
        row1Value: 'Nivel intermedio (extraído del CV)',
        row2Label: 'Disponibilidad',
        row2Value: 'Inmediata',
        footerNote: 'Puedes editar cualquier campo en la pestaña antes de enviar.',
        ctaLabel: 'Postular'
      },
      batch: {
        heading: 'Recorre una página de resultados',
        summary: 'Desde cualquier búsqueda en el portal, evalúa las ofertas visibles, salta las que pagan menos o tienen términos excluidos y postula en orden.',
        browserUrl: 'bumeran.com/empleos-administracion.html',
        portalTag: 'Bumeran · Resultados',
        portalTitle: '14 ofertas en esta página',
        portalMeta: '9 aptas · 5 omitidas por filtros',
        matchBadge: '3 de 9',
        stepState: 'Lote en curso',
        row1Label: 'Siguiente oferta',
        row1Value: 'Coordinador Administrativo · 91%',
        row2Label: 'Omitidas automáticamente',
        row2Value: '5 por salario menor o palabra excluida',
        footerNote: 'Solo descuenta crédito cuando confirma el envío.',
        ctaLabel: 'Detener'
      },
      autopilot: {
        heading: 'Programa rondas automáticas en Chrome',
        summary: 'Guarda hasta 10 búsquedas ya filtradas y define cada cuántas horas correr dentro de tu tope diario.',
        browserUrl: 'submitt · piloto programado',
        portalTag: 'Piloto · Cada 6 h',
        portalTitle: '2 búsquedas activas',
        portalMeta: 'Tope diario: 10 postulaciones',
        matchBadge: 'Activo',
        stepState: 'Última ronda: 7 enviadas',
        row1Label: 'Computrabajo · Ventas',
        row1Value: '4 enviadas hoy',
        row2Label: 'Bumeran · Operaciones',
        row2Value: '3 enviadas hoy',
        footerNote: 'Si sale un CAPTCHA, pausa la ronda.',
        ctaLabel: 'Ejecutar ahora'
      },
      account: {
        heading: 'Todo lo enviado queda en Mi Cuenta',
        summary: 'Consulta puesto, portal, fecha y tus respuestas exactas para tenerlas a mano cuando te llamen a entrevista.',
        browserUrl: 'submittcv.com/cuenta',
        portalTag: 'Mi Cuenta',
        portalTitle: 'Historial de postulaciones',
        portalMeta: 'Sincronizado al instante',
        matchBadge: 'Al día',
        stepState: 'Últimos envíos',
        row1Label: 'Analista Comercial · Computrabajo',
        row1Value: 'Entrevista · Pretensión: S/ 3,500',
        row2Label: 'Coordinador de Operaciones · Bumeran',
        row2Value: 'Enviada · Pretensión: S/ 4,200',
        footerNote: 'También puedes subir o actualizar tu CV aquí.',
        ctaLabel: 'Mi cuenta'
      }
    },
    pricing: {
      recommendedTag: 'Recomendado',
      creditsLabel: (n) => `${n} postulaciones al mes`,
      creditsOnceLabel: (n) => `${n} postulaciones gratis`,
      dailyLimitLabel: (n) => `Hasta ${n} por día`,
      planFeatures: {
        free: ['Lectura de CV y preguntas', 'Computrabajo y Bumeran', 'Revisión antes de enviar'],
        pack_30: ['Todo lo del plan Free', 'Postulación por lote', 'Filtros de salario y palabras'],
        plus_90: ['Todo lo del plan Starter', 'Piloto automático por horario', 'Memoria de respuestas nuevas'],
        pro_150: ['Todo lo del plan Plus', 'Oleadas seguras de envío diario', 'Seguimiento e historial web']
      },
      freeCta: 'Empezar',
      paidCta: 'Comprar',
      accountFreeCta: 'Ir al panel',
      accountCta: 'Comprar',
      priceFree: 'S/ 0',
      pricePen: (n) => `S/ ${n}`,
      billingMonthlyCycle: '/ mes',
      billingOnceCycle: '/ única vez',
      accountPlanPrice: (pricePen) => `S/ ${pricePen} / mes`,
      accountPlanMeta: (credits, dailyLimit) =>
        `${credits} postulaciones · máx. ${dailyLimit}/día · 30 días (no acumulables)`,
      creditsExpiresOn: (dateStr) => `Vence el ${dateStr} · No acumulables`
    },
    contact: {
      missingFields: 'Completa tu correo, asunto y mensaje antes de enviar.',
      mailSubject: (subject) => `[Submitt] ${subject}`,
      mailBody: (email, body) => `De: ${email}\n\n${body}`,
      sentFallback: (mailHref) => `Se abrirá tu correo para enviar el mensaje, o escríbenos directo a ${mailHref}.`
    }
  }
};
