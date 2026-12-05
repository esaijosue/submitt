const FALLBACK_PUBLIC_ORIGIN = 'https://submittcv.com';

function isLoopbackHost(host) {
  const clean = String(host || '').toLowerCase().trim();
  return (
    clean.startsWith('localhost') ||
    clean.startsWith('127.0.0.1') ||
    clean.startsWith('0.0.0.0') ||
    clean.startsWith('[::1]')
  );
}

function normalizeOrigin(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    if (isLoopbackHost(parsed.host)) return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function resolveEmailPublicOrigin(config) {
  return (
    normalizeOrigin(config?.email?.publicOrigin) ||
    normalizeOrigin(config?.appUrl) ||
    FALLBACK_PUBLIC_ORIGIN
  );
}

export function resolvePreviewOrigin(req, config) {
  const fwdHost = String(req?.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
  const host = String(req?.headers?.host || '').split(',')[0].trim();
  const candidateHost = fwdHost || host;

  if (candidateHost && !isLoopbackHost(candidateHost)) {
    const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
    return `${proto === 'http' ? 'http' : 'https'}://${candidateHost}`;
  }

  const envOrigin = normalizeOrigin(config?.email?.publicOrigin) || normalizeOrigin(config?.appUrl);
  if (envOrigin) return envOrigin;

  if (candidateHost) {
    const proto = String(req?.headers?.['x-forwarded-proto'] || 'http').split(',')[0].trim();
    return `${proto === 'https' ? 'https' : 'http'}://${candidateHost}`;
  }

  return FALLBACK_PUBLIC_ORIGIN;
}
