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
        matchBadge: '88%',
        stepState: 'Preguntas listas',
        q1Label: 'Pretensión salarial neta',
        q1Value: '4500',
        q2Label: 'Disponibilidad',
        q2Value: 'Inmediata',
        footerNote: 'Revisión previa o envío directo.',
        ctaLabel: 'Confirmar y enviar'
      },
      batch: {
        portalTitle: 'Búsqueda: HSE en Lima',
        portalMeta: '14 avisos en esta página',
        matchBadge: '9 aptos',
        stepState: '3 de 9 · En pausa entre avisos',
        q1Label: 'Filtro de sueldo',
        q1Value: '3 descartados por pagar menos de S/ 3,500',
        q2Label: 'Palabras excluidas',
        q2Value: '2 puestos de practicante omitidos',
        footerNote: 'Abre solo los avisos que cumplen tus filtros.',
        ctaLabel: 'Detener lote'
      },
      autopilot: {
        portalTitle: 'Piloto automático',
        portalMeta: '2 búsquedas guardadas',
        matchBadge: 'Cada 6 h',
        stepState: 'Meta: 10 al día',
        q1Label: 'Computrabajo · HSE Lima',
        q1Value: 'URL filtrada',
        q2Label: 'Última ronda',
        q2Value: '7 enviadas · 2 omitidas',
        footerNote: 'Pausa si pide CAPTCHA.',
        ctaLabel: 'Ejecutar ahora'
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
