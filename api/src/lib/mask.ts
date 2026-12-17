/** "ravi.k@okaxis" -> "ra****@okaxis". Lists, graphs and live events only ever show this form. */
export const maskUpi = <T extends string | null | undefined>(upi: T) => {
  if (!upi) return upi;
  const at = upi.lastIndexOf('@');
  return at < 0 ? `${upi.slice(0, 2)}****` : `${upi.slice(0, Math.min(2, at))}****${upi.slice(at)}`;
};

/** "Ravi Kumar" -> "R*** K***". */
export const maskName = <T extends string | null | undefined>(name: T) =>
  name ? name.split(/\s+/).filter(Boolean).map((w) => `${w[0]}***`).join(' ') : name;

/** A payment row with its UPI ID masked. */
export const maskPayment = <T extends { upi_id?: string | null }>(row: T): T => ({ ...row, upi_id: maskUpi(row.upi_id) });
