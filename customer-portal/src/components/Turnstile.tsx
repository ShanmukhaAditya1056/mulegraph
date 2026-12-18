import { useEffect, useRef } from 'react';

/** The public Turnstile site key. The default is Cloudflare's published test key, which always passes. */
export const SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '1x00000000000000000000AA';
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi { render: (el: HTMLElement, o: Record<string, unknown>) => string; remove: (id: string) => void }
declare global { interface Window { turnstile?: TurnstileApi } }

let loading: Promise<void> | null = null;
const load = () => (loading ??= new Promise<void>((resolve, reject) => {
  if (window.turnstile) return resolve();
  const s = document.createElement('script');
  s.src = SRC; s.async = true; s.onload = () => resolve(); s.onerror = () => { loading = null; reject(new Error('captcha script')); };
  document.head.appendChild(s);
}));

/** The captcha box. `onToken(null)` means the token expired or the widget failed; the form must not submit then. */
export default function Turnstile({ onToken, resetKey = 0 }: { onToken: (t: string | null) => void; resetKey?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id: string | undefined;
    let gone = false;
    load().then(() => {
      if (gone || !box.current || !window.turnstile) return;
      id = window.turnstile.render(box.current, {
        sitekey: SITE_KEY, callback: (t: string) => onToken(t),
        'expired-callback': () => onToken(null), 'error-callback': () => onToken(null),
      });
    }).catch(() => onToken(null));
    return () => { gone = true; if (id && window.turnstile) window.turnstile.remove(id); };
  }, [onToken, resetKey]);
  return <div ref={box} data-testid="captcha" />;
}
