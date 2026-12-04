import { MESSAGES } from '../constants/messages.es.js';

const SKILL_DICTIONARY = [
  'excel', 'power bi', 'sql', 'python', 'javascript', 'typescript', 'react', 'node',
  'sap', 'erp', 'contabilidad', 'ventas', 'logistica', 'almacen', 'marketing', 'ingles',
  'autocad', 'photoshop', 'figma', 'scrum', 'java', 'php', 'laravel', 'flutter'
];

export const SALARY_OR_YEARS_RE = /(sueldo|salario|pretensi[oó]n|remuneraci[oó]n|expectativa|a[ñn]os.*experiencia|tiempo.*experiencia)/i;
const UNREADABLE_LABEL_RE = /^pregunta(\s*\d+)?$/i;
const AGENT_STATUSES = ['continue', 'ready_to_submit', 'ask_user', 'blocked', 'skip', 'done'];
const AGENT_OPS = ['click', 'type', 'select', 'scroll', 'key', 'wait'];

export function parseCvHeuristic(rawText) {
  const hCopy = MESSAGES.llm.heuristic;
  const text = String(rawText || '');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const emailMatch = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = text.match(/(?:\+?51\s*)?(9\d{2}[\s-]?\d{3}[\s-]?\d{3})/);
  const yearsMatch = text.match(/(\d{1,2})\s*\+?\s*a[ñn]os\s+de\s+experiencia/i);

  const lower = text.toLowerCase();
  const skills = SKILL_DICTIONARY.filter((skill) => {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9+.#])${escaped}(?:$|[^a-z0-9+.#])`, 'i').test(lower);
  });
  const nameCandidate = lines[0] && lines[0].length <= 60 && !lines[0].includes('@') ? lines[0] : '';

  return {
    fullName: nameCandidate,
    email: emailMatch ? emailMatch[0] : '',
    phone: phoneMatch ? phoneMatch[1].replace(/[^\d]/g, '') : '',
    location: lower.includes('lima') ? hCopy.limaLocation : (lower.includes('arequipa') ? hCopy.arequipaLocation : ''),
    headline: lines[1] ? lines[1].slice(0, 90) : '',
    yearsExperience: yearsMatch ? Number(yearsMatch[1]) : null,
    skills,
    languages: lower.includes('ingles') || lower.includes('inglés')
      ? [hCopy.nativeSpanish, hCopy.englishLang]
      : [hCopy.nativeSpanish],
    summary: lines.slice(0, 6).join(' ').slice(0, 420),
    education: '',
    recentExperience: lines.slice(2, 10).join(' | ').slice(0, 500)
  };
}

export function parseIntegerDigitsPreservingDecimals(rawText) {
  const cleaned = String(rawText || '').trim().replace(/^s\/\.?\s*/i, '');
  const match = cleaned.match(/\d[\d.,\s]*/);
  if (!match) return '';
  const token = match[0].replace(/\s+/g, '');
  const groupedMatch = token.match(/^(\d{1,3}(?:[.,]\d{3})+)(?:[.,](\d{1,2}))?$/);
  if (groupedMatch) {
    const intPart = groupedMatch[1].replace(/[^\d]/g, '');
    const decPart = groupedMatch[2] || '';
    const num = decPart ? Math.round(Number(`${intPart}.${decPart}`)) : Number(intPart);
    return Number.isFinite(num) ? String(num) : intPart;
  }
  const decimalMatch = token.match(/^(\d+)[.,](\d{1,2})$/);
  if (decimalMatch) {
    const num = Math.round(Number(`${decimalMatch[1]}.${decimalMatch[2]}`));
    return Number.isFinite(num) ? String(num) : decimalMatch[1];
  }
  return token.replace(/[^\d]/g, '');
}

export function sanitizeNumericFieldValue(field, value) {
  if (value === null || value === undefined) return value;
  const raw = String(value).trim();
  if (!raw) return raw;
  const isStrictNumericField =
    field?.type === 'number' ||
    (field?.type === 'text' && SALARY_OR_YEARS_RE.test(`${field?.label || ''} ${field?.placeholder || ''}`));
  if (!isStrictNumericField) return value;
  const digits = parseIntegerDigitsPreservingDecimals(raw);
  return digits || raw;
}

export function buildSalaryTip(prefs, fields) {
  const gross = Number(prefs?.expectedSalaryPen || 0);
  const asksSalary = (fields || []).some((f) =>
    /(sueldo|salario|pretensi[oó]n|remuneraci[oó]n)/i.test(`${f.label || ''} ${f.placeholder || ''}`)
  );
  if (!gross || !asksSalary) return null;
  const netApprox = Math.round(gross * 0.87);
  return MESSAGES.llm.heuristic.salaryTipApprox(gross, netApprox);
}

