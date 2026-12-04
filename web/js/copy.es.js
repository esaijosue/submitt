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
        browserUrl: 'computrabajo.com/ofertas/analista-comercial-hibrido',
        portalTag: 'Computrabajo · Híbrido',
        portalTitle: 'Analista Comercial',
        portalMeta: 'Tiempo completo · Modalidad híbrida · Salario publicado',
        matchBadge: '88% match',
        stepState: '3 preguntas completadas con tu CV',
        q1Label: 'Pretensión salarial',
        q1Value: 'Según tu mínimo configurado',
        q1Source: 'Tu filtro',
        q2Label: 'Disponibilidad e incorporación',
        q2Value: 'Inmediata',
        q2Source: 'Tu perfil',
        q3Label: 'Experiencia en el área',
        q3Value: '3 años comprobados',
        q3Source: 'Desde tu PDF',
        footerNote: 'Revisa cada respuesta en el aviso o confirma directo desde Chrome.',
        ctaLabel: 'Confirmar y enviar'
      },
      batch: {
        browserUrl: 'computrabajo.com/empleos?q=administracion-o-ventas',
        portalTag: 'Búsqueda en página · 14 avisos',
        portalTitle: 'Tu búsqueda activa en el portal',
        portalMeta: 'Filtrado automático antes de abrir cada oferta',
        matchBadge: '9 aptos',
        stepState: 'Avanzando 3 de 9 · Pausa entre avisos',
        q1Label: 'Filtro de salario mínimo',
        q1Value: '3 omitidos por pagar menos',
        q1Source: 'Ahorra créditos',
        q2Label: 'Palabras excluidas (prácticas, trainee)',
        q2Value: '2 descartados al instante',
        q2Source: 'Sin abrir pestaña',
        q3Label: 'Siguiente en cola',
        q3Value: 'Coordinador Administrativo · 91%',
        q3Source: 'Listo para llenar',
        footerNote: 'Solo gasta crédito en las vacantes que cumplen tus filtros.',
        ctaLabel: 'Detener lote'
      },
      autopilot: {
        browserUrl: 'submitt · piloto programado en tu Chrome',
        portalTag: 'Piloto automático · Cada 6 h',
        portalTitle: '2 búsquedas guardadas',
        portalMeta: 'Computrabajo y Bumeran · Cualquier país o rubro',
        matchBadge: '7 / 10 hoy',
        stepState: 'Próxima ronda en 4 h 15 min',
        q1Label: 'Ronda anterior (09:00)',
        q1Value: '7 enviadas · 2 omitidas',
        q1Source: 'Registro guardado',
        q2Label: 'Regla de seguridad',
        q2Value: 'Se pausa si aparece CAPTCHA',
        q2Source: 'Sin gasto falso',
        q3Label: 'Tope diario activo',
        q3Value: 'Máximo 10 envíos al día',
        q3Source: 'Editable',
        footerNote: 'Corre en tu navegador mientras sigues usando la computadora.',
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
