const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

export const LIFECYCLE_STATE_ORDER = [
  'FREE_EXHAUSTED',
  'PAID_EXPIRING_SOON',
  'CV_READY_INACTIVE',
  'REGISTERED_NO_CV',
  'FREE_EXPLORING',
  'CHURNED_EXPIRED',
  'PAID_ACTIVE'
];

/**
 * Clasifica de forma determinista el estado del ciclo de vida de un usuario en Submitt.
 * Garantiza exclusión mutua: cada usuario pertenece exactamente a un estado.
 */
export function classifyUserLifecycleState(user, now = new Date()) {
  const planId = String(user?.planId || 'free').toLowerCase();
  const credits = Number(user?.creditsBalance ?? 0);
  const hasCv = Boolean(user?.hasCv);
  const appsCount = Number(user?.applicationsCount ?? 0);
  const paidOrders = Number(user?.approvedPaymentsCount ?? 0);
  const nowMs = now instanceof Date ? now.getTime() : Number(now);

  if (planId !== 'free') {
    if (user?.creditsExpiresAt) {
      const endMs = Date.parse(user.creditsExpiresAt);
      if (Number.isFinite(endMs)) {
        if (endMs <= nowMs) {
          return 'CHURNED_EXPIRED';
        }
        if (endMs - nowMs <= FIVE_DAYS_MS) {
          return 'PAID_EXPIRING_SOON';
        }
      }
    }
    return 'PAID_ACTIVE';
  }

  if (paidOrders > 0) {
    return 'CHURNED_EXPIRED';
  }

  if (credits <= 0) {
    return 'FREE_EXHAUSTED';
  }

  if (appsCount > 0) {
    return 'FREE_EXPLORING';
  }

  if (hasCv) {
    return 'CV_READY_INACTIVE';
  }

  return 'REGISTERED_NO_CV';
}

