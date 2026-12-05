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
    portalUpdated: (portal) => `${portal} actualizado.`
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
