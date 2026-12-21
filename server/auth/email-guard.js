const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'yopmail.gq',
  '10minutemail.com',
  '10minutemail.net',
  '10minmail.com',
  'guerrillamail.com',
  'guerrillamail.org',
  'guerrillamail.net',
  'guerrillamail.de',
  'grr.la',
  'sharklasers.com',
  'temp-mail.org',
  'tempmail.com',
  'tempmail.plus',
  'tempmailo.com',
  'tempail.com',
  'mail-temp.com',
  'mytemp.email',
  'trashmail.com',
  'trashmail.net',
  'getnada.com',
  'dispostable.com',
  'discard.email',
  'maildrop.cc',
  'mailnesia.com',
  'mohmal.com',
  'moakt.com',
  'fakeinbox.com',
  'emailondeck.com',
  'throwawaymail.com',
  'burnermail.io',
  'inboxkitten.com',
  'tmailor.com',
  'mintemail.com',
  'spamgourmet.com',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'domain.com',
  'email.com',
  'localhost',
  'localdomain'
]);

const RESERVED_TLDS = new Set([
  'example',
  'test',
  'invalid',
  'localhost',
  'local',
  'arpa',
  'internal'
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
  if (DISPOSABLE_DOMAINS.has(domain)) return true;
  const lastDot = domain.lastIndexOf('.');
  if (lastDot > 0) {
    const tld = domain.slice(lastDot + 1);
    if (RESERVED_TLDS.has(tld)) return true;
  }
  return false;
}
