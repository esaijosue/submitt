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
    extConnectedNotice: 'Sesión iniciada. Ya puedes volver al panel lateral de Submitt.',
    googleNotConfigured: 'Falta configurar GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el servidor.',
    googleFailed: 'No se pudo completar el acceso con Google.',
    googleSuspended: 'Cuenta suspendida.'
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
    payButton: 'Elegir plan',
    selectedButton: 'Seleccionado',
    payCardLabel: (amount) => `Pagar S/ ${amount} con tarjeta`,
    payYapeLabel: (amount) => `Pagar S/ ${amount} con Yape`,
    yapeInvalidPhone: 'Ingresa un número de celular Yape de 9 dígitos.',
    yapeInvalidOtp: 'Ingresa el código de aprobación de 6 dígitos generado en tu app Yape.',
    yapeInvalidDni: 'Si ingresas DNI, debe tener 8 dígitos.',
    yapeTokenError: 'No se pudo validar tu código de Yape. Genera uno nuevo en tu app e intenta otra vez.',
    cardTokenError: 'Verifica los datos de tu tarjeta e intenta nuevamente.',
    sdkLoadError: 'No se pudo cargar el procesador de pagos. Recarga la página e intenta de nuevo.',
    processingPayment: 'Procesando pago...',
    planSummary: (name, amount) => `${name} · S/ ${amount}`,
    paymentApproved: '¡Pago aprobado! Tus créditos ya se acreditaron en tu cuenta.',
    paymentPending: 'Pago en validación. Tus créditos aparecerán apenas Mercado Pago confirme.'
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
    portalUpdated: (portal) => `${portal} actualizado.`
  },
  landing: {
    navAccount: 'Mi Cuenta',
    ctaAccount: 'Ir a Mi Cuenta',
    previewModes: {
      single: {
        heading: 'Revisa cada pregunta antes de enviar',
        summary: 'Abre una vacante en Computrabajo o Bumeran. Submitt lee la página, completa los campos con tu CV en PDF y se detiene si necesita confirmar algún requisito.',
        browserUrl: 'computrabajo.com/ofertas/analista-comercial',
        portalTag: 'Computrabajo · Oferta abierta',
        portalTitle: 'Analista Comercial',
        portalMeta: 'Modalidad híbrida · Jornada completa',
        matchBadge: '88% afinidad',
        stepState: 'Preguntas listas para revisar',
        row1Label: 'Pretensión salarial',
        row1Value: 'Calculada con tu mínimo',
        row2Label: 'Disponibilidad e idiomas',
        row2Value: 'Extraído de tu PDF',
        footerNote: 'Puedes editar cualquier campo en la pestaña antes del envío.',
        ctaLabel: 'Postular a este aviso'
      },
      batch: {
        heading: 'Recorre toda la página de resultados',
        summary: 'Desde cualquier búsqueda filtrada en el portal, Submitt evalúa las ofertas visibles, salta las que pagan menos o incluyen términos excluidos y postula en orden.',
        browserUrl: 'bumeran.com/empleos-administracion.html',
        portalTag: 'Bumeran · Lista de resultados',
        portalTitle: '14 ofertas detectadas en esta página',
        portalMeta: '9 cumplen tus filtros · 5 omitidas sin abrir pestaña',
        matchBadge: '3 de 9',
        stepState: 'Lote en curso con pausa',
        row1Label: 'Siguiente en cola',
        row1Value: 'Coordinador Administrativo · 91%',
        row2Label: 'Descartadas automáticamente',
        row2Value: '5 debajo del salario mínimo o excluidas',
        footerNote: 'Solo usa créditos en las vacantes que realmente te interesan.',
        ctaLabel: 'Detener lote'
      },
      autopilot: {
        heading: 'Programa rondas automáticas en tu Chrome',
        summary: 'Guarda hasta 10 enlaces de búsqueda ya filtrados y elige cada cuántas horas correr. La extensión respeta tu tope diario usando tu navegador abierto.',
        browserUrl: 'submitt · piloto programado',
        portalTag: 'Piloto en Chrome · Cada 6 h',
        portalTitle: '2 búsquedas guardadas activas',
        portalMeta: 'Tope diario configurado: 10 postulaciones',
        matchBadge: 'Activo',
        stepState: 'Ronda anterior: 7 enviadas',
        row1Label: 'Búsqueda 1 · Computrabajo',
        row1Value: '4 postulaciones completadas hoy',
        row2Label: 'Búsqueda 2 · Bumeran',
        row2Value: '3 postulaciones completadas hoy',
        footerNote: 'Si el portal muestra un CAPTCHA, pausa y te avisa.',
        ctaLabel: 'Ejecutar ahora'
      },
      account: {
        heading: 'Todo lo que enviaste queda en Mi Cuenta',
        summary: 'Cuando te llamen para entrevista no tienes que adivinar qué salario pusiste. Consulta puesto, portal, fecha y tus respuestas exactas desde cualquier dispositivo.',
        browserUrl: 'submittcv.com/cuenta',
        portalTag: 'Mi Cuenta · Historial',
        portalTitle: 'Registro de postulaciones',
        portalMeta: 'Actualizado en tiempo real al confirmar cada envío',
        matchBadge: 'Sincronizado',
        stepState: 'Últimos envíos registrados',
        row1Label: 'Analista Comercial · Computrabajo',
        row1Value: 'Estado: Entrevista · Respuestas guardadas',
        row2Label: 'Coordinador de Operaciones · Bumeran',
        row2Value: 'Estado: Enviada · Crédito devuelto si cerró',
        footerNote: 'También puedes subir o previsualizar tu CV en PDF aquí.',
        ctaLabel: 'Abrir Mi Cuenta'
      }
    },
    pricing: {
      recommendedTag: 'Recomendado',
      creditsLabel: (n) => `${n} postulaciones`,
      dailyLimitLabel: (n) => `Hasta ${n} al día`,
      freeCta: 'Empezar gratis',
      paidCta: 'Elegir plan',
      accountCta: 'Ir a mi cuenta',
      priceFree: 'S/ 0',
      pricePenWithUsd: (pen, usd) => (usd ? `S/ ${pen} (~USD ${usd})` : `S/ ${pen}`),
      pricePen: (n) => `S/ ${n}`,
      billingOnce: 'Pago único',
      billingMonthly: 'Mensual'
    },
    contact: {
      missingFields: 'Completa tu correo, asunto y mensaje antes de enviar.',
      mailSubject: (subject) => `[Submitt] ${subject}`,
      mailBody: (email, body) => `De: ${email}\n\n${body}`,
      sentFallback: (mailHref) => `Se abrirá tu correo para enviar el mensaje, o escríbenos directo a ${mailHref}.`
    }
  }
};