function isUnreadableFieldLabel(label) {
  const clean = String(label || '').trim();
  return !clean || clean.length < 3 || UNREADABLE_LABEL_RE.test(clean);
}

function classifyFieldAnswer(field, profile, prefs, job) {
  const hCopy = MESSAGES.llm.heuristic;
  if (isUnreadableFieldLabel(field.label)) {
    return { value: null, needsUserInput: true, reason: hCopy.unreadableQuestionReason };
  }
  const label = `${field.label || ''} ${field.placeholder || ''}`.toLowerCase();

  if (/(sueldo|salario|pretensi[oó]n|remuneraci[oó]n|expectativa)/.test(label)) {
    if (prefs.expectedSalaryPen) {
      return {
        value: sanitizeNumericFieldValue(field, String(prefs.expectedSalaryPen)),
        needsUserInput: false,
        reason: hCopy.defaultSalaryReason
      };
    }
    return { value: null, needsUserInput: true, reason: hCopy.missingDataReason };
  }

  if (/(tel[eé]fono|celular|whatsapp|m[oó]vil)/.test(label)) {
    const value = profile.phone || null;
    return { value, needsUserInput: !value, reason: value ? hCopy.phoneFoundReason : hCopy.phoneMissingReason };
  }

  if (/(correo|email|e-mail)/.test(label)) {
    const value = profile.email || null;
    return { value, needsUserInput: !value, reason: value ? hCopy.emailFoundReason : hCopy.emailMissingReason };
  }

  if (/(distrito|ciudad|reside|vives|ubicaci[oó]n|direcci[oó]n)/.test(label)) {
    const value = prefs.district || profile.location || null;
    return { value, needsUserInput: !value, reason: value ? hCopy.locationFoundReason : hCopy.locationMissingReason };
  }

  if (/(disponibilidad|inmediata|cu[aá]ndo puedes|incorporaci[oó]n)/.test(label)) {
    return { value: prefs.availability || MESSAGES.profile.defaultAvailability, needsUserInput: false, reason: hCopy.availabilityConfiguredReason };
  }

  if (/(licencia|brevete|conducir)/.test(label)) {
    return prefs.driverLicense
      ? { value: prefs.driverLicense, needsUserInput: false, reason: hCopy.licenseConfiguredReason }
      : { value: null, needsUserInput: true, reason: hCopy.licenseMissingReason };
  }

  if (/(a[ñn]os.*experiencia|tiempo.*experiencia)/.test(label)) {
    if (profile.yearsExperience !== null && profile.yearsExperience !== undefined) {
      return { value: String(profile.yearsExperience), needsUserInput: false, reason: hCopy.experienceFoundReason };
    }
    return { value: null, needsUserInput: true, reason: hCopy.experienceMissingReason };
  }

  if (field.type === 'select' || field.type === 'radio') {
    const opts = field.options || [];
    if (/(per[uú]|lima|disponib|mayor de edad|acepto|s[ií])/.test(label)) {
      const yesOpt = opts.find((o) => /^s[ií]\b/i.test(o.label));
      if (yesOpt) {
        return { value: yesOpt.value, needsUserInput: false, reason: hCopy.affirmativeOptionReason };
      }
    }
    if (opts.length) {
      return { value: null, needsUserInput: true, reason: hCopy.selectExactOptionReason };
    }
  }

  if (field.type === 'textarea' || field.type === 'text') {
    const skillsTxt = (profile.skills || []).slice(0, 4).join(', ');
    const expTxt = profile.yearsExperience
      ? hCopy.yearsExperienceText(profile.yearsExperience)
      : hCopy.practicalExperienceText;
    return {
      value: hCopy.summaryAnswer(expTxt, skillsTxt, job.title),
      needsUserInput: false,
      reason: hCopy.summaryDraftReason
    };
  }

  return { value: null, needsUserInput: true, reason: hCopy.missingDataReason };
}

export function answerFormHeuristic(profile, prefs, job, fields) {
  const jobText = `${job.title || ''} ${job.description || ''}`.toLowerCase();
  const profileSkills = (profile.skills || []).map((s) => String(s));
  const matched = profileSkills.filter((s) => jobText.includes(s.toLowerCase()));

  const tokensInJob = jobText.split(/[^a-záéíóúñ0-9]+/i).filter((w) => w.length > 4);
  const uniqueJobWords = [...new Set(tokensInJob)].slice(0, 25);
  const profileCorpus = JSON.stringify(profile).toLowerCase();
  const wordHits = uniqueJobWords.filter((w) => profileCorpus.includes(w));

  const baseScore = profileSkills.length > 0
    ? Math.round(45 + (matched.length / Math.max(1, Math.min(profileSkills.length, 5))) * 35 + (wordHits.length / Math.max(1, uniqueJobWords.length)) * 20)
    : Math.round(45 + (wordHits.length / Math.max(1, uniqueJobWords.length)) * 45);
  const matchScore = Math.max(20, Math.min(96, baseScore));

  const answers = (fields || []).map((field) => ({
    fieldId: field.id,
    label: field.label,
    ...classifyFieldAnswer(field, profile, prefs, job)
  }));

  return {
    matchScore,
    matchedKeywords: matched.slice(0, 6),
    missingRequirements: [],
    salaryTip: buildSalaryTip(prefs, fields),
    answers
  };
}

