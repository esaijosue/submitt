import { MESSAGES } from './constants/messages.es.js';
import { callProvider } from './llm/providers.js';

const SECTION_REGEXES = [
  { key: 'experiencia', re: /\b(experiencia|trayectoria|employment|work\s+history|cargos)\b/i },
  { key: 'educacion', re: /\b(educaci[oó]n|formaci[oó]n|estudios|universidad|instituto)\b/i },
  { key: 'habilidades', re: /\b(habilidades|competencias|skills|herramientas|software)\b/i },
  { key: 'logros', re: /\b(logros|resultados|achievements|impacto)\b/i }
];

const ACTION_VERB_RE = /\b(lider[eé]|gestion[eé]|implement[eé]|optimic[eé]|reduj[eé]|aument[eé]|coordin[eé]|supervis[eé]|dise[ñn][eé]|desarroll[eé]|ejecut[eé]|control[eé]|administr[eé]|alcanc[eé]|negoci[eé]|elabor[eé]|analic[eé])\b/gi;

const ROLE_CLUSTER_BANKS = [
  {
    match: /(contab|finanz|auditor|tribut|tesorer|factur)/,
    keywords: [
      { label: 'Excel', terms: ['excel'] },
      { label: 'Conciliaciones', terms: ['conciliacion', 'conciliaciones'] },
      { label: 'Facturación', terms: ['facturacion', 'comprobantes'] },
      { label: 'Tributación', terms: ['tributacion', 'tributario', 'impuestos', 'iva', 'igv', 'isr', 'renta'] },
      { label: 'Estados financieros', terms: ['estados financieros', 'balance', 'eeff'] },
      { label: 'ERP contable (SAP/CONCAR/Siigo)', terms: ['sap', 'concar', 'siigo', 'contpaq', 'odoo', 'erp'] },
      { label: 'Cierre mensual', terms: ['cierre mensual', 'cierre contable', 'cierre'] }
    ]
  },
  {
    match: /(vent|comerc|ejecutiv|asesor|cuenta|negocio|b2b|b2c)/,
    keywords: [
      { label: 'Prospección', terms: ['prospeccion', 'prospectar', 'leads'] },
      { label: 'Cierre de ventas', terms: ['cierre', 'cierres'] },
      { label: 'CRM', terms: ['crm', 'hubspot', 'salesforce', 'pipedrive'] },
      { label: 'Cumplimiento de metas', terms: ['metas', 'cuota', 'objetivos', 'presupuesto'] },
      { label: 'Cartera de clientes', terms: ['cartera', 'clientes', 'fidelizacion'] },
      { label: 'Negociación', terms: ['negociacion', 'negociar', 'cotizaciones'] },
      { label: 'Excel', terms: ['excel'] }
    ]
  },
  {
    match: /(admin|asistent|recep|oficina|secretar|operativ)/,
    keywords: [
      { label: 'Excel', terms: ['excel'] },
      { label: 'Proveedores', terms: ['proveedores', 'compras', 'cotizaciones'] },
      { label: 'Facturación', terms: ['facturacion', 'cobranza', 'pagos'] },
      { label: 'Reportes', terms: ['reportes', 'informes', 'indicadores'] },
      { label: 'Atención a clientes', terms: ['atencion', 'clientes', 'agenda'] },
      { label: 'ERP / SAP', terms: ['sap', 'erp', 'office'] }
    ]
  },
  {
    match: /(logist|almacen|compr|cadena|supply|despacho|inventar|distrib)/,
    keywords: [
      { label: 'Inventarios / Kardex', terms: ['inventario', 'inventarios', 'kardex', 'stock'] },
      { label: 'Almacén / Despacho', terms: ['almacen', 'despacho', 'recepcion', 'picking'] },
      { label: 'Compras / Proveedores', terms: ['compras', 'proveedores', 'abastecimiento'] },
      { label: 'SAP / WMS', terms: ['sap', 'wms', 'erp'] },
      { label: 'Excel', terms: ['excel'] },
      { label: 'Guías y transporte', terms: ['guia', 'guias', 'flota', 'rutas', 'transporte'] }
    ]
  },
  {
    match: /(sistem|desarrol|software|program|soporte|ti\b|datos|analista de datos|bi\b|tech)/,
    keywords: [
      { label: 'SQL', terms: ['sql', 'postgres', 'mysql'] },
      { label: 'Git', terms: ['git', 'github', 'gitlab'] },
      { label: 'Python / JS / Java', terms: ['python', 'javascript', 'typescript', 'java', 'node', 'react'] },
      { label: 'APIs REST', terms: ['api', 'rest', 'backend', 'integraciones'] },
      { label: 'Power BI / Excel', terms: ['power bi', 'tableau', 'excel'] },
      { label: 'Soporte técnico / Tickets', terms: ['soporte', 'incidencias', 'tickets', 'redes'] }
    ]
  },
  {
    match: /(rrhh|recurso|seleccion|talento|nomina|planilla|bienestar)/,
    keywords: [
      { label: 'Reclutamiento y selección', terms: ['reclutamiento', 'seleccion', 'entrevistas'] },
      { label: 'Planilla / Nómina', terms: ['planilla', 'nomina', 't-registro', 'plame', 'imss', 'afp'] },
      { label: 'Legislación laboral', terms: ['legislacion laboral', 'contratos', 'beneficios'] },
      { label: 'Capacitación e inducción', terms: ['capacitacion', 'induccion', 'clima laboral'] },
      { label: 'Excel', terms: ['excel'] }
    ]
  },
  {
    match: /(marketing|digital|redes|contenido|comunic|disen)/,
    keywords: [
      { label: 'Meta / Google Ads', terms: ['meta ads', 'google ads', 'facebook ads', 'pauta'] },
      { label: 'Google Analytics / Métricas', terms: ['analytics', 'roi', 'roas', 'conversion'] },
      { label: 'SEO / Contenido', terms: ['seo', 'contenido', 'copywriting', 'redes sociales'] },
      { label: 'CRM / Email', terms: ['crm', 'email marketing', 'leads'] }
    ]
  },
  {
    match: /(sst|hse|segur|calidad|producc|manten|planta|ingenier)/,
    keywords: [
      { label: 'Inspecciones / Auditoría', terms: ['inspeccion', 'inspecciones', 'auditoria', 'iperc'] },
      { label: 'Indicadores (KPI)', terms: ['indicadores', 'kpi', 'kpis', 'reportes'] },
      { label: 'Normativa / ISO', terms: ['iso', 'normativa', 'ley 29783', 'nom', 'sst'] },
      { label: 'Capacitación', terms: ['capacitacion', 'charlas'] },
      { label: 'Mantenimiento / Procesos', terms: ['mantenimiento', 'procesos', 'mejora continua', 'excel'] }
    ]
  },
  {
    match: /(cliente|call|sac\b|caja|tienda|reclam)/,
    keywords: [
      { label: 'Atención al cliente', terms: ['atencion al cliente', 'servicio al cliente', 'clientes'] },
      { label: 'CRM / Tickets', terms: ['crm', 'tickets', 'zendesk', 'reclamos'] },
      { label: 'Metas / SLA', terms: ['sla', 'metas', 'calidad', 'indicadores'] },
      { label: 'Venta cruzada', terms: ['venta', 'ventas', 'fidelizacion', 'retencion'] }
    ]
  },
  {
    match: /(chofer|conductor|transport|repart|delivery|flota)/,
    keywords: [
      { label: 'Licencia de conducir / Brevete', terms: ['licencia', 'brevete', 'a-i', 'a-iia', 'a-iib', 'a-iiib', 'a-iiic', 'tipo b', 'c1', 'c2'] },
      { label: 'Rutas y despacho', terms: ['rutas', 'reparto', 'despacho', 'entregas', 'distribucion'] },
      { label: 'Récord de conductor / Seguridad vial', terms: ['record', 'papeletas', 'infracciones', 'manejo defensivo'] },
      { label: 'Mantenimiento básico / Guías', terms: ['guia de remision', 'guias', 'bitacora', 'inspeccion vehicular'] }
    ]
  },
  {
    match: /(enfermer|medic|salud|farmac|obstetr|nutric|psicolog|clinic)/,
    keywords: [
      { label: 'Colegiatura / Habilitación vigente', terms: ['colegiatura', 'colegiado', 'habilitado', 'cep', 'cmp', 'rethus', 'cedula profesional'] },
      { label: 'Atención de pacientes / Triaje', terms: ['pacientes', 'triaje', 'historia clinica', 'atencion'] },
      { label: 'Protocolos de bioseguridad', terms: ['bioseguridad', 'minsa', 'essalud', 'imss', 'protocolos'] },
      { label: 'Historia clínica / Reportes', terms: ['historia clinica', 'excel', 'farmacovigilancia', 'medicamentos'] }
    ]
  },
  {
    match: /(abogad|legal|derech|juridic)/,
    keywords: [
      { label: 'Colegiatura / Cédula profesional', terms: ['colegiatura', 'colegiado', 'cal', 'cedula', 'tarjeta profesional'] },
      { label: 'Contratos y normativa', terms: ['contratos', 'derecho', 'normativa', 'cumplimiento', 'compliance'] },
      { label: 'Gestión procesal / Trámites', terms: ['demandas', 'expedientes', 'audiencias', 'sunarp', 'indecopi'] }
    ]
  }
];

