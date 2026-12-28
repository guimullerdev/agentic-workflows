import { RAW_ALLOWED } from './events';

// Modulo 11 check digits. charCode - 48 also covers the alphanumeric CNPJ.
function validDigits(raw: string, size: number, maxWeight: number): boolean {
  const s = raw.replace(/[.\-/]/g, '').toUpperCase();
  if (s.length !== size || /^(.)\1+$/.test(s)) return false;
  for (let n = size - 2; n < size; n++) {
    let sum = 0;
    for (let i = n - 1, w = 2; i >= 0; i--, w = w === maxWeight ? 2 : w + 1) sum += (s.charCodeAt(i) - 48) * w;
    const digit = sum % 11 < 2 ? 0 : 11 - (sum % 11);
    if (digit !== s.charCodeAt(n) - 48) return false;
  }
  return true;
}

// Bare digits are masked only with valid check digits, so order numbers and phones are not taken for a CPF.
const RULES: Array<[RegExp, (m: string) => string]> = [
  [/[^\s@/?&=:]+(?:@|%40)[^\s@/?&=]+\.[a-z]{2,}/gi, () => '[email]'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, () => '[cpf]'],
  [/\b[0-9a-z]{2}\.[0-9a-z]{3}\.[0-9a-z]{3}(?:\/|%2F)[0-9a-z]{4}-\d{2}\b/gi, () => '[cnpj]'],
  [/\b\d{11}\b/g, (m) => (validDigits(m, 11, 11) ? '[cpf]' : m)],
  [/\b[0-9a-z]{12}\d{2}\b/gi, (m) => (validDigits(m, 14, 9) ? '[cnpj]' : m)],
  [/([?&#](?:token|access_token|code|password|senha|session)=)[^&#\s]+/gi, (m) => m.slice(0, m.indexOf('=') + 1) + '[secret]'],
];

export function scrubText(text: string): string {
  return RULES.reduce((s, [re, fn]) => s.replace(re, (m) => fn(m)), text);
}

export function scrub<T>(value: T, path = ''): T {
  if (typeof value === 'string') return (RAW_ALLOWED[path] ? value : scrubText(value)) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => scrub(v, path)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    Object.keys(value).forEach((k) => {
      out[k] = scrub((value as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
    });
    return out as T;
  }
  return value;
}