export function normalizeParsedProfile(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const uniqueList = (arr, limit) => (
    Array.isArray(arr)
      ? [...new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, limit)
      : []
  );
  return {
    fullName: String(data.fullName || '').slice(0, 140),
    email: String(data.email || '').slice(0, 140),
    phone: String(data.phone || '').slice(0, 40),
    location: String(data.location || '').slice(0, 120),
    district: String(data.district || '').slice(0, 120),
    driverLicense: data.driverLicense ? String(data.driverLicense).trim().slice(0, 40) : null,
    headline: String(data.headline || '').slice(0, 160),
    yearsExperience: Number.isFinite(Number(data.yearsExperience)) ? Number(data.yearsExperience) : null,
    skills: uniqueList(data.skills, 35),
    certifications: uniqueList(data.certifications, 20),
    languages: uniqueList(data.languages, 8),
    keyFacts: uniqueList(data.keyFacts, 10),
    summary: String(data.summary || '').slice(0, 420),
    education: String(data.education || '').slice(0, 420),
    recentExperience: String(data.recentExperience || '').slice(0, 650)
  };
}

function buildMatchMetadata(data, profile = {}, job = {}) {
  const score = Number(data?.matchScore);
  const matchScore = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 50;
  let matchedKeywords = Array.isArray(data?.matchedKeywords)
    ? data.matchedKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
    : [];
  if (matchedKeywords.length === 0 && Array.isArray(profile?.skills)) {
    const jobText = `${job?.title || ''} ${job?.description || ''}`.toLowerCase();
    matchedKeywords = profile.skills.filter((s) => jobText.includes(String(s).toLowerCase())).slice(0, 6);
  }
  const missingRequirements = Array.isArray(data?.missingRequirements)
    ? data.missingRequirements.map(String)
    : [];
  return { matchScore, matchedKeywords, missingRequirements };
}

export function normalizePrepareResult(raw, fields, profile = {}, prefs = {}, job = {}) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const fieldMap = new Map((fields || []).map((f) => [f.id, f]));
  const meta = buildMatchMetadata(data, profile, job);
  const answers = Array.isArray(data.answers)
    ? data.answers
        .filter((a) => a && typeof a === 'object')
        .map((a) => {
        const targetField = fieldMap.get(a.fieldId);
        const resolvedLabel = a.label || targetField?.label || '';
        if (isUnreadableFieldLabel(resolvedLabel)) {
          return {
            fieldId: String(a.fieldId || ''),
            label: resolvedLabel,
            value: null,
            needsUserInput: true,
            reason: MESSAGES.llm.heuristic.unreadableQuestionReason
          };
        }
        const normalizedValue = sanitizeNumericFieldValue(targetField, a.value ?? null);
        return {
          fieldId: String(a.fieldId || ''),
          label: resolvedLabel,
          value: normalizedValue,
          needsUserInput: Boolean(a.needsUserInput || normalizedValue === null || normalizedValue === ''),
          reason: String(a.reason || '')
        };
      })
    : [];

  return {
    ...meta,
    salaryTip: buildSalaryTip(prefs, fields),
    answers
  };
}

export function normalizeVisionResult(raw, elements = [], profile = {}, prefs = {}, job = {}) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const elementMap = new Map((elements || []).map((e) => [Number(e.idx), e]));
  const meta = buildMatchMetadata(data, profile, job);
  const allowedActions = ['fill_and_submit', 'click_apply', 'click_next', 'need_user_input', 'already_applied', 'closed', 'done'];
  const pageAction = allowedActions.includes(data.pageAction) ? data.pageAction : 'need_user_input';

  const fillActions = Array.isArray(data.fillActions)
    ? data.fillActions
        .filter((a) => {
          if (!a || typeof a !== 'object') return false;
          if (a.idx === null || a.idx === undefined || a.idx === '') return false;
          const idx = Number(a.idx);
          return Number.isInteger(idx) && elementMap.has(idx);
        })
        .map((a) => {
          const idx = Number(a.idx);
          const el = elementMap.get(idx);
          const question = String(a.question || data.questionSummary || el?.placeholder || el?.text || '').trim().slice(0, 220);
          const syntheticField = { type: el?.type || 'text', label: question, placeholder: el?.placeholder || '' };
          const normalizedValue = sanitizeNumericFieldValue(syntheticField, a.value ?? null);
          return {
            idx,
            question,
            value: normalizedValue,
            needsUserInput: Boolean(a.needsUserInput || normalizedValue === null || normalizedValue === ''),
            reason: String(a.reason || '').slice(0, 180)
          };
        })
    : [];

  const rawClick = (data.clickIdx !== null && data.clickIdx !== undefined && data.clickIdx !== '')
    ? Number(data.clickIdx)
    : null;
  const clickIdx = Number.isInteger(rawClick) && elementMap.has(rawClick) ? rawClick : null;

  return {
    ...meta,
    pageAction,
    questionSummary: String(data.questionSummary || fillActions[0]?.question || '').trim().slice(0, 220),
    fillActions,
    clickIdx,
    notes: String(data.notes || '').slice(0, 240)
  };
}

