import { MESSAGES } from '../constants/messages.es.js';

export function stripJobBoilerplate(rawText) {
  let text = String(rawText || '');
  text = text
    .replace(/el contenido de este aviso es propiedad del anunciante[\s\S]{0,400}/gi, ' ')
    .replace(/(compartir aviso|denunciar aviso|postularme ahora|ver oferta completa|inicia sesi[oó]n para postular)/gi, ' ')
    .replace(/beneficios\s+de\s+ley\s+desde\s+el\s+primer\s+d[ií]a/gi, 'beneficios de ley')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

export function buildDistilledJobSpec(job = {}) {
  const cleaned = stripJobBoilerplate(job?.description || '');
  const sentences = cleaned.split(/(?<=[.!?])\s+|\s*•\s*|\s*-\s+/);
  const kept = [];
  for (const part of sentences) {
    const line = part.trim();
    if (!line || line.length < 4) continue;
    if (/^(requerimientos|funciones|beneficios|competencias|ubicaci[oó]n)$/i.test(line)) continue;
    kept.push(line);
    if (kept.join(' ').length >= 1600) break;
  }
  const distilled = kept.join(' ').slice(0, 1600) || cleaned.slice(0, 1600);
  return {
    title: String(job?.title || '').slice(0, 140),
    company: String(job?.company || '').slice(0, 100),
    distilledDescription: distilled
  };
}

export function buildCompactPromptsInput(profile = {}, prefs = {}, normalizedJob = {}, llmConfig = {}) {
  const p = profile || {};
  const pf = prefs || {};
  const job = normalizedJob || {};
  const cfg = llmConfig || {};

  const compactProfile = {
    nombre: p.fullName || '',
    correo: p.email || '',
    telefono: p.phone || '',
    ubicacion: pf.district || p.district || p.location || '',
    titular: p.headline || '',
    aniosExperiencia: p.yearsExperience ?? null,
    habilidades: (p.skills || []).slice(0, 25),
    certificaciones: (p.certifications || []).slice(0, 12),
    datosClave: (p.keyFacts || []).slice(0, 8),
    idiomas: p.languages || [],
    resumen: p.summary || '',
    experienciaReciente: p.recentExperience || '',
    educacion: p.education || '',
    pretensionSalarialPen: pf.expectedSalaryPen || null,
    disponibilidad: pf.availability || MESSAGES.profile.defaultAvailability,
    licenciaConducir: pf.driverLicense || p.driverLicense || null,
    datosAprendidos: (pf.learnedFacts || []).slice(-12)
  };

  const compactJob = {
    titulo: String(job.title || '').slice(0, 140),
    empresa: String(job.company || '').slice(0, 100),
    descripcion: String(job.description || '').slice(0, cfg.maxInputCharsJob || 2200)
  };

  return { compactProfile, compactJob };
}
