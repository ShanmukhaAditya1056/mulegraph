// Node port of the formatters in mobile/lib/widgets/mg_ui.dart, so expected strings are computed
// the way the app computes them. Dates are rendered in the device's time zone (set tz() first).
let zone = 'UTC';
/** The IANA zone the device shows times in (from `getprop persist.sys.timezone`). */
export const tz = (z) => { if (z) zone = z; return zone; };

const fixed = (x, n) => x.toFixed(n);
export function formatRupees(v) {
  v = Number(v);
  const trim = (x) => (x >= 100 ? fixed(x, 0) : fixed(x, 1).replace(/\.0$/, ''));
  if (v >= 1e7) return `₹${trim(v / 1e7)} Cr`;
  if (v >= 1e5) return `₹${trim(v / 1e5)} L`;
  if (v >= 1e3) return `₹${trim(v / 1e3)} K`;
  return `₹${fixed(v, 0)}`;
}
export const formatCount = (n) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const passThroughPercent = (received, sent) => (received <= 0 ? 0 : Math.round((sent / received) * 100));
export const tierLabel = (t) => ({ high: 'High risk', medium: 'Medium risk' })[t] ?? 'Low risk';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Wall-clock parts of an instant in the device zone. */
function parts(iso) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: p.hour, mi: p.minute };
}
export const shortDate = (iso) => { const p = parts(iso); return `${p.d} ${MONTHS[p.mo - 1]}`; };
export const longDate = (iso) => { const p = parts(iso); return `${p.d} ${MONTHS[p.mo - 1]} ${p.y}`; };
export const clockTime = (iso) => { const p = parts(iso); return `${p.h}:${p.mi}`; };
export const dateTimeLabel = (iso) => `${longDate(iso)}, ${clockTime(iso)}`;
/** Day key used to group rows by local day. */
export const dayKey = (iso) => { const p = parts(iso); return `${p.y}-${p.mo}-${p.d}`; };

/** relativeTime() as of `now` (ms); the seed's payments are weeks old, so this is the short date. */
export function relativeTime(iso, now = Date.now()) {
  const mins = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? 'Yesterday' : `${days} days ago`;
  return shortDate(iso);
}

export function formatMinutes(m) {
  if (m < 1) { const s = Math.round(m * 60); return `${s} second${s === 1 ? '' : 's'}`; }
  if (m < 60) { const r = Math.round(m); return `${r} minute${r === 1 ? '' : 's'}`; }
  const h = fixed(m / 60, 1).replace(/\.0$/, '');
  return `${h} hour${h === '1' ? '' : 's'}`;
}

// Lists and sheets show a masked UPI ID (api/src/lib/mask.ts).
export const maskUpi = (upi) => `${upi.slice(0, 2)}****${upi.slice(upi.indexOf('@'))}`;
