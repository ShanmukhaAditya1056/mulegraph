/**
 * Cloudflare Turnstile check. The secret comes from TURNSTILE_SECRET and is never in the repo.
 * Without a secret, production refuses every report (fail closed); other environments use Cloudflare's
 * published "always passes" test secret, which pairs with the test site key 1x00000000000000000000AA.
 */
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TEST_SECRET = '1x0000000000000000000000000000000AA';

export type CaptchaResult = 'ok' | 'failed' | 'unavailable';

export const verifyCaptcha = async (token: string, ip?: string): Promise<CaptchaResult> => {
  const secret = process.env.TURNSTILE_SECRET || (process.env.NODE_ENV === 'production' ? '' : TEST_SECRET);
  if (!secret) return 'unavailable';
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);
    const res = await fetch(VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return 'unavailable';
    return (await res.json() as { success?: boolean }).success ? 'ok' : 'failed';
  } catch {
    return 'unavailable';
  }
};
