// Output hygiene for untrusted strings: spreadsheet formula escaping, HTML escaping,
// secret-looking field/value redaction and evidence path normalisation.

const SENSITIVE_KEY = /pass(word|wd)?$|password|passwd|token|secret|credential|api[-_]?key|private[-_]?key|cookie|session[-_]?id/i;

export function isSensitiveKey(key) {
  return SENSITIVE_KEY.test(String(key));
}

// Bearer tokens, JWTs and "password=..." style pairs inside free text.
const SECRET_PATTERNS = [
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[REDACTED-JWT]'],
  [/\b(password|passwd|pwd|token|secret|api[-_]?key)(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi, '$1$2[REDACTED]'],
];

export function redact(value) {
  if (value === null || value === undefined) return value;
  let s = String(value);
  for (const [re, rep] of SECRET_PATTERNS) s = s.replace(re, rep);
  return s;
}

/** Remove sensitive keys recursively (used for environment blocks). */
export function stripSensitive(obj) {
  if (Array.isArray(obj)) return obj.map(stripSensitive);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (isSensitiveKey(k)) continue;
      out[k] = stripSensitive(v);
    }
    return out;
  }
  return typeof obj === 'string' ? redact(obj) : obj;
}

/** Text for a spreadsheet cell: never evaluated as a formula by Excel, LibreOffice or Sheets. */
export function cellText(value) {
  if (value === null || value === undefined) return '';
  const s = redact(Array.isArray(value) ? value.join('\n') : String(value));
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return redact(String(value))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Evidence is shown as a relative reference only; absolute or escaping paths are reduced to their last segment. */
export function evidenceRef(p) {
  const s = String(p).replace(/\\/g, '/');
  const parts = s.split('/').filter((x) => x && x !== '.');
  if (/^[a-z]+:/i.test(s) || s.startsWith('/') || parts.includes('..')) return parts.at(-1) ?? '';
  return parts.join('/');
}
