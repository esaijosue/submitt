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
        browserUrl: 'computrabajo.com/ofertas/analista-comercial',
        portalTag: 'Computrabajo',
        portalTitle: 'Analista Comercial · Tiempo completo',
        portalMeta: 'Modalidad híbrida · Salario publicado en aviso',
        matchBadge: '88%',
        stepState: 'Formulario completado',
        q1Label: 'Pretensión salarial',
        q1Value: 'Según tu mínimo configurado',
        q2Label: 'Disponibilidad',
        q2Value: 'Inmediata',
        footerNote: 'Revisa los campos en la pestaña o envía directo.',
        ctaLabel: 'Postular a este aviso'
      },
      batch: {
        browserUrl: 'bumeran.com.pe/empleos-administracion.html',
        portalTag: 'Bumeran · Página de resultados',
        portalTitle: '14 ofertas encontradas en la lista',
        portalMeta: '5 omitidas por sueldo o palabras excluidas · 9 aptas',
        matchBadge: '3 / 9',
        stepState: 'Postulando en lote',
        q1Label: 'Oferta actual',
        q1Value: 'Coordinador Administrativo · 91%',
        q2Label: 'Omitidas sin gastar créditos',
        q2Value: '5 avisos debajo de tu mínimo',
        footerNote: 'Avanza una por una respetando pausas entre envíos.',
        ctaLabel: 'Detener lote'
      },
      autopilot: {
        browserUrl: 'submitt · piloto programado',
        portalTag: 'Piloto en Chrome',
        portalTitle: '2 búsquedas guardadas',
        portalMeta: 'Horario configurado cada 6 h · Tope 10 envíos/día',
        matchBadge: 'Activo',
        stepState: 'Última ronda: 7 enviadas',
        q1Label: 'Computrabajo · Búsqueda guardada',
        q1Value: '4 postulaciones hoy',
        q2Label: 'Bumeran · Búsqueda guardada',
        q2Value: '3 postulaciones hoy',
        footerNote: 'Se detiene si aparece un CAPTCHA para que lo resuelvas.',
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
