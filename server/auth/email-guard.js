const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  '10minutemail.com',
  '10minutemail.net',
  'guerrillamail.com',
  'guerrillamail.org',
  'sharklasers.com',
  'temp-mail.org',
  'tempmail.com',
  'tempmail.plus',
  'trashmail.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'mohmal.com',
  'fakeinbox.com',
  'emailondeck.com',
  'throwawaymail.com'
]);

export function canonicalizeEmail(rawEmail) {
  const normalized = String(rawEmail || '').trim().toLowerCase();
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx <= 0) return normalized;
  let local = normalized.slice(0, atIdx);
  let domain = normalized.slice(atIdx + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  const plusIdx = local.indexOf('+');
  if (plusIdx > 0) local = local.slice(0, plusIdx);
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

export function isDisposableEmail(rawEmail) {
  const normalized = String(rawEmail || '').trim().toLowerCase();
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx <= 0) return false;
  const domain = normalized.slice(atIdx + 1);
  return DISPOSABLE_DOMAINS.has(domain);
}
