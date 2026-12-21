export const WEB_COPY = {
  common: {
    httpError: (status) => `Error (${status})`,
    unexpectedError: 'Ocurrió un error inesperado.',
    saved: 'Guardado.',
    updated: 'Actualizado.',
    loading: 'Cargando...',
    emptyValue: '-',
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
    registerDailyLimit: 'Alcanzaste el límite de cuentas gratuitas desde esta red hoy.',
    forgotSentNotice: 'Si tu correo está registrado, recibirás un enlace para restablecer tu contraseña.',
    passwordMismatch: 'Las contraseñas no coinciden.',
    resetSuccessNotice: 'Contraseña actualizada. Ya puedes iniciar sesión con tu nueva clave.',
    verifySuccessNotice: 'Correo verificado. Tus 10 créditos gratis ya están activos.',
    verifyLoginSuccessNotice: 'Correo verificado. Inicia sesión para usar tus 10 créditos gratis.',
    verifyResentNotice: 'Te reenviamos el correo de verificación. Revisa tu bandeja de entrada o spam.',
    sessionExpiredNotice: 'Tu sesión anterior expiró. Inicia sesión nuevamente para continuar.',
    sessionExpiredAction: 'Ir a iniciar sesión'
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
    uploadedNotice: (fileName) => `✓ Listo, ${fileName} cargado.`,
    loadPdfError: 'No se pudo cargar la vista previa del PDF.',
    atsDownloadBtn: 'Descargar CV ATS (PDF)',
    atsLockedBtn: 'Generar CV ATS (Pack S/ 79)',
    atsDownloading: 'Generando PDF ATS...',
    atsDownloadOk: 'CV en formato ATS descargado.',
    atsDownloadError: 'No se pudo generar tu CV formato ATS.',
    atsActiveBadge: 'Activo (Pack Acelerador)',
    atsLockedBadge: 'Disponible con Pack Acelerador (S/ 79)',
    filterGuideSalaryMissing: 'Configura tu pretensión salarial abajo (ej. 2800 o 4500 en números enteros sin "S/") para que el filtro automático no la rechace.',
    filterGuideSalaryOk: (val) => `Pretensión salarial numérica: ingresa "${val}" (solo dígitos). Evita poner "0" o "a tratar".`,
    filterGuideExpOk: (yrs) => `Experiencia acumulada declarada: ${yrs} años. Usa ese número entero en preguntas cerradas de antigüedad.`,
    filterGuideExpMissing: 'Completa tus años totales de experiencia arriba para responder filtros numéricos sin pausas.',
    filterGuideLoc: (dist, avail) => `Ubicación y disponibilidad verificadas: "${dist || 'Según ciudad del aviso'}" · ${avail || 'Inmediata'}.`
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
      revenue: 'Ingresos',
      evalLeadsTitle: 'Leads /evaluar-cv',
      usersTodayLabel: (n) => `${n} hoy`,
      usersWithCvLabel: (n) => `${n} con CV`,
      tokensTotalLabel: (n) => `${n} tokens`,
      pendingPaymentsLabel: (n) => `${n} pendientes`,
      evalLeadsLabel: 'Diagnósticos web',
      usdCostLabel: (usd) => `USD ${Number(usd || 0).toFixed(3)}`
    },
    dataLabels: {
      users: {
        user: 'Usuario',
        channelCv: 'Canal y CV',
        planBalance: 'Plan y saldo',
        status: 'Estado',
        actions: 'Acciones'
      },
      apps: {
        user: 'Usuario',
        offer: 'Oferta y portal',
        status: 'Estado',
        usage: 'Consumo y fecha',
        actions: 'Acciones'
      },
      leads: {
        lead: 'Contacto y diagnóstico',
        role: 'Puesto objetivo',
        score: 'Puntaje',
        date: 'Fecha',
        actions: 'Acciones'
      },
      modalApps: {
        offer: 'Oferta',
        portal: 'Portal',
        status: 'Estado',
        date: 'Fecha',
        actions: 'Acciones'
      },
      modalPays: {
        plan: 'Plan y monto',
        method: 'Método',
        status: 'Estado',
        date: 'Fecha',
        actions: 'Acciones'
      },
      growthAffiliates: {
        code: 'Código',
        creator: 'Creador',
        sales: 'Ventas',
        commission: 'Comisión total',
        unpaid: 'Por pagar',
        status: 'Estado',
        actions: 'Acciones'
      },
      growthBatches: {
        batch: 'Lote',
        org: 'Organización',
        plan: 'Plan',
        redeemed: 'Canjeados',
        actions: 'Acciones'
      },
      growthInquiries: {
        date: 'Fecha',
        type: 'Tipo',
        org: 'Organización',
        contact: 'Contacto',
        volume: 'Volumen',
        message: 'Mensaje'
      },
      mktEligible: {
        user: 'Usuario',
        state: 'Estado',
        step: 'Paso',
        plan: 'Plan / Saldo',
        reason: 'Motivo'
      },
      mktLogs: {
        email: 'Correo',
        state: 'Estado / Tipo',
        step: 'Paso',
        subject: 'Asunto',
        result: 'Resultado',
        engagement: 'Aperturas / Clics',
        date: 'Fecha'
      }
    },
    sources: {
      title: 'Canales de registro',
      allSources: 'Todos los canales',
      direct: 'Directo',
      google: 'Google',
      unknown: 'Sin origen'
    },
    refreshBtn: 'Actualizar',
    exportCsvBtn: 'Exportar CSV',
    csvHeaders: [
      'Correo',
      'Nombre',
      'Rol',
      'Estado',
      'Plan',
      'Creditos',
      'Limite diario',
      'Postulaciones',
      'CV',
      'Telefono',
      'Origen',
      'Ruta entrada',
      'Referrer',
      'Red',
      'Metodo registro',
      'Registro',
      'Ultima postulacion'
    ],
    csvFileName: (dateStr) => `submitt-usuarios-${dateStr}.csv`,
    csvExported: (count) => `CSV exportado con ${count} usuarios.`,
    noPayments: 'Sin pagos registrados.',
    noFilteredPayments: 'Ningún pago coincide con el filtro.',
    noAlerts: 'Sin alertas recientes de selectores.',
    approve: 'Aprobar',
    reject: 'Rechazar',
    deletePaymentBtn: 'Eliminar',
    deletePayConfirmTitle: 'Eliminar registro de pago',
    deletePayConfirmBody: (email, amount) =>
      `Se eliminará el registro de pago de ${email} (S/ ${amount}). Solo se pueden eliminar pagos no aprobados.`,
    deletePayConfirmBtn: 'Eliminar pago',
    paymentDeleted: 'Registro de pago eliminado.',
    paymentUpdated: (action) => (action === 'approve' ? 'Pago aprobado y plan activado.' : 'Pago actualizado.'),
    paymentFilters: [
      { id: 'pending', label: 'Pendientes' },
      { id: 'approved', label: 'Aprobados' },
      { id: 'rejected', label: 'Rechazados' },
      { id: 'all', label: 'Todos' }
    ],
    paymentStatusLabels: {
      pending: 'Pendiente',
      approved: 'Aprobado',
      rejected: 'Rechazado',
      refunded: 'Reembolsado'
    },
    portalUpdated: (portal) => `${portal} actualizado.`,
    settingsSaved: 'Configuración IA y tipo de cambio guardados.',
    alertsCleared: 'Alertas limpiadas.',
    alertDeleted: 'Alerta eliminada.',
    clearAlertsConfirmTitle: 'Limpiar alertas de selectores',
    clearAlertsConfirmBody: 'Se eliminarán todas las alertas de selectores registradas en el sistema.',
    clearAlertsConfirmBtn: 'Limpiar todo',
    deleteAlertBtn: 'Quitar',
    noData: '-',
    openUrlLabel: 'Ver aviso',
    payMethodMeta: (p) => `${p.method || 'manual'}${p.referenceCode ? ` · Ref: ${p.referenceCode}` : ''}${p.affiliateCode ? ` · Afiliado: ${p.affiliateCode}` : ''}`,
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
      adminProtected: 'Admin',
      filters: [
        { id: 'all', label: 'Todos' },
        { id: 'today', label: 'Hoy' },
        { id: 'with_cv', label: 'Con CV' },
        { id: 'no_cv', label: 'Sin CV' },
        { id: 'paid', label: 'De pago' },
        { id: 'free', label: 'Free' },
        { id: 'suspended', label: 'Suspendidos' }
      ],
      googleBadge: 'Google',
      emailBadge: 'Correo',
      cvReady: 'CV listo',
      noCv: 'Sin CV',
      appsUnit: 'env.',
      dailyLimitLabel: (n) => `${n}/día`,
      sameNetworkHint: (n) => `${n} cuentas en red`,
      networkTag: (net, count) => (count > 1 ? `Red ${net} (${count})` : `Red ${net}`),
      planSummary: (name, credits, limit) => `${name} · ${credits} cr. (${limit}/día)`,
      statusLabels: {
        active: 'Activo',
        suspended: 'Suspendido'
      },
      quickDeltas: [
        { delta: 10, label: '+10' },
        { delta: 30, label: '+30' },
        { delta: -5, label: '-5' }
      ],
      manageBtn: 'Gestionar',
      suspendBtn: 'Suspender',
      activateBtn: 'Activar',
      statusUpdated: (email, status) =>
        status === 'suspended' ? `Cuenta de ${email} suspendida.` : `Cuenta de ${email} reactivada.`,
      creditsAdjusted: (email, delta) => `Saldo de ${email} ajustado (${delta >= 0 ? '+' : ''}${delta} cr.).`,
      detailTitle: (email) => `Ficha de ${email}`,
      detailLoading: 'Cargando detalle del usuario...',
      detailIdentityTitle: 'Identidad y acceso',
      detailAttributionTitle: 'Origen y red',
      detailCreditsTitle: 'Créditos y plan',
      detailProfileTitle: 'Perfil y CV',
      detailAppsTitle: (n) => `Postulaciones recientes (${n})`,
      detailPaymentsTitle: (n) => `Historial de pagos (${n})`,
      noProfileText: 'El usuario aún no ha subido un CV.',
      noUserApps: 'Sin postulaciones registradas.',
      noUserPayments: 'Sin pagos registrados.',
      roleLabel: 'Rol',
      registeredLabel: 'Registro',
      authMethodLabel: 'Acceso',
      sourceLabel: 'Fuente',
      landingLabel: 'Landing',
      referrerLabel: 'Referrer',
      networkLabel: 'Huella de red',
      cvFileLabel: 'Archivo CV',
      cvMethodLabel: 'Extracción',
      minSalaryLabel: 'Sueldo mín.',
      locationsLabel: 'Zonas',
      keywordsLabel: 'Puestos',
      phoneLabel: 'Teléfono',
      creditsDeltaLabel: 'Cantidad (+ o -)',
      creditsDeltaBtn: 'Aplicar saldo',
      creditsInvalidError: 'Ingresa un número entero distinto de 0.',
      statusConfirmSuspendTitle: 'Suspender cuenta',
      statusConfirmSuspendBody: (email) =>
        `${email} no podrá iniciar sesión ni usar la extensión hasta reactivarlo.`,
      statusConfirmActivateTitle: 'Reactivar cuenta',
      statusConfirmActivateBody: (email) =>
        `${email} podrá volver a iniciar sesión y usar sus créditos.`
    },
    activity: {
      appsCountLabel: (shown, total) => (shown === total ? `${total} envíos` : `${shown} de ${total}`),
      leadsCountLabel: (shown, total) => (shown === total ? `${total} leads` : `${shown} de ${total}`),
      appsEmpty: 'No hay postulaciones registradas que coincidan.',
      leadsEmpty: 'No hay diagnósticos de /evaluar-cv registrados.',
      deleteBtn: 'Eliminar',
      deleteAppConfirmTitle: 'Eliminar postulación',
      deleteAppConfirmBody: (title, email) => `Se eliminará la postulación "${title}" de ${email}.`,
      deleteAppConfirmBtn: 'Eliminar postulación',
      appDeleted: 'Postulación eliminada.',
      deleteLeadConfirmTitle: 'Eliminar lead de /evaluar-cv',
      deleteLeadConfirmBody: (email) => `Se eliminará el diagnóstico guardado de ${email || 'este visitante'}.`,
      deleteLeadConfirmBtn: 'Eliminar lead',
      leadDeleted: 'Lead eliminado.',
      scoreLabel: (n) => `${n}/100`,
      tokensShort: (i, o) => `${i} in / ${o} out`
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
          highlightBox: 'Responde solo con los datos de tu CV y pide confirmación si falta algún requisito.',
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
    benchScenarios: {
      cv_fill: {
        portalLabel: 'Bumeran · Aviso abierto',
        jobTitle: 'Analista Comercial / Ventas B2B',
        jobMeta: 'Lima · Presencial · S/ 3,200',
        fields: [
          { label: '¿Años de experiencia en ventas o atención?', value: '3 años en ventas B2B y CRM', state: 'ok', tag: 'Del CV' },
          { label: 'Distrito o ciudad de residencia', value: 'Lima', state: 'ok', tag: 'Del CV' },
          { label: 'Pretensión salarial mensual', value: '3200', state: 'ok', tag: 'Tu mínimo' }
        ],
        panelBadge: '10 créd.',
        matchText: '88%',
        matchTone: 'ok',
        panelState: 'Listo para enviar',
        panelNote: 'Revisa tus respuestas en la pestaña antes del clic final.',
        actionLabel: 'Postular a este aviso',
        actionTone: 'primary',
        interactivePrompt: null
      },
      salary_skip: {
        portalLabel: 'Computrabajo · Resultados',
        jobTitle: 'Asistente Administrativo',
        jobMeta: 'Lima · Presencial · S/ 1,350',
        fields: [
          { label: 'Sueldo publicado', value: 'S/ 1,350 / mes', state: 'warn', tag: 'Debajo de S/ 2,500' },
          { label: 'Acción', value: 'Omitido antes de abrir el aviso', state: 'ok', tag: '0 créd.' }
        ],
        panelBadge: '10 créd.',
        matchText: 'Omitido',
        matchTone: 'warn',
        panelState: 'Sueldo por debajo de tu mínimo',
        panelNote: 'Descartado sin consumir créditos.',
        actionLabel: 'Pasar al siguiente aviso',
        actionTone: 'secondary',
        interactivePrompt: null
      },
      missing_pause: {
        portalLabel: 'Bumeran · Preguntas filtro',
        jobTitle: 'Ejecutivo de Cuentas / Atención',
        jobMeta: 'Lima · Híbrido · S/ 2,800',
        fields: [
          { label: 'Manejo de Excel y facturación', value: 'Excel intermedio y facturación', state: 'ok', tag: 'Del CV' },
          { label: '¿Cuentas con disponibilidad inmediata?', value: 'No figura en tu perfil', state: 'warn', tag: 'Consulta' }
        ],
        resolvedValue: 'Sí, disponibilidad inmediata',
        resolvedTag: 'Guardado',
        panelBadge: '10 créd.',
        matchText: 'En pausa',
        matchTone: 'warn',
        resolvedMatchText: '91%',
        panelState: 'Falta confirmar 1 dato',
        resolvedPanelState: 'Listo para enviar',
        panelNote: 'Confirma una vez y se guarda para los siguientes avisos.',
        resolvedPanelNote: 'Respuesta aplicada en el formulario y guardada en tu cuenta.',
        actionLabel: 'Simular: Sí, esta semana',
        resolvedActionLabel: 'Postular a este aviso',
        actionTone: 'primary'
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
      billingOnceCycle: '',
      accountPlanPrice: (pricePen, billingType = 'monthly') =>
        billingType === 'once' ? `S/ ${pricePen} · pago único` : `S/ ${pricePen} / mes`,
      accountPlanMeta: (credits, dailyLimit, _billingType = 'monthly', durationDays = 30) =>
        `${credits} postulaciones · máx. ${dailyLimit}/día · ${durationDays} días`,
      creditsExpiresOn: (dateStr) => `Vence el ${dateStr}`
    },
    growth: {
      affiliateBonusHint: (code, partnerName, bonusCredits) =>
        `Código ${code} aplicado (${partnerName}): +${bonusCredits} postulaciones extra al aprobarse tu compra.`,
      affiliateInvalid: 'Código no válido o inactivo.',
      affiliateChecking: 'Verificando código...',
      referralTitle: 'Invita y suma postulaciones',
      referralDesc:
        'Comparte tu enlace. Cuando un amigo se registre y envíe su primera postulación, recibes +15 envíos válidos por 30 días (máximo 3 amigos al mes).',
      referralStats: (invited, rewarded, earned) =>
        `Invitados: ${invited} · Premiados: ${rewarded} · Créditos ganados: +${earned}`,
      referralCopied: 'Enlace de referido copiado.',
      referralCopyFallback: 'Copia tu enlace directamente desde la casilla.',
      voucherTitle: '¿Tienes código de universidad o empresa?',
      voucherDesc: 'Ingresa el código entregado por tu centro de empleabilidad o convenio.',
      voucherMissing: 'Escribe un código válido para canjear.',
      voucherRedeemed: (credits, org) =>
        `Código canjeado (${org}). Se activaron ${credits} postulaciones en tu cuenta.`,
      alliances: {
        missingFields: 'Completa tu nombre, correo, organización y tipo de alianza.',
        sentOk: 'Solicitud registrada. Te responderemos al correo indicado en menos de 24 horas.',
        creatorMetricMonthly: (amount) => `S/ ${amount.toLocaleString('es-PE')}`,
        creatorBreakdown: (sales, bonusCredits) =>
          `${sales} compras atribuidas al 30% · tus seguidores suman +${bonusCredits} postulaciones extra`,
        creatorSampleLink: (sales) =>
          `Ejemplo: submittcv.com/?ref=TUCODIGO (${sales} ventas/mes)`,
        b2bPackDetails: {
          25: {
            total: 'S/ 375',
            unit: 'S/ 15',
            savings: 'Ahorras 40% vs S/ 25 por alumno',
            creditsTotal: '3,000 postulaciones distribuidas',
            presetVal: '25 códigos Plus (S/ 375)'
          },
          50: {
            total: 'S/ 650',
            unit: 'S/ 13',
            savings: 'Ahorras 48% vs S/ 25 por alumno',
            creditsTotal: '6,000 postulaciones distribuidas',
            presetVal: '50 códigos Plus (S/ 650)'
          },
          100: {
            total: 'S/ 1,400',
            unit: 'S/ 14',
            savings: 'Ahorras 44% para instituciones y bootcamps',
            creditsTotal: '12,000 postulaciones distribuidas',
            presetVal: '100 códigos Plus (S/ 1,400)'
          }
        }
      },
      admin: {
        loadError: 'No se pudo cargar Alianzas y Códigos.',
        affiliateSaved: (code) => `Afiliado ${code} guardado.`,
        affiliatePaid: (code, count) => `Comisiones pagadas marcadas para ${code} (${count} órdenes).`,
        affiliateMissing: 'Ingresa un código y nombre de creador.',
        voucherCreated: (batch, count) => `Lote ${batch} generado con ${count} códigos.`,
        voucherMissing: 'Completa el nombre del lote, organización y cantidad.',
        codesCopied: (count) => `${count} códigos copiados al portapapeles.`,
        batchLoaded: (batch, count) => `Lote ${batch} abierto (${count} códigos).`,
        noAffiliates: 'Aún no hay creadores registrados.',
        noBatches: 'Aún no hay lotes B2B generados.',
        noInquiries: 'No hay solicitudes recibidas todavía.',
        statusActive: 'Activo',
        statusInactive: 'Inactivo',
        statusUsed: 'Usado',
        statusAvailable: 'Disponible'
      }
    },
    contact: {
      missingFields: 'Completa tu correo, asunto y mensaje antes de enviar.',
      mailSubject: (subject) => `[Submitt] ${subject}`,
      mailBody: (email, body) => `De: ${email}\n\n${body}`,
      sentFallback: (mailHref) => `Se abrirá tu correo para enviar el mensaje, o escríbenos directo a ${mailHref}.`
    },
    evaluateCv: {
      missingPdf: 'Selecciona o arrastra tu CV en PDF antes de analizar.',
      analyzing: 'Leyendo texto del PDF...',
      doneNotice: 'Diagnóstico listo abajo.',
      noFileSelected: 'Arrastra tu archivo PDF o haz clic para seleccionarlo (máx. 5 MB).',
      fileSelectedMeta: (name, kb) => `${name} · ${kb} KB`,
      wordsAndPages: (words, pages) => `${words} palabras · ${pages} ${pages === 1 ? 'página' : 'páginas'}`,
      emptyStrengths: 'Ajusta los puntos críticos de la izquierda para empezar a sumar puntos.',
      emptyIssues: 'No detectamos bloqueos estructurales graves en tu PDF.',
      emptyQuickWins: 'Tu base está limpia para postular.',
      emptyMissingKeywords: 'Indica arriba el puesto objetivo para comparar términos específicos.',
      rawScannedWarning:
        'El lector devolvió texto vacío. Este PDF parece escaneado o exportado como imagen: Computrabajo y Bumeran no indexan tu experiencia ni tus palabras clave.',
      rawColumnsWarning:
        'Atención: detectamos saltos de dos columnas. Fíjate abajo si fechas y habilidades aparecen mezcladas en la lectura del portal.',
      rawCleanOk: 'Lectura lineal extraída directo de tu PDF:',
      keywordFoundPrefix: 'Detectadas:',
      keywordMissingPrefix: 'Faltan:',
      jobMatchHeader: (pct, matchedCount, totalCount) =>
        `Coincidencia con el aviso pegado: ${pct}% (${matchedCount} de ${totalCount} requisitos)`,
      jobMatchFoundPrefix: 'Cubres:',
      jobMatchMissingPrefix: 'Te falta mencionar:',
      jobMatchAllCovered: 'Tu CV incluye los términos clave extraídos del aviso.',
      scoreLabels: {
        high: 'Competitivo',
        mid: 'Mejorable',
        low: 'Crítico'
      },
      pcLinkCopied: 'Enlace copiado. Ábrelo en Chrome desde tu computadora.',
      pcEmailSubject: 'Mi enlace para instalar Submitt en Chrome (PC)',
      pcEmailBody: (url, score, role) =>
        `Diagnóstico de CV en Submitt${role ? ` (${role})` : ''}: ${score}/100.\n\nAbre este enlace desde Chrome en tu computadora para postular en Computrabajo y Bumeran:\n${url}\n`,
      leadMissingEmail: 'Escribe un correo válido para enviarte tu resultado.',
      leadSavedOk: 'Enviado. Revisa tu bandeja.',
      leadSending: 'Guardando y enviando...'
    }
  }
};
