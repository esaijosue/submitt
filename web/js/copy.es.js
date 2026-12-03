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
    viewPdf: 'Ver PDF',
    viewCv: 'Ver CV',
    loadedTitle: 'CV cargado',
    skillsCount: (count) => `${count} habilidades extraídas`,
    noExtractedText: 'Sin texto extraído.',
    uploadingBtn: 'Subiendo...',
    uploadBtn: 'Subir PDF',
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
  }
};
