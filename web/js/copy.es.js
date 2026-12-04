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
    extConnectedNotice: 'Sesión iniciada. Ya puedes volver al panel lateral de Submitt.'
  },
  cv: {
    viewPdf: 'Ver CV',
    viewCv: 'Ver CV',
    loadedTitle: 'CV cargado',
    skillsCount: (count) => `${count} habilidades extraídas`,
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
  billing: {
    payButton: 'Pagar con Mercado Pago'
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
    previewModes: {
      single: {
        portalTitle: 'Supervisor(a) SSOMA · San Isidro',
        portalMeta: 'Computrabajo · Planilla S/ 4,500',
        matchBadge: '88% match',
        stepState: 'Preguntas filtro completadas',
        q1Label: '¿Cuál es tu pretensión salarial neta?',
        q1Value: '4500',
        q2Label: '¿Disponibilidad para iniciar?',
        q2Value: 'Inmediata',
        footerNote: '2 respuestas guardadas · Listo para confirmar envío',
        ctaLabel: 'Confirmar y enviar'
      },
      batch: {
        portalTitle: 'Búsqueda: "HSE" en Lima',
        portalMeta: '14 avisos visibles en esta página',
        matchBadge: '9 aptos',
        stepState: 'Evaluando 3 de 9 con pausa segura',
        q1Label: 'Filtro salarial aplicado',
        q1Value: 'Descartados 3 menores a S/ 3,500',
        q2Label: 'Palabras excluidas',
        q2Value: 'Omitidos 2 puestos de practicante',
        footerNote: 'Envía uno por uno solo los compatibles con tu CV',
        ctaLabel: 'Postulando en lote...'
      },
      autopilot: {
        portalTitle: 'Piloto automático en PC',
        portalMeta: '2 búsquedas filtradas activas',
        matchBadge: 'Cada 6 h',
        stepState: 'Meta diaria: 10 postulaciones',
        q1Label: 'Computrabajo · HSE Lima',
        q1Value: 'URL con filtros guardada',
        q2Label: 'Última ejecución programada',
        q2Value: '7 enviadas · 2 omitidas por filtro',
        footerNote: 'Se detiene y avisa al instante si aparece un CAPTCHA',
        ctaLabel: 'Ejecutar ahora'
      }
    },
    pricing: {
      recommendedTag: 'Más elegido',
      freeBadge: 'Para probar',
      creditsLabel: (n) => `${n} postulaciones`,
      dailyLimitLabel: (n) => `Hasta ${n} envíos al día`,
      freeCta: 'Empezar gratis',
      paidCta: 'Elegir plan',
      accountCta: 'Ir a mi cuenta',
      priceFree: 'S/ 0',
      pricePen: (n) => `S/ ${n}`,
      billingOnce: 'Pago único · No caducan',
      billingMonthly: 'Plan mensual'
    },
    contact: {
      missingFields: 'Completa tu correo, asunto y mensaje antes de enviar.',
      mailSubject: (subject) => `[Submitt] ${subject}`,
      mailBody: (email, body) => `De: ${email}\n\n${body}`,
      sentFallback: (mailHref) => `Tu cliente de correo se abrirá para enviar tu consulta, o escríbenos directo a ${mailHref}.`
    }
  }
};