export function normalizeAgentStepResult(raw, refs = {}, profile = {}, job = {}, opts = {}) {
  const data = raw && typeof raw === 'object' ? raw : {};
  let status = AGENT_STATUSES.includes(data.status) ? data.status : 'blocked';
  const rawJob = data.job && typeof data.job === 'object' ? data.job : {};
  const meta = buildMatchMetadata({
    matchScore: rawJob.matchScore ?? data.matchScore,
    matchedKeywords: rawJob.matchedKeywords ?? data.matchedKeywords,
    missingRequirements: rawJob.missingRequirements ?? data.missingRequirements
  }, profile, { ...job, ...rawJob });

  const cleanActions = Array.isArray(data.actions)
    ? data.actions
        .filter((a) => a && typeof a === 'object' && AGENT_OPS.includes(String(a.op || '').toLowerCase()))
        .slice(0, 6)
        .flatMap((a) => {
          const op = String(a.op).toLowerCase();
          if (op === 'scroll') return [{ op, direction: a.direction === 'up' ? 'up' : 'down' }];
          if (op === 'wait') return [{ op, ms: Math.min(2500, Math.max(200, Number(a.ms || 700))) }];
          if (op === 'key') return [{ op, key: ['Enter', 'Escape', 'Tab'].includes(a.key) ? a.key : 'Enter' }];

          if (a.ref === null || a.ref === undefined || a.ref === '') return [];
          const refKey = Number(a.ref);
          const refMeta = refs?.[refKey] || refs?.[String(refKey)];
          if (!Number.isInteger(refKey) || !refMeta) return [];

          if (op === 'type') {
            const labelHints = `${refMeta.name || ''} ${refMeta.placeholder || ''}`;
            const rawText = String(a.text ?? '').trim();
            const hasUnitQty = /^\d+(?:[.,]\d+)?\s*(?:años?|meses?|soles|pen|s\/)$/i.test(rawText);
            const sanitizedText = (SALARY_OR_YEARS_RE.test(labelHints) || hasUnitQty) && /\d/.test(rawText) && rawText.length <= 24
              ? (parseIntegerDigitsPreservingDecimals(rawText) || rawText)
              : String(a.text ?? '');
            return [{ op, ref: refKey, text: sanitizedText.slice(0, 900) }];
          }
          if (op === 'select') {
            return [{ op, ref: refKey, option: String(a.option ?? a.text ?? '').slice(0, 180) }];
          }
          return [{ op: 'click', ref: refKey }];
        })
        .slice(0, 6)
    : [];

  const qRaw = data.questionForUser && typeof data.questionForUser === 'object' ? data.questionForUser : null;
  if (status === 'continue' && cleanActions.length === 0 && qRaw?.question) {
    status = 'ask_user';
  }
  if (status === 'ready_to_submit' && (!opts.reviewBeforeSubmit || opts.userConfirmedSubmit)) {
    status = 'continue';
  }
  const terminalActions = ['done', 'blocked', 'skip'].includes(status) ? [] : cleanActions;
  const offeredRaw = Number(rawJob.offeredSalaryPen);

  return {
    status,
    uiStatus: String(data.uiStatus || '').trim().slice(0, 70),
    job: {
      title: String(rawJob.title || job?.title || '').slice(0, 140),
      company: String(rawJob.company || job?.company || '').slice(0, 100),
      offeredSalaryPen: Number.isFinite(offeredRaw) && offeredRaw > 0 ? Math.round(offeredRaw) : null,
      ...meta
    },
    thought: String(data.thought || '').slice(0, 320),
    actions: terminalActions,
    questionForUser: qRaw?.question
      ? {
          question: String(qRaw.question).slice(0, 220),
          reason: String(qRaw.reason || '').slice(0, 180),
          suggestedValue: String(qRaw.suggestedValue || '').slice(0, 300)
        }
      : null,
    blockedReason: String(data.blockedReason || '').slice(0, 220),
    skipReason: String(data.skipReason || '').slice(0, 220),
    doneSummary: String(data.doneSummary || '').slice(0, 240)
  };
}