export const LIFECYCLE_SEQUENCES = {
  REGISTERED_NO_CV: {
    state: 'REGISTERED_NO_CV',
    label: 'Sin CV cargado (0%)',
    description: 'Crearon su cuenta gratuita pero aún no suben su CV en PDF. Necesitan completar el primer paso en 20 segundos.',
    exitCondition: 'Sale automáticamente al subir su CV en PDF, postular o activar un plan.',
    tone: 'warn',
    steps: [
      {
        step: 1,
        delayDays: 1,
        templateKey: 'nocv_quick_upload',
        angle: 'Activación en 20 segundos',
        goal: 'Lograr que suba su CV en PDF en Mi Cuenta'
      },
      {
        step: 2,
        delayDays: 2,
        templateKey: 'nocv_install_extension',
        angle: 'Setup completo (CV + Chrome)',
        goal: 'Explicar el flujo CV en PDF + extensión Chrome en Computrabajo y Bumeran'
      },
      {
        step: 3,
        delayDays: 6,
        templateKey: 'nocv_truthful_answers',
        angle: 'Cero datos inventados',
        goal: 'Quitar miedo a preguntas filtro: Submitt responde solo con su CV real y pide confirmar si falta algo'
      },
      {
        step: 4,
        delayDays: 14,
        templateKey: 'nocv_human_checkin',
        angle: 'Check-in humano',
        goal: 'Preguntar si tuvo algún problema subiendo su PDF antes de pausar recordatorios'
      }
    ]
  },

  CV_READY_INACTIVE: {
    state: 'CV_READY_INACTIVE',
    label: 'CV listo, sin postular',
    description: 'Ya subieron su CV en PDF pero aún tienen intactos sus 3 envíos gratis (0 postulaciones).',
    exitCondition: 'Sale en cuanto registra su primera postulación o cambia de plan.',
    tone: 'accent',
    steps: [
      {
        step: 1,
        delayDays: 1,
        templateKey: 'cvready_first_apply',
        angle: 'Primer envío en 1 clic',
        goal: 'Invitar a abrir una oferta en Computrabajo o Bumeran y probar la extensión'
      },
      {
        step: 2,
        delayDays: 3,
        templateKey: 'cvready_salary_filter',
        angle: 'Filtro de salario mínimo',
        goal: 'Destacar que Submitt descarta automáticamente avisos con sueldo menor o prácticas'
      },
      {
        step: 3,
        delayDays: 7,
        templateKey: 'cvready_credits_waiting',
        angle: 'Recordatorio de saldo gratis',
        goal: 'Recordar que tiene envíos gratuitos listos antes de que venza el ciclo de 30 días'
      },
      {
        step: 4,
        delayDays: 15,
        templateKey: 'cvready_portal_help',
        angle: 'Soporte directo',
        goal: 'Ofrecer ayuda si tuvo trabas con algún portal o filtro'
      }
    ]
  },

  FREE_EXPLORING: {
    state: 'FREE_EXPLORING',
    label: 'Free explorando',
    description: 'Ya realizaron al menos 1 postulación y aún conservan envíos gratuitos disponibles.',
    exitCondition: 'Sale al agotar sus envíos gratis o activar un plan pago.',
    tone: 'ok',
    steps: [
      {
        step: 1,
        delayDays: 2,
        templateKey: 'exploring_batch_tips',
        angle: 'Trucos para ahorrar tiempo',
        goal: 'Mostrar cómo revisar respuestas aprendidas y afinar palabras clave'
      },
      {
        step: 2,
        delayDays: 5,
        templateKey: 'exploring_batch_mode',
        angle: 'Postulación por lote',
        goal: 'Presentar el recorrido automático de páginas enteras de resultados con Starter'
      },
      {
        step: 3,
        delayDays: 11,
        templateKey: 'exploring_starter_anchor',
        angle: 'Anclaje Starter (S/ 15)',
        goal: 'Comparar S/ 0.60 por postulación (25 envíos) vs horas llenando formularios'
      },
      {
        step: 4,
        delayDays: 20,
        templateKey: 'exploring_autopilot_pitch',
        angle: 'Piloto automático en Chrome',
        goal: 'Mostrar cómo Plus (S/ 25) automatiza rondas programadas por horario'
      }
    ]
  },

  FREE_EXHAUSTED: {
    state: 'FREE_EXHAUSTED',
    label: 'Free agotado (0 saldo)',
    description: 'Consumieron sus envíos gratuitos y no tienen un plan de pago. Máxima intención de compra.',
    exitCondition: 'Sale automáticamente al aprobarse un pago o recarga de créditos.',
    tone: 'warn',
    steps: [
      {
        step: 1,
        delayDays: 0,
        templateKey: 'exhausted_unlock_starter',
        angle: 'Continuar sin pausa (S/ 15)',
        goal: 'Ofrecer Starter (60 envíos por S/ 15) o Plus (120 envíos por S/ 25) con Yape al instante'
      },
      {
        step: 2,
        delayDays: 2,
        templateKey: 'exhausted_time_roi',
        angle: 'Valor del tiempo vs S/ 15',
        goal: 'Mostrar el ahorro real de 60 a 120 postulaciones sin llenar cuestionarios repetidos'
      },
      {
        step: 3,
        delayDays: 5,
        templateKey: 'exhausted_plan_comparison',
        angle: 'Comparativa clara de planes',
        goal: 'Explicar Starter (60), Plus Recomendado (120) y Pro (180)'
      },
      {
        step: 4,
        delayDays: 9,
        templateKey: 'exhausted_history_safe',
        angle: 'Tu historial sigue activo',
        goal: 'Recordar que su CV, respuestas aprendidas e historial en Mi Cuenta siguen disponibles'
      },
      {
        step: 5,
        delayDays: 16,
        templateKey: 'exhausted_no_lockin',
        angle: 'Pago puntual sin suscripción forzada',
        goal: 'Destacar que elige el mes que necesita por Yape o tarjeta sin contratos'
      }
    ]
  },

  PAID_ACTIVE: {
    state: 'PAID_ACTIVE',
    label: 'Plan pago activo',
    description: 'Suscriptores con Starter, Plus o Pro vigente y más de 5 días restantes en su ciclo de 30 días.',
    exitCondition: 'Pasa a Por vencer cuando faltan <= 5 días o a Expirado al vencer.',
    tone: 'ok',
    steps: [
      {
        step: 1,
        delayDays: 2,
        templateKey: 'paid_vip_onboarding',
        angle: 'Bienvenida + configuración ideal',
        goal: 'Agradecer la confianza y guiar filtros estrictos + modo por lote'
      },
      {
        step: 2,
        delayDays: 8,
        templateKey: 'paid_autopilot_setup',
        angle: 'Adopción de Piloto Automático',
        goal: 'Activar rondas programadas con búsquedas filtradas en Computrabajo y Bumeran'
      },
      {
        step: 3,
        delayDays: 16,
        templateKey: 'paid_interview_tracking',
        angle: 'Seguimiento para entrevistas',
        goal: 'Usar el historial de Mi Cuenta para repasar qué sueldo y respuestas envió antes de la llamada'
      },
      {
        step: 4,
        delayDays: 22,
        templateKey: 'paid_cycle_summary',
        angle: 'Chequeo de ciclo',
        goal: 'Recordar saldo disponible antes del cierre del ciclo de 30 días'
      }
    ]
  },

  PAID_EXPIRING_SOON: {
    state: 'PAID_EXPIRING_SOON',
    label: 'Por vencer (<= 5d)',
    description: 'Planes pagos cuyo ciclo de 30 días vence en 5 días o menos. Prioridad máxima de retención.',
    exitCondition: 'Sale al renovar (vuelve a PAID_ACTIVE) o al vencer el ciclo.',
    tone: 'warn',
    steps: [
      {
        step: 1,
        delayDays: 0,
        templateKey: 'expiring_heads_up',
        angle: 'Aviso preventivo',
        goal: 'Recordar la fecha de vencimiento y que los envíos no usados no se acumulan'
      },
      {
        step: 2,
        delayDays: 2,
        templateKey: 'expiring_use_remaining',
        angle: 'Aprovechar saldo restante',
        goal: 'Invitar a usar sus últimos envíos del mes antes del corte y renovar con Yape'
      },
      {
        step: 3,
        delayDays: 4,
        templateKey: 'expiring_last_call',
        angle: 'Último día + opción Starter',
        goal: 'Ofrecer renovar su plan o bajar a Starter (S/ 15) si busca un ritmo más suave'
      }
    ]
  },

  CHURNED_EXPIRED: {
    state: 'CHURNED_EXPIRED',
    label: 'Ex-pago / Vencido',
    description: 'Usuarios que ya compraron un plan antes y actualmente están en Free tras vencer su ciclo.',
    exitCondition: 'Sale automáticamente al activar cualquier plan pago.',
    tone: 'neutral',
    steps: [
      {
        step: 1,
        delayDays: 1,
        templateKey: 'churned_profile_preserved',
        angle: 'Perfil y CV guardados',
        goal: 'Confirmar que su CV, historial de postulaciones y memoria siguen intactos'
      },
      {
        step: 2,
        delayDays: 4,
        templateKey: 'churned_starter_return',
        angle: 'Reactivación rápida (S/ 15)',
        goal: 'Proponer Starter o Plus con pago directo Yape/tarjeta si sigue buscando empleo'
      },
      {
        step: 3,
        delayDays: 10,
        templateKey: 'churned_whats_improved',
        angle: 'Mejoras en portales',
        goal: 'Contar mejoras en detección de preguntas y estabilidad en Computrabajo y Bumeran'
      },
      {
        step: 4,
        delayDays: 20,
        templateKey: 'churned_feedback',
        angle: '¿Ya conseguiste trabajo?',
        goal: 'Pedir feedback breve o celebrar si ya encontró empleo'
      }
    ]
  }
};
