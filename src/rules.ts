import type { Matter, TimeEntry } from './model.js';

export const DEFAULT_RATES = Object.freeze({ Partner: 40000, Associate: 25000, Paralegal: 12000 });
export type Role = keyof typeof DEFAULT_RATES;

export function fields(value: unknown, allowed: readonly string[]): void {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an input object');
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`Field cannot be set: ${key}`);
  }
}

export function text(value: string, label: string, max = Infinity): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`);
  const result = value.trim();
  if ([...result].length > max) throw new Error(`${label} must be at most ${max} characters`);
  return result;
}

export function integer(value: number, label: string, min = 0, max = Number.MAX_SAFE_INTEGER): void {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be a whole number between ${min} and ${max}`);
  }
}

export function parseDate(value: string): { year: string } {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Date must use YYYY-MM-DD');
  const year = Number(value.slice(0, 4)), month = Number(value.slice(5, 7)), day = Number(value.slice(8, 10));
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error('Date must be a real calendar date in years 0001 through 9999');
  }
  return { year: value.slice(0, 4) };
}

export interface PricedLine {
  readonly entry: TimeEntry;
  readonly billedTenths: number;
  readonly rateCents: number;
  readonly amountCents: bigint;
}

export interface Pricing {
  readonly matter: Matter;
  readonly lines: readonly PricedLine[];
  readonly subtotalCents: bigint;
  readonly discountCents: bigint;
  readonly totalCents: bigint;
}

export function divHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || numerator < 0n || denominator <= 0n) {
    throw new Error('Rounding requires a nonnegative bigint numerator and a positive bigint denominator');
  }
  return (numerator + denominator / 2n) / denominator;
}

export function billableTenths(minutes: number): number {
  integer(minutes, 'Minutes', 1, 1440);
  return Math.ceil(minutes / 6);
}

export function lineCents(tenths: number, rateCents: number): bigint {
  integer(tenths, 'Billable tenths');
  integer(rateCents, 'Rate cents');
  return divHalfUp(BigInt(rateCents) * BigInt(tenths), 10n);
}

export function discountCents(subtotalCents: bigint, percent: number): bigint {
  if (typeof subtotalCents !== 'bigint' || subtotalCents < 0n) throw new Error('Subtotal cents must be a nonnegative bigint');
  integer(percent, 'Discount percent', 0, 100);
  return divHalfUp(subtotalCents * BigInt(percent), 100n);
}

export function priceInvoice(matter: Matter, entries: readonly TimeEntry[], discountPercent: number): Pricing {
  const lines = Object.freeze(entries.map(entry => {
    const billedTenths = matter.billingType === 'hourly' ? billableTenths(entry.minutes) : 0;
    const rateCents = matter.billingType === 'hourly' ? matter.rateCents[entry.role] : 0;
    return Object.freeze({ entry, billedTenths, rateCents, amountCents: lineCents(billedTenths, rateCents) });
  }));
  const subtotalCents = matter.billingType === 'flatFee'
    ? BigInt(matter.flatFeeCents!) : lines.reduce((sum, line) => sum + line.amountCents, 0n);
  const discount = discountCents(subtotalCents, discountPercent), totalCents = subtotalCents - discount;
  return Object.freeze({ matter, lines, subtotalCents, discountCents: discount, totalCents });
}
