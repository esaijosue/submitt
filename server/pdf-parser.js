import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MESSAGES } from './constants/messages.es.js';

const execFileAsync = promisify(execFile);

export const MAX_PDF_BYTES = 5 * 1024 * 1024;

function getPdfToTextCandidates(configuredPath = process.env.PDFTOTEXT_PATH) {
  return [
    configuredPath,
    '/usr/bin/pdftotext',
    '/bin/pdftotext',
    'pdftotext'
  ].filter(Boolean);
}

export function stripPdfDataUrlPrefix(rawBase64) {
  return String(rawBase64 || '').replace(/^data:application\/pdf;base64,/, '');
}

export function normalizeWhitespace(input) {
  return String(input || '')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const RIGHT_ALIGNED_DATE_RE = /^(?:(?:ene|feb|mar|abr|may|jun|jul|ago|set|sep|oct|nov|dic)[a-z]*\.?\s*[-/. ]*)?(?:\d{1,2}\s*[-/. ]\s*)?(?:19|20)\d{2}\b|\b(?:actualidad|presente|vigente)\b/i;

export function analyzePdfLayout(rawStdout = '') {
  const raw = String(rawStdout || '').replace(/\r/g, '\n');
  const withoutTrailingBreaks = raw.replace(/\f+$/, '');
  const internalBreaks = (withoutTrailingBreaks.match(/\f/g) || []).length;
  const lines = withoutTrailingBreaks.split('\n');
  let multiColumnLines = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length < 18) continue;
    const chunks = trimmed.split(/[ ]{8,}/).map((c) => c.trim()).filter(Boolean);
    if (chunks.length < 2) continue;
    if (chunks.length >= 3) {
      multiColumnLines += 1;
      continue;
    }
    const rightChunk = chunks[1];
    // Ignorar encabezados limpios de una columna que solo alinean fechas a la derecha
    if (!RIGHT_ALIGNED_DATE_RE.test(rightChunk)) {
      multiColumnLines += 1;
    }
  }
  return {
    pageCount: Math.max(1, internalBreaks + 1),
    multiColumnLines
  };
}

/**
 * Extrae texto plano de un archivo PDF (base64) usando pdftotext local ($0 tokens).
 * Si el PDF es escaneado o pdftotext falla, devuelve texto vacío para habilitar lectura multimodal.
 */
export async function extractTextFromPdfBase64(pdfBase64, { maxBytes = MAX_PDF_BYTES, pdftotextPath = '' } = {}) {
  const cleanBase64 = stripPdfDataUrlPrefix(pdfBase64);
  const buffer = Buffer.from(cleanBase64, 'base64');

  if (!buffer.length || buffer.length > maxBytes) {
    throw new Error(MESSAGES.profile.pdfSizeInvalid);
  }

  const header = buffer.subarray(0, 5).toString('ascii');
  if (!header.startsWith('%PDF-')) {
    throw new Error(MESSAGES.profile.pdfHeaderInvalid);
  }

  const tmpFile = path.join(os.tmpdir(), `submitt-cv-${crypto.randomBytes(6).toString('hex')}.pdf`);
  await fsp.writeFile(tmpFile, buffer);

  try {
    for (const bin of getPdfToTextCandidates(pdftotextPath)) {
      try {
        const { stdout } = await execFileAsync(bin, ['-layout', '-enc', 'UTF-8', tmpFile, '-'], {
          timeout: 10000,
          maxBuffer: 2 * 1024 * 1024
        });
        const layout = analyzePdfLayout(stdout);
        const normalized = normalizeWhitespace(stdout);
        if (normalized.length >= 60) {
          return {
            text: normalized,
            rawLayoutText: String(stdout || '').replace(/\f/g, '\n').trim(),
            pageCount: layout.pageCount,
            multiColumnLines: layout.multiColumnLines,
            method: 'pdftotext',
            needsMultimodal: false,
            cleanBase64
          };
        }
      } catch {
        // Probar siguiente candidato
      }
    }

    return { text: '', rawLayoutText: '', pageCount: 1, multiColumnLines: 0, method: 'none', needsMultimodal: true, cleanBase64 };
  } finally {
    await fsp.unlink(tmpFile).catch(() => {});
  }
}
