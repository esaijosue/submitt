import { MESSAGES } from './constants/messages.es.js';
import { callProvider } from './llm/providers.js';

const SECTION_REGEXES = [
  { key: 'experiencia', re: /\b(experiencia|trayectoria|employment|work\s+history|cargos)\b/i },
  { key: 'educacion', re: /\b(educaci[oó]n|formaci[oó]n|estudios|universidad|instituto)\b/i },
  { key: 'habilidades', re: /\b(habilidades|competencias|skills|herramientas|software)\b/i },
  { key: 'logros', re: /\b(logros|resultados|achievements|impacto)\b/i }
];

const ACTION_VERB_RE = /\b(lider[eé]|gestion[eé]|implement[eé]|optimic[eé]|reduj[eé]|aument[eé]|coordin[eé]|supervis[eé]|dise[ñn][eé]|desarroll[eé]|ejecut[eé]|control[eé]|administr[eé]|alcanc[eé]|negoci[eé]|elabor[eé]|analic[eé])\b/gi;

function sanitizeList(arr, max = 6) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 220))
    .filter(Boolean)
    .slice(0, max);
}

function tokenizeRoleKeywords(targetRole) {
  const stop = new Set(['de', 'en', 'la', 'el', 'los', 'las', 'para', 'con', 'por', 'del', 'al', 'y', 'o']);
  return String(targetRole || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

function buildDeterministicAtsEvaluation({ rawText = '', targetRole = '', targetCountry = 'PE', needsMultimodal = false }) {
  const cleanText = String(rawText || '').trim();
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  if (!cleanText || wordCount < 25 || (needsMultimodal && wordCount < 60)) {
    return {
      score: 28,
      verdict: 'Crítico',
      summary:
        'El PDF parece estar guardado como imagen o con texto no seleccionable. Computrabajo y Bumeran no logran indexar palabras clave ni fechas desde un archivo escaneado.',
      strengths: [],
      issues: [
        'Tu archivo no contiene texto seleccionable por filtros ATS.',
        'Las búsquedas por palabras clave de reclutadores pueden omitir tu postulación.',
        'Falta estructura legible en una sola columna con secciones estándar.'
      ],
      missingKeywords: tokenizeRoleKeywords(targetRole).slice(0, 6),
      quickWins: [
        'Exporta tu CV directo desde Word o Google Docs como PDF con texto seleccionable (sin convertir a imagen).',
        'Usa una sola columna sin cuadros de texto ni barras de porcentaje gráficas.'
      ],
      wordCount,
      detectedRole: targetRole || '',
      targetCountry,
      provider: 'deterministic'
    };
  }

  let score = 42;
  const strengths = [];
  const issues = [];
  const quickWins = [];

  const hasEmail = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(cleanText);
  const hasPhone = /(?:\+?\d[\d\s()-]{6,15}\d)/.test(cleanText);
  if (hasEmail && hasPhone) {
    score += 10;
    strengths.push('Incluye correo y teléfono visibles en texto plano para contacto directo.');
  } else {
    issues.push('Falta correo o número de teléfono claramente legible en el encabezado.');
    quickWins.push('Coloca correo y WhatsApp en la primera línea del encabezado sin íconos gráficos.');
  }

  const foundSections = SECTION_REGEXES.filter((s) => s.re.test(cleanText)).map((s) => s.key);
  if (foundSections.length >= 3) {
    score += 12;
    strengths.push('Tiene encabezados estándar reconocidos por los portales (Experiencia, Educación, Habilidades).');
  } else {
    issues.push('Faltan títulos estándar como Experiencia laboral, Educación o Habilidades.');
    quickWins.push('Usa encabezados claros de una sola línea: Experiencia, Formación y Habilidades.');
  }

  const hasDates = /\b(20\d{2}|19\d{2})\b/.test(cleanText);
  if (hasDates) {
    score += 8;
    strengths.push('Incluye años de trayectoria que ayudan a validar antigüedad en filtros.');
  } else {
    issues.push('No se detectan años en tus experiencias; las preguntas de antigüedad quedan sin respaldo.');
    quickWins.push('Agrega mes y año (ej. 03/2022 - 11/2025) en cada puesto anterior.');
  }

  const metricMatches = cleanText.match(/(?:\d+%|\bs\/\s?\d+|\$\s?\d+|\b\d+\s?(?:personas|clientes|equipos|proyectos|toneladas|horas|ventas))/gi) || [];
  if (metricMatches.length >= 2) {
    score += 10;
    strengths.push('Presenta cifras o resultados cuantificables en tu trayectoria.');
  } else {
    issues.push('Tus funciones se leen descriptivas pero sin indicadores ni logros medibles (% o montos).');
    quickWins.push('Reescribe 2 o 3 funciones con resultado numérico (ejemplo: "Redujo tiempos en 18%").');
  }

  const verbMatches = cleanText.match(ACTION_VERB_RE) || [];
  if (verbMatches.length >= 3) {
    score += 8;
  } else {
    quickWins.push('Inicia tus viñetas con verbos de acción concretos (Coordiné, Implementé, Supervisé).');
  }

  if (wordCount >= 200 && wordCount <= 850) {
    score += 6;
    strengths.push(`Extensión adecuada (${wordCount} palabras): directa y fácil de revisar en menos de 15 segundos.`);
  } else if (wordCount < 200) {
    score -= 6;
    issues.push(`CV muy breve (${wordCount} palabras): falta detalle técnico para superar filtros por palabras clave.`);
    quickWins.push('Detalla herramientas, software, normas o funciones concretas de tus últimos 2 puestos.');
  } else {
    score -= 4;
    issues.push(`CV extenso (${wordCount} palabras): reduce relleno antiguo para priorizar experiencia relevante.`);
  }

  const pipeCount = (cleanText.match(/\|/g) || []).length;
  if (pipeCount > 12) {
    score -= 5;
    issues.push('Se detectan múltiples columnas o separadores tipo tabla que suelen desordenar el orden de lectura ATS.');
    quickWins.push('Convierte el diseño a una columna continua de arriba hacia abajo.');
  }

  const roleKeywords = tokenizeRoleKeywords(targetRole);
  const lowerClean = cleanText.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const missingKeywords = roleKeywords.filter((kw) => !lowerClean.includes(kw)).slice(0, 6);
  if (roleKeywords.length > 0 && missingKeywords.length === 0) {
    score += 4;
    strengths.push(`Buen encaje de palabras clave para el puesto "${targetRole}".`);
  } else if (missingKeywords.length > 0) {
    issues.push(`Tu CV no menciona literalmente palabras del puesto objetivo: ${missingKeywords.join(', ')}.`);
    quickWins.push(`Incluye en tu perfil o experiencia los términos exactos: ${missingKeywords.slice(0, 4).join(', ')}.`);
  }

  score = Math.max(20, Math.min(96, Math.round(score)));
  const verdict = score >= 78 ? 'Competitivo' : score >= 56 ? 'Mejorable' : 'Crítico';
  const summary =
    score >= 78
      ? `Tu CV supera la mayoría de filtros básicos en ${targetCountry} (${score}/100). Afinar logros medibles y palabras clave elevará tus llamadas.`
      : score >= 56
      ? `Tu CV es legible (${score}/100), pero pierde puntos frente a postulantes con métricas y palabras exactas del puesto.`
      : `Tu CV tiene fricción seria ante filtros automáticos de portales (${score}/100). Conviene pasarlo a formato ATS limpio antes de enviar decenas de postulaciones.`;

  return {
    score,
    verdict,
    summary,
    strengths: strengths.slice(0, 4),
    issues: issues.slice(0, 5),
    missingKeywords,
    quickWins: quickWins.slice(0, 4),
    wordCount,
    detectedRole: targetRole || '',
    targetCountry,
    provider: 'deterministic'
  };
}

export async function evaluateCvAts({ rawText = '', pdfBase64 = '', targetRole = '', targetCountry = 'PE', needsMultimodal = false, llmConfig = {}, runtimeConfig }) {
  const baseline = buildDeterministicAtsEvaluation({ rawText, targetRole, targetCountry, needsMultimodal });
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
      score: Math.max(15, Math.min(98, Math.round(Number(p.score)))),
      verdict: ['Crítico', 'Mejorable', 'Competitivo'].includes(p.verdict) ? p.verdict : baseline.verdict,
      summary: String(p.summary || baseline.summary).trim().slice(0, 360),
      strengths: sanitizeList(p.strengths, 4).length ? sanitizeList(p.strengths, 4) : baseline.strengths,
      issues: sanitizeList(p.issues, 5).length ? sanitizeList(p.issues, 5) : baseline.issues,
      missingKeywords: sanitizeList(p.missingKeywords, 6).length ? sanitizeList(p.missingKeywords, 6) : baseline.missingKeywords,
      quickWins: sanitizeList(p.quickWins, 4).length ? sanitizeList(p.quickWins, 4) : baseline.quickWins,
      wordCount: baseline.wordCount,
      detectedRole: targetRole || '',
      targetCountry,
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