const ROLE_STOPWORDS = new Set([
  'de', 'en', 'la', 'el', 'los', 'las', 'para', 'con', 'por', 'del', 'al', 'y', 'o',
  'junior', 'senior', 'zona', 'norte', 'sur', 'este', 'oeste', 'lima', 'peru', 'mexico',
  'colombia', 'bogota', 'cdmx', 'remoto', 'presencial', 'hibrido', 'medio', 'tiempo', 'area'
]);

function sanitizeList(arr, max = 6) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 220))
    .filter(Boolean)
    .slice(0, max);
}

function normalizeAscii(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function tokenizeRoleKeywords(targetRole) {
  return normalizeAscii(targetRole)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !ROLE_STOPWORDS.has(w));
}

const SPANISH_TERM_SYNONYMS = {
  contable: ['contador', 'contadora', 'contabilidad', 'contaduria'],
  contador: ['contable', 'contabilidad', 'contaduria'],
  contadora: ['contable', 'contabilidad', 'contaduria'],
  tributario: ['tributaria', 'tributacion'],
  tributaria: ['tributario', 'tributacion'],
  chofer: ['conductor', 'conductora', 'brevete', 'manejo'],
  conductor: ['chofer', 'brevete', 'licencia'],
  enfermera: ['enfermeria', 'enfermero'],
  enfermero: ['enfermeria', 'enfermera'],
  programador: ['desarrollador', 'software', 'developer', 'sistemas'],
  desarrollador: ['programador', 'software', 'developer'],
  administrativo: ['administracion', 'administrador', 'administradora'],
  ventas: ['vendedor', 'vendedora', 'comercial', 'ejecutivo de cuentas'],
  comercial: ['ventas', 'vendedor', 'vendedora']
};

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(text, normTerm) {
  if (!normTerm) return false;
  if (normTerm.length <= 4 && !normTerm.includes(' ')) {
    return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(normTerm)}(?:[^a-z0-9]|$)`, 'i').test(text);
  }
  return text.includes(normTerm);
}

function keywordExistsInCv(term, lowerClean) {
  const norm = normalizeAscii(term).trim();
  if (!norm) return false;
  if (containsWholeTerm(lowerClean, norm)) return true;
  const syns = SPANISH_TERM_SYNONYMS[norm];
  if (syns && syns.some((s) => containsWholeTerm(lowerClean, s))) return true;
  if (norm.includes(' ')) return false;
  if (norm.length >= 6) {
    const stemLen = norm.endsWith('ion') ? norm.length - 3 : norm.length - 2;
    const stem = norm.slice(0, Math.max(5, stemLen));
    const wordRe = new RegExp(`\\b${stem}[a-z0-9]*`, 'i');
    return wordRe.test(lowerClean);
  }
  return false;
}

function hasValidPhoneInCv(cleanText) {
  const withoutDateRanges = cleanText.replace(
    /\b(?:19|20)\d{2}\s*[-–/]\s*(?:(?:19|20)\d{2}|actualidad|presente)\b/gi,
    ' '
  );
  const candidates = withoutDateRanges.match(/\+?\d[\d\s()-]{6,17}\d/g) || [];
  for (const cand of candidates) {
    const digits = cand.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) continue;
    if (/^(19|20)\d{2}(19|20)\d{2}$/.test(digits)) continue;
    if (/^(\d)\1{6,}$/.test(digits)) continue;
    return true;
  }
  return false;
}

function extractRoleMatchAnalysis(targetRole, lowerClean) {
  const foundKeywords = [];
  const missingKeywords = [];
  const roleTokens = tokenizeRoleKeywords(targetRole);
  const missingRoleTokens = roleTokens.filter((kw) => !keywordExistsInCv(kw, lowerClean));

  for (const kw of roleTokens) {
    if (keywordExistsInCv(kw, lowerClean) && !foundKeywords.includes(kw)) foundKeywords.push(kw);
  }
  for (const kw of missingRoleTokens) {
    if (!missingKeywords.includes(kw)) missingKeywords.push(kw);
  }

  const normRole = normalizeAscii(targetRole);
  const cluster = ROLE_CLUSTER_BANKS.find((b) => b.match.test(normRole));
  if (cluster) {
    for (const item of cluster.keywords) {
      const matched = item.terms.some((t) => keywordExistsInCv(t, lowerClean));
      if (matched) {
        if (!foundKeywords.some((k) => normalizeAscii(k) === normalizeAscii(item.label))) {
          foundKeywords.push(item.label);
        }
      } else if (!missingKeywords.some((k) => normalizeAscii(k) === normalizeAscii(item.label))) {
        missingKeywords.push(item.label);
      }
    }
  }

  return {
    roleTokens,
    foundKeywords: foundKeywords.slice(0, 8),
    missingKeywords: missingKeywords.slice(0, 8)
  };
}

const JOB_OFFER_STOPWORDS = new Set([
  ...ROLE_STOPWORDS,
  'requisitos', 'funciones', 'ofrecemos', 'beneficios', 'experiencia', 'minima', 'minimo',
  'maximo', 'anos', 'anio', 'meses', 'mes', 'semana', 'semanas', 'conocimiento', 'conocimientos',
  'manejo', 'nivel', 'intermedio', 'avanzado', 'basico', 'disponibilidad', 'inmediata',
  'horario', 'turnos', 'turno', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes',
  'sabado', 'sabados', 'domingo', 'jornada', 'sueldo', 'salario', 'remuneracion', 'acorde',
  'mercado', 'empresa', 'importante', 'rubro', 'sector', 'lider', 'busca', 'requiere',
  'solicita', 'necesita', 'postular', 'trabajo', 'empleo', 'puesto', 'cargo', 'vacante',
  'equipo', 'trabajar', 'responsable', 'proactivo', 'proactiva', 'dinamico', 'dinamica',
  'capacidad', 'habilidades', 'comunicacion', 'objetivos', 'resultados', 'dentro', 'sobre',
  'desde', 'hasta', 'entre', 'como', 'para', 'esta', 'este', 'estos', 'estas', 'ese',
  'nuestro', 'nuestra', 'todos', 'todas', 'afines', 'carrera', 'tecnico', 'tecnica',
  'egresado', 'egresada', 'bachiller', 'titulado', 'titulada', 'licenciado', 'licenciada',
  'universitario', 'universitaria', 'estudiante', 'ultimos', 'ciclos', 'computrabajo',
  'bumeran', 'planilla', 'grato', 'ambiente', 'laboral', 'guadalajara', 'monterrey', 'cali',
  'medellin', 'arequipa', 'trujillo', 'piura', 'cusco', 'callao', 'full', 'time', 'part',
  'segun', 'evaluacion', 'deseable', 'indispensable', 'excluyente', 'obligatorio', 'otros',
  'otras', 'similares', 'gestion', 'apoyo', 'realizar', 'elaborar', 'brindar', 'asegurar',
  'cumplir', 'mantener', 'hacer', 'tener', 'estar', 'sera', 'debe', 'deberan', 'contar',
  'ademas', 'siempre', 'donde', 'solo', 'bien', 'bajo', 'buen', 'buena', 'preferencia',
  'edad', 'distrito', 'sede', 'oficina', 'planta', 'campo', 'essalud', 'vacaciones',
  'utilidades', 'cts', 'gratificaciones', 'movilidad', 'refrigerio', 'bonos', 'comisiones',
  'pretensiones', 'salariales', 'asunto', 'indicar', 'postulante', 'candidato', 'perfil',
  'responsabilidad', 'compromiso', 'puntualidad', 'liderazgo', 'ganas', 'aprender',
  'crecimiento', 'linea', 'indeterminado', 'renovable', 'modalidad', 'principales',
  'jefe', 'inmediato', 'directo', 'previa', 'comprobada', 'certificada', 'vivir', 'zonas',
  'aledanas', 'cercanas', 'que', 'sin', 'una', 'uno', 'unos', 'unas', 'mas', 'menos',
  'muy', 'pero', 'porque', 'cuando', 'mediante', 'durante', 'contra', 'hacia', 'tras'
]);

const SHORT_TECHNICAL_ACRONYMS = new Set([
  'sql', 'erp', 'crm', 'wms', 'kpi', 'igv', 'iva', 'isr', 'afp', 'sat', 'pos', 'php',
  'aws', 'gcp', 'sst', 'hse', 'b2b', 'b2c', 'bi', 'ti', 'sap', 's10', 'sbs', 'iso', 'sunat'
]);

const CURATED_VACANCY_TERMS = [
  { label: 'Excel', terms: ['excel'] },
  { label: 'Power BI', terms: ['power bi'] },
  { label: 'SAP', terms: ['sap'] },
  { label: 'CONCAR', terms: ['concar'] },
  { label: 'Siigo', terms: ['siigo'] },
  { label: 'CONTPAQi', terms: ['contpaq', 'contpaqi'] },
  { label: 'Odoo', terms: ['odoo'] },
  { label: 'SQL', terms: ['sql', 'mysql', 'postgresql', 'sql server'] },
  { label: 'Python', terms: ['python'] },
  { label: 'JavaScript / TypeScript', terms: ['javascript', 'typescript', 'node', 'react'] },
  { label: 'Inglés', terms: ['ingles', 'english'] },
  { label: 'CRM (HubSpot / Salesforce)', terms: ['crm', 'hubspot', 'salesforce', 'pipedrive', 'zoho'] },
  { label: 'Conciliaciones bancarias', terms: ['conciliaciones', 'conciliacion bancaria'] },
  { label: 'Estados financieros', terms: ['estados financieros', 'eeff', 'balance general'] },
  { label: 'Cierre contable / mensual', terms: ['cierre contable', 'cierre mensual'] },
  { label: 'Tributación / Declaraciones', terms: ['tributacion', 'tributario', 'impuestos', 'sunat', 'sat', 'dian', 'igv', 'iva', 'isr'] },
  { label: 'Cuentas por pagar / cobrar', terms: ['cuentas por pagar', 'cuentas por cobrar', 'cobranzas', 'cobranza'] },
  { label: 'Facturación electrónica', terms: ['facturacion', 'facturacion electronica', 'comprobantes'] },
  { label: 'Flujo de caja', terms: ['flujo de caja', 'tesoreria'] },
  { label: 'Inventarios / Kardex', terms: ['inventario', 'inventarios', 'kardex', 'stock'] },
  { label: 'Almacén / Despacho', terms: ['almacen', 'despacho', 'picking', 'packing', 'wms'] },
  { label: 'Compras y proveedores', terms: ['compras', 'proveedores', 'orden de compra', 'abastecimiento'] },
  { label: 'Guías de remisión / Transporte', terms: ['guia de remision', 'guias de remision', 'transporte', 'rutas'] },
  { label: 'Atención al cliente / Reclamos', terms: ['atencion al cliente', 'servicio al cliente', 'reclamos', 'zendesk'] },
  { label: 'Prospección y cierre comercial', terms: ['prospeccion', 'cartera de clientes', 'fidelizacion', 'cotizaciones', 'cierre de ventas'] },
  { label: 'Planilla / Nómina', terms: ['planilla', 'nomina', 't-registro', 'plame', 'imss', 'afp'] },
  { label: 'Seguridad industrial / IPERC / ISO', terms: ['iperc', 'ley 29783', 'iso 9001', 'iso 45001', 'sst', 'hse'] },
  { label: 'AutoCAD / S10', terms: ['autocad', 's10', 'revit', 'metrados'] },
  { label: 'Licencia de conducir / Brevete', terms: ['brevete', 'licencia de conducir', 'a-iia', 'a-iib', 'a-iiib', 'a-iiic'] },
  { label: 'Colegiatura vigente', terms: ['colegiatura', 'colegiado', 'habilitado', 'cedula profesional'] }
];

function extractJobOfferComparison(jobOfferText, lowerClean) {
  const raw = String(jobOfferText || '').trim();
  if (raw.length < 30) return null;

  const normJob = normalizeAscii(raw);
  const coveredTokens = new Set();
  const matchedTerms = [];
  const missingTerms = [];

  for (const item of CURATED_VACANCY_TERMS) {
    const requestedInAd = item.terms.some((t) => containsWholeTerm(normJob, normalizeAscii(t)));
    if (!requestedInAd) continue;

    for (const term of item.terms) {
      for (const piece of normalizeAscii(term).split(/[^a-z0-9]+/)) {
        if (piece.length >= 2) coveredTokens.add(piece);
      }
    }

    const foundInCv = item.terms.some((t) => keywordExistsInCv(t, lowerClean));
    if (foundInCv) {
      matchedTerms.push(item.label);
    } else {
      missingTerms.push(item.label);
    }
  }

  // Captura términos específicos del aviso que no están en la lista curada
  const rawTokens = normJob.split(/[^a-z0-9+#.-]+/).map((t) => t.replace(/^[.-]+|[.-]+$/g, ''));
  const tokenFreq = new Map();
  for (const tok of rawTokens) {
    if (!tok || JOB_OFFER_STOPWORDS.has(tok) || coveredTokens.has(tok)) continue;
    if (/^\d+$/.test(tok)) continue;
    const isShortAllowed = SHORT_TECHNICAL_ACRONYMS.has(tok);
    if (!isShortAllowed && tok.length < 4) continue;
    tokenFreq.set(tok, (tokenFreq.get(tok) || 0) + 1);
  }

  const extraCandidates = Array.from(tokenFreq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([tok]) => tok);

  for (const tok of extraCandidates) {
    if (matchedTerms.length + missingTerms.length >= 14) break;
    if (keywordExistsInCv(tok, lowerClean)) {
      if (!matchedTerms.some((m) => normalizeAscii(m) === tok)) matchedTerms.push(tok);
    } else {
      if (!missingTerms.some((m) => normalizeAscii(m) === tok)) missingTerms.push(tok);
    }
  }

  const totalTerms = matchedTerms.length + missingTerms.length;
  const matchPct = totalTerms > 0 ? Math.round((matchedTerms.length / totalTerms) * 100) : 0;

  let experienceHint = '';
  const expMatch = normJob.match(/(?:experiencia\s+(?:minima\s+)?(?:de\s+)?|minimo\s+)(\d+)\s*\+?\s*(?:a\s*\d+\s*)?anos?/i)
    || normJob.match(/(\d+)\s*\+?\s*anos?\s+de\s+experiencia/i);
  if (expMatch && expMatch[1]) {
    experienceHint = `El aviso solicita ${expMatch[1]} ${expMatch[1] === '1' ? 'año' : 'años'} de experiencia.`;
  }

  return {
    matchPct,
    totalTerms,
    matchedTerms: matchedTerms.slice(0, 10),
    missingTerms: missingTerms.slice(0, 10),
    experienceHint
  };
}

function buildDeterministicAtsEvaluation({
  rawText = '',
  rawLayoutText = '',
  pageCount = 1,
  multiColumnLines = 0,
  targetRole = '',
  targetCountry = 'PE',
  jobOfferText = '',
  needsMultimodal = false
}) {
  const cleanText = String(rawText || '').trim();
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const previewSource = String(rawLayoutText || cleanText || '').trim();
  const extractedPreview = previewSource.slice(0, 1400);

  if (!cleanText || wordCount < 25 || (needsMultimodal && wordCount < 60)) {
    return {
      score: 26,
      verdict: 'Crítico',
      summary:
        'Tu PDF no tiene texto seleccionable. El sistema lo ve como una imagen plana, así que Computrabajo y Bumeran no pueden leer tu experiencia ni tus palabras clave.',
      strengths: [],
      issues: [
        'Archivo escaneado o exportado como imagen sin texto seleccionable.',
        'Las búsquedas por palabras clave del reclutador omiten este CV.',
        'Falta estructura de una sola columna en texto plano.'
      ],
      foundKeywords: [],
      missingKeywords: tokenizeRoleKeywords(targetRole).slice(0, 6),
      quickWins: [
        'Exporta tu documento directo desde Word o Google Docs como PDF estándar (sin imprimir ni convertir a imagen).',
        'Usa una sola columna sin cajas flotantes ni gráficos de barras para nivel de herramientas.'
      ],
      checks: [
        { id: 'readable', label: 'Texto legible', status: 'err', detail: 'Sin texto seleccionable' },
        { id: 'layout', label: 'Columnas', status: 'warn', detail: 'No verificable sin texto' },
        { id: 'contact', label: 'Contacto', status: 'err', detail: 'No detectado' },
        { id: 'dates', label: 'Fechas y métricas', status: 'err', detail: 'Sin datos legibles' },
        { id: 'role', label: 'Palabras del puesto', status: 'warn', detail: targetRole ? 'Sin coincidencia por falta de texto' : 'Sin puesto indicado' }
      ],
      extractedPreview: '',
      pageCount: Number(pageCount || 1),
      columnRisk: 'high',
      wordCount,
      detectedRole: targetRole || '',
      targetCountry,
      provider: 'deterministic'
    };
  }

  let score = 40;
  const strengths = [];
  const issues = [];
  const quickWins = [];
  const checks = [];

  checks.push({
    id: 'readable',
    label: 'Texto legible',
    status: wordCount >= 180 ? 'ok' : 'warn',
    detail: `${wordCount} palabras en ${pageCount} pág.`
  });

  const hasColumnRisk = multiColumnLines >= 4;
  if (hasColumnRisk) {
    score -= 8;
    issues.push('El diseño usa dos columnas o cajas paralelas: al pasarlo a texto, el lector mezcla líneas de un bloque con otro.');
    quickWins.push('Pasa todo a una sola columna continua de arriba hacia abajo antes de subirlo al portal.');
    checks.push({ id: 'layout', label: 'Columnas y diseño', status: 'warn', detail: `${multiColumnLines} líneas en paralelo detectadas` });
  } else {
    score += 8;
    strengths.push('Flujo de lectura continuo en una columna sin columnas paralelas que mezclen datos.');
    checks.push({ id: 'layout', label: 'Columnas y diseño', status: 'ok', detail: 'Lectura lineal en 1 columna' });
  }

  const hasEmail = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(cleanText);
  const hasPhone = hasValidPhoneInCv(cleanText);
  if (hasEmail && hasPhone) {
    score += 10;
    strengths.push('Correo y teléfono de contacto visibles en texto plano.');
    checks.push({ id: 'contact', label: 'Contacto', status: 'ok', detail: 'Correo y celular legibles' });
  } else {
    const missingContactParts = [!hasEmail && 'correo electrónico', !hasPhone && 'teléfono/celular'].filter(Boolean).join(' ni ');
    issues.push(`No se detectó ${missingContactParts} legible en texto plano.`);
    quickWins.push('Pon tu correo y celular arriba en texto normal, fuera de imágenes o cuadros gráficos.');
    checks.push({ id: 'contact', label: 'Contacto', status: 'err', detail: `Falta ${missingContactParts}` });
  }

  const foundSections = SECTION_REGEXES.filter((s) => s.re.test(cleanText)).map((s) => s.key);
  if (foundSections.length >= 3) {
    score += 10;
    strengths.push('Secciones estándar detectadas (Experiencia, Formación y Habilidades).');
  } else {
    issues.push('Faltan títulos estándar claros como Experiencia laboral, Educación o Habilidades.');
    quickWins.push('Usa nombres de sección directos: Experiencia laboral, Educación y Habilidades.');
  }

  const yearTokens = cleanText.match(/\b(?:19|20)\d{2}\b/g) || [];
  const hasDateRanges = /\b(?:(?:19|20)\d{2}|actualidad|presente)\b/i.test(cleanText) && yearTokens.length >= 2;
  const metricMatches = cleanText.match(/(?:\d+%|\bs\/\s?\d+|\$\s?\d+|\b\d+\s?(?:personas|clientes|equipos|proyectos|toneladas|horas|ventas|millones|pacientes|tickets|tiendas|locales|facturas|usuarios|unidades|alumnos|sucursales))/gi) || [];
  if (hasDateRanges && metricMatches.length >= 2) {
    score += 14;
    strengths.push('Incluye fechas de trayectoria y resultados medibles con cifras.');
    checks.push({ id: 'dates', label: 'Fechas y logros', status: 'ok', detail: `${metricMatches.length} cifras detectadas` });
  } else if (hasDateRanges) {
    score += 6;
    issues.push('Tiene fechas de trayectoria, pero faltan cifras concretas (montos, porcentajes o volumen atendido).');
    quickWins.push('Añade datos concretos en tus puestos recientes (ej. volumen atendido al día, metas o ahorros en %).');
    checks.push({ id: 'dates', label: 'Fechas y logros', status: 'warn', detail: 'Faltan cifras de alcance o logros' });
  } else {
    issues.push('Faltan fechas claras de inicio y fin en tus empleos; los filtros de antigüedad quedan sin respaldo.');
    quickWins.push('Indica mes y año de inicio y fin en cada experiencia (ejemplo: 03/2022 - 11/2025).');
    checks.push({ id: 'dates', label: 'Fechas y logros', status: 'err', detail: 'Faltan rangos mes/año' });
  }

  const verbMatches = cleanText.match(ACTION_VERB_RE) || [];
  if (verbMatches.length >= 3) {
    score += 6;
  } else {
    quickWins.push('Inicia tus responsabilidades con verbos claros (Gestioné, Coordiné, Reduje, Implementé).');
  }

  if (wordCount >= 200 && wordCount <= 900 && pageCount <= 2) {
    score += 6;
    strengths.push(`Extensión equilibrada (${wordCount} palabras en ${pageCount} ${pageCount === 1 ? 'página' : 'páginas'}).`);
  } else if (wordCount < 200) {
    score -= 6;
    issues.push(`CV demasiado corto (${wordCount} palabras): falta detalle técnico para destacar en búsquedas por palabras clave.`);
    quickWins.push('Detalla herramientas, software y logros concretos de tus últimos dos empleos.');
  } else {
    score -= 4;
    issues.push(`CV largo (${wordCount} palabras en ${pageCount} págs.): conviene resumirlo a 1 o 2 páginas enfocadas en el puesto.`);
    quickWins.push('Recorta funciones antiguas o repetidas para no pasar de 2 páginas.');
  }

  const lowerClean = normalizeAscii(cleanText);
  const { roleTokens, foundKeywords, missingKeywords } = extractRoleMatchAnalysis(targetRole, lowerClean);
  const jobMatch = extractJobOfferComparison(jobOfferText, lowerClean);
  if (targetRole) {
    if (missingKeywords.length === 0 && roleTokens.length > 0) {
      score += 6;
      strengths.push(`Incluye los términos clave buscados para "${targetRole}".`);
      checks.push({ id: 'role', label: 'Palabras del puesto', status: 'ok', detail: `${foundKeywords.length} coincidencias` });
    } else if (missingKeywords.length > 0) {
      issues.push(`Faltan términos frecuentes para "${targetRole}": ${missingKeywords.slice(0, 5).join(', ')}.`);
      quickWins.push(`Si realmente manejas estas herramientas o funciones, agrégalas literal: ${missingKeywords.slice(0, 4).join(', ')}.`);
      checks.push({ id: 'role', label: 'Palabras del puesto', status: 'warn', detail: `Faltan ${missingKeywords.length} términos` });
    }
  } else if (!jobMatch) {
    checks.push({ id: 'role', label: 'Palabras del puesto', status: 'warn', detail: 'Indica un puesto para comparar' });
  }

  if (jobMatch && jobMatch.totalTerms >= 2) {
    if (jobMatch.matchPct >= 70) {
      score += 4;
      strengths.push(`Tu CV coincide en ${jobMatch.matchPct}% con los requisitos del aviso pegado.`);
      checks.push({
        id: 'job_offer',
        label: 'Aviso pegado',
        status: 'ok',
        detail: `${jobMatch.matchPct}% (${jobMatch.matchedTerms.length}/${jobMatch.totalTerms} requisitos)`
      });
    } else {
      if (jobMatch.matchPct < 40) score -= 4;
      if (jobMatch.missingTerms.length > 0) {
        issues.push(`Del aviso pegado faltan en tu CV: ${jobMatch.missingTerms.slice(0, 5).join(', ')}.`);
        quickWins.push(`Incluye literal si los dominas: ${jobMatch.missingTerms.slice(0, 4).join(', ')}.`);
      }
      checks.push({
        id: 'job_offer',
        label: 'Aviso pegado',
        status: 'warn',
        detail: `${jobMatch.matchPct}% (${jobMatch.matchedTerms.length}/${jobMatch.totalTerms} requisitos)`
      });
    }
  }

  score = Math.max(20, Math.min(96, Math.round(score)));
  const verdict = score >= 78 ? 'Competitivo' : score >= 56 ? 'Mejorable' : 'Crítico';
  const summary =
    score >= 78
      ? `Lectura limpia en ${targetCountry} (${score}/100). Tu PDF se interpreta bien; afinar cifras y palabras exactas del aviso mejora tus llamadas.`
      : score >= 56
      ? `Tu PDF se logra leer (${score}/100), pero pierde puntos frente a otros postulantes por formato, métricas o términos faltantes.`
      : `Tu archivo tiene fricciones serias para los filtros automáticos (${score}/100). Conviene corregirlo antes de seguir mandando postulaciones.`;

  return {
    score,
    verdict,
    summary,
    strengths: strengths.slice(0, 4),
    issues: issues.slice(0, 5),
    foundKeywords,
    missingKeywords,
    jobMatch,
    quickWins: quickWins.slice(0, 4),
    checks,
    extractedPreview,
    pageCount: Number(pageCount || 1),
    columnRisk: hasColumnRisk ? 'high' : 'low',
    wordCount,
    detectedRole: targetRole || '',
    targetCountry,
    provider: 'deterministic'
  };
}

export async function evaluateCvAts({
  rawText = '',
  rawLayoutText = '',
  pageCount = 1,
  multiColumnLines = 0,
  pdfBase64 = '',
  targetRole = '',
  targetCountry = 'PE',
  jobOfferText = '',
  needsMultimodal = false,
  llmConfig = {},
  runtimeConfig
}) {
  const baseline = buildDeterministicAtsEvaluation({
    rawText,
    rawLayoutText,
    pageCount,
    multiColumnLines,
    targetRole,
    targetCountry,
    jobOfferText,
    needsMultimodal
  });
  const provider = llmConfig?.provider || 'local_heuristic';

  if (provider === 'local_heuristic') {
    return baseline;
  }

  try {
    const promptPayload = {
      paisObjetivo: targetCountry,
      puestoObjetivo: targetRole || 'No especificado',
      esPdfImagenSinTexto: Boolean(needsMultimodal && (!rawText || rawText.length < 60)),
      conteoPalabras: baseline.wordCount,
      textoCv: String(rawText || '').slice(0, 7000)
    };
    const res = await callProvider({
      llmConfig,
      systemPrompt: [
        'Eres un auditor estricto de CVs para portales de empleo en LatAm (Computrabajo, Bumeran, LinkedIn).',
        'Reglas:',
        '1) Lenguaje humano, directo y accionable. Prohibido emojis, guiones largos, o elogios vacios.',
        '2) Evalua legibilidad ATS (una columna, contacto, fechas, verbos, cifras, palabras clave del puesto).',
        'Devuelve JSON valido exclusivo:',
        '{"score":0-100,"verdict":"Crítico|Mejorable|Competitivo","summary":"2 oraciones","strengths":["..."],"issues":["..."],"missingKeywords":["..."],"quickWins":["..."]}'
      ].join('\n'),
      userPrompt: JSON.stringify(promptPayload),
      pdfBase64: (!rawText && pdfBase64) ? pdfBase64 : null,
      maxOutputTokens: 900,
      runtimeConfig
    });

    const p = res.parsed && typeof res.parsed === 'object' ? res.parsed : null;
    if (!p || !Number.isFinite(Number(p.score))) {
      return baseline;
    }
    return {
      ...baseline,
      score: Math.max(15, Math.min(98, Math.round(Number(p.score)))),
      verdict: ['Crítico', 'Mejorable', 'Competitivo'].includes(p.verdict) ? p.verdict : baseline.verdict,
      summary: String(p.summary || baseline.summary).trim().slice(0, 360),
      strengths: sanitizeList(p.strengths, 4).length ? sanitizeList(p.strengths, 4) : baseline.strengths,
      issues: sanitizeList(p.issues, 5).length ? sanitizeList(p.issues, 5) : baseline.issues,
      missingKeywords: sanitizeList(p.missingKeywords, 6).length ? sanitizeList(p.missingKeywords, 6) : baseline.missingKeywords,
      quickWins: sanitizeList(p.quickWins, 4).length ? sanitizeList(p.quickWins, 4) : baseline.quickWins,
      provider: res.model || provider
    };
  } catch {
    return baseline;
  }
}

function encodePdfWinAnsi(str) {
  let out = '(';
  const clean = String(str || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*');
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code === 40 || code === 41 || code === 92) {
      out += `\\${clean[i]}`;
    } else if (code >= 32 && code <= 126) {
      out += clean[i];
    } else if (code >= 160 && code <= 255) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else if (code === 9 || code === 10 || code === 13) {
      out += ' ';
    } else {
      out += ' ';
    }
  }
  out += ')';
  return out;
}

function wrapTextLines(text, maxChars = 84) {
  const paragraphs = String(text || '').split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const w of words) {
      if (!current) {
        current = w;
      } else if (current.length + 1 + w.length <= maxChars) {
        current += ` ${w}`;
      } else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Genera un PDF limpio en una sola columna compatible con WinAnsiEncoding y filtros ATS
 * sin dependencias externas ni Chrome headless ($0 CPU/RAM).
 */
export function buildCleanAtsCvPdfBuffer({ profile = {}, prefs = {}, targetRole = '' } = {}) {
  const fullName = String(profile.fullName || 'Candidato').trim();
  const roleLine = String(targetRole || profile.headline || '').trim();
  const contactParts = [
    profile.district || profile.location || prefs.district || '',
    profile.phone || '',
    profile.email || '',
    profile.driverLicense || prefs.driverLicense ? `Licencia ${profile.driverLicense || prefs.driverLicense}` : ''
  ].map((s) => String(s || '').trim()).filter(Boolean);

  const opsPages = [[]];
  let y = 788;

  const ensureSpace = (needed = 24) => {
    if (y - needed < 54) {
      opsPages.push([]);
      y = 788;
    }
  };

  const pushText = ({ text, x = 50, size = 10, font = 'F1', leading = 14 }) => {
    ensureSpace(leading);
    const cmds = opsPages[opsPages.length - 1];
    cmds.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm ${encodePdfWinAnsi(text)} Tj ET`);
    y -= leading;
  };

  const pushRule = () => {
    ensureSpace(12);
    const cmds = opsPages[opsPages.length - 1];
    cmds.push(`0.75 w 0.72 0.75 0.80 RG 50 ${y + 4} m 545 ${y + 4} l S 0 0 0 RG`);
    y -= 10;
  };

  const pushSection = (title, bodyLines) => {
    if (!bodyLines.length) return;
    y -= 6;
    ensureSpace(36);
    pushText({ text: title.toUpperCase(), size: 10.5, font: 'F2', leading: 14 });
    pushRule();
    for (const line of bodyLines) {
      pushText({ text: line, size: 10, font: 'F1', leading: 13.5 });
    }
  };

  pushText({ text: fullName, size: 17, font: 'F2', leading: 20 });
  if (roleLine) {
    pushText({ text: roleLine, size: 11, font: 'F1', leading: 15 });
  }
  if (contactParts.length) {
    for (const line of wrapTextLines(contactParts.join('  |  '), 88)) {
      pushText({ text: line, size: 9.5, font: 'F1', leading: 13 });
    }
  }
  pushRule();

  const summaryLines = [];
  if (profile.yearsExperience !== null && profile.yearsExperience !== undefined) {
    summaryLines.push(`${profile.yearsExperience} años de experiencia laboral acumulada.`);
  }
  if (prefs.availability) {
    summaryLines.push(`Disponibilidad: ${prefs.availability}.`);
  }
  for (const fact of Array.isArray(profile.keyFacts) ? profile.keyFacts.slice(0, 6) : []) {
    for (const wrapped of wrapTextLines(`* ${fact}`, 84)) summaryLines.push(wrapped);
  }
  pushSection('Resumen profesional', summaryLines);

  const expLines = profile.recentExperience ? wrapTextLines(profile.recentExperience, 84) : [];
  pushSection('Experiencia laboral', expLines);

  const skills = Array.isArray(profile.skills) ? profile.skills.filter(Boolean) : [];
  pushSection('Habilidades tecnicas y herramientas', skills.length ? wrapTextLines(skills.join(', '), 84) : []);

  const certs = Array.isArray(profile.certifications) ? profile.certifications.filter(Boolean) : [];
  if (profile.driverLicense || prefs.driverLicense) {
    const lic = `Licencia de conducir: ${profile.driverLicense || prefs.driverLicense}`;
    if (!certs.some((c) => c.toLowerCase().includes('licencia'))) certs.push(lic);
  }
  pushSection('Certificaciones y licencias', certs.flatMap((c) => wrapTextLines(`* ${c}`, 84)));

  const eduLines = profile.education ? wrapTextLines(profile.education, 84) : [];
  pushSection('Formacion academica', eduLines);

  const langs = Array.isArray(profile.languages) ? profile.languages.filter(Boolean) : [];
  pushSection('Idiomas', langs.length ? wrapTextLines(langs.join(', '), 84) : []);

  if (opsPages.length === 1 && opsPages[0].length < 4) {
    pushSection('Perfil registrado', [MESSAGES.profile.atsEmptyProfileFallback]);
  }

  // Ensamblar objetos PDF 1.4 exactos
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, luego pares (Page, Content)
  const objects = [];
  const pageCount = opsPages.length;
  const pageObjectIds = [];
  for (let i = 0; i < pageCount; i++) {
    pageObjectIds.push(5 + i * 2);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`);
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`);
  objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`);

  for (let i = 0; i < pageCount; i++) {
    const pageObjId = 5 + i * 2;
    const contentObjId = pageObjId + 1;
    const stream = `${opsPages[i].join('\n')}\n`;
    const streamLen = Buffer.byteLength(stream, 'latin1');
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
    objects.push(`${contentObjId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}endstream\nendobj\n`);
  }

  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'latin1');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'latin1');
}
