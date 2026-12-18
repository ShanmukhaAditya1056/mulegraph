import crypto from 'crypto';

/** Screenshots and PDFs a customer attaches to a report. Encrypted at rest with AES-256-GCM. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 3;

export type Mime = 'image/png' | 'image/jpeg' | 'application/pdf';

/** The type from the file's first bytes. The browser's claim is ignored: a renamed program is not a picture. */
export const sniff = (b: Buffer): Mime | null => {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
};

const key = (): Buffer => {
  const raw = process.env.EVIDENCE_KEY;
  if (raw) {
    const k = Buffer.from(raw, 'hex');
    if (k.length !== 32) throw new Error('EVIDENCE_KEY must be 64 hex characters (32 bytes)');
    return k;
  }
  if (process.env.NODE_ENV === 'production') throw new Error('EVIDENCE_KEY is not set');
  return crypto.createHash('sha256').update('mulegraph-dev-evidence-key').digest(); // development and tests only
};

export const encrypt = (plain: Buffer) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(plain), c.final()]);
  return { iv, data, authTag: c.getAuthTag(), sha256: crypto.createHash('sha256').update(plain).digest('hex') };
};

export const decrypt = (data: Buffer, iv: Buffer, authTag: Buffer): Buffer => {
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(authTag);
  return Buffer.concat([d.update(data), d.final()]);
};

/** A file name that is safe to show and to put in a header. */
export const safeName = (raw: string): string => raw.replace(/[^\w.\- ]+/g, '_').replace(/^\.+/, '').slice(0, 100) || 'evidence';
