/** Romanian numbers become +40 and nine national digits. No spaces. */
export function normalizeRomanianPhone(input: string): string | null {
  const compact = input.trim().replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(compact)) {
    return null;
  }
  let digits = compact.startsWith("+") ? compact.slice(1) : compact;
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  // +40 0 722… is a common extra zero.
  if (digits.startsWith("400") && digits.length === 12) {
    digits = `40${digits.slice(3)}`;
  } else if (digits.startsWith("0") && digits.length === 10) {
    digits = `40${digits.slice(1)}`;
  } else if (/^[237]\d{8}$/.test(digits)) {
    digits = `40${digits}`;
  }
  const national = digits.startsWith("40") ? digits.slice(2) : "";
  if (!/^[237]\d{8}$/.test(national)) {
    return null;
  }
  return `+40${national}`;
}
