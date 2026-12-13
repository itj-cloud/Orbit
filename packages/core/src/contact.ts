/** US-first contact helpers. Phone numbers are stored in E.164 form, like +17135550100. */

export function normalizePhoneUS(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("+")) {
    const digits = trimmed.slice(1).replace(/[\s().-]/g, "");
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1") && /^[2-9]/.test(digits.slice(1))) return `+${digits}`;
  return null;
}

export function formatPhoneUS(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

export function isEmail(input: string): boolean {
  return input.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input);
}

/** Splits "77019, 77006 77005" into a clean, de-duplicated list. Returns null if any entry is not a 5-digit ZIP. */
export function parseZipList(input: string): string[] | null {
  const parts = input
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 500) return null;
  if (parts.some((p) => !/^\d{5}$/.test(p))) return null;
  return [...new Set(parts)];
}

/** Accepts http(s) addresses and bare domains; returns a full https address or null. */
export function normalizeWebsite(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}
