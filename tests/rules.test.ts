import { describe, expect, test } from 'vitest';
import { billableTenths, discountCents, divHalfUp, lineCents, Matter, parseDate, priceInvoice, TimeEntry } from '../src/index.js';
import type { Role, TimeEntryInput } from '../src/index.js';

const entryInput: TimeEntryInput = {
  id: 'entry-1', matterId: 'matter-1', workerName: 'Alex Finch', role: 'Partner',
  date: '2026-11-28', minutes: 6, description: 'Review agreement',
};
const entry = (patch: Partial<TimeEntryInput> = {}) => new TimeEntry({ ...entryInput, ...patch });

describe('pure billing rules', () => {
  test.each([[1, 1], [6, 1], [7, 2], [60, 10], [61, 11], [1440, 240]])(
    '%i minutes bills %i tenths', (minutes, tenths) => expect(billableTenths(minutes)).toBe(tenths),
  );

  test.each([0, -1, 1.1, 1441, 6000, NaN, Infinity, -Infinity, '6', null, undefined])(
    'rejects invalid minutes %s at runtime', minutes => {
      expect(() => entry({ minutes: minutes as number })).toThrow('Minutes must be a whole number between 1 and 1440');
    },
  );

  test.each<[Role, bigint]>([['Partner', 4000n], ['Associate', 2500n], ['Paralegal', 1200n]])(
    '%s uses its default rate', (role, amount) => {
      const result = priceInvoice(new Matter({ id: 'matter-1', billingType: 'hourly' }), [entry({ role })], 0);
      expect(result.totalCents).toBe(amount);
    },
  );

  test('rounds each entry before adding, and applies matter-specific overrides', () => {
    const matter = new Matter({ id: 'matter-1', billingType: 'hourly', rateCents: { Partner: 10005 } });
    const result = priceInvoice(matter, [entry({ minutes: 1 }), entry({ id: 'entry-2', minutes: 1 })], 0);
    expect(result.lines.map(line => line.amountCents)).toEqual([1001n, 1001n]);
    expect(result.subtotalCents).toBe(2002n);
    expect(matter.rateCents.Associate).toBe(25000);
    expect(new Matter({ id: 'other', billingType: 'hourly' }).rateCents.Partner).toBe(40000);
  });

  test('handles fractional cents without unsafe number multiplication', () => {
    expect(lineCents(1, 10005)).toBe(1001n);
    expect(lineCents(240, Number.MAX_SAFE_INTEGER)).toBe(BigInt(Number.MAX_SAFE_INTEGER) * 24n);
  });

  test.each<[bigint, bigint, bigint]>([[0n, 10n, 0n], [1n, 2n, 1n], [3n, 2n, 2n], [1n, 3n, 0n], [2n, 3n, 1n]])(
    'rounds %s / %s half up to %s', (n, d, result) => expect(divHalfUp(n, d)).toBe(result),
  );

  test.each<[bigint, bigint]>([[-1n, 10n], [1n, 0n], [1n, -1n]])('rejects invalid division %s / %s', (n, d) => {
    expect(() => divHalfUp(n, d)).toThrow('Rounding requires');
  });

  test.each([0.07, 2.3, 0.075, -1, 101, NaN, Infinity, '50', null])('rejects discount %s', percent => {
    expect(() => discountCents(100n, percent as number)).toThrow('Discount percent');
  });

  test.each([-1n, 1, NaN, null])('rejects invalid subtotal %s even at zero discount', subtotal => {
    expect(() => discountCents(subtotal as bigint, 0)).toThrow('Subtotal cents');
  });

  test('rounds the discount first and gives the tie to the client', () => {
    const matter = new Matter({ id: 'matter-1', billingType: 'flatFee', flatFeeCents: 5 });
    const result = priceInvoice(matter, [], 50);
    expect(result.subtotalCents).toBe(5n);
    expect(result.discountCents).toBe(3n);
    expect(result.totalCents).toBe(2n);
    expect(result.discountCents + result.totalCents).toBe(result.subtotalCents);
    expect(priceInvoice(matter, [], 0).totalCents).toBe(5n);
    expect(priceInvoice(matter, [], 100).totalCents).toBe(0n);
  });

  test('flat-fee pricing ignores recorded hours and role rates', () => {
    const matter = new Matter({ id: 'matter-1', billingType: 'flatFee', flatFeeCents: 10000 });
    expect(priceInvoice(matter, [entry({ minutes: 1440 })], 10).totalCents).toBe(9000n);
    expect(priceInvoice(matter, [], 10).totalCents).toBe(9000n);
    expect(priceInvoice(matter, [entry()], 0).lines[0]?.amountCents).toBe(0n);
  });

  test('zero rate and zero fee are valid', () => {
    const freeHourly = new Matter({ id: 'matter-1', billingType: 'hourly', rateCents: { Partner: 0 } });
    const freeFlat = new Matter({ id: 'matter-2', billingType: 'flatFee', flatFeeCents: 0 });
    expect(priceInvoice(freeHourly, [entry()], 0).totalCents).toBe(0n);
    expect(priceInvoice(freeFlat, [], 100).totalCents).toBe(0n);
  });
});

describe('calendar and entity validation', () => {
  test.each(['2027-01-01', '2024-02-29', '2000-02-29', '0096-02-29', '0001-01-01', '9999-12-31'])(
    'accepts %s and reads its string year', date => expect(parseDate(date)).toEqual({ year: date.slice(0, 4) }),
  );

  test.each(['2026-02-29', '1900-02-29', '0099-02-29', '0000-01-01', '2026-04-31', '2026-13-01', '2026-00-01',
    '2026-01-00', '2026-1-01', '2026-01-01T00:00:00Z', ' 2026-01-01', 'invalid', null, 20260101])(
    'rejects date %s', date => expect(() => parseDate(date as string)).toThrow('Date must'),
  );

  test('trims text, measures Unicode code points, and preserves validated dates', () => {
    expect(entry({ workerName: '  Alex  ', description: '  Review  ' }).workerName).toBe('Alex');
    expect(entry({ description: '  Review  ' }).description).toBe('Review');
    expect(entry({ description: '😀'.repeat(200) }).description).toBe('😀'.repeat(200));
    expect(() => entry({ description: '😀'.repeat(201) })).toThrow('at most 200');
  });

  test.each<Record<string, unknown>>([
    { id: '' }, { matterId: ' ' }, { workerName: '\t' }, { description: '' }, { description: ' ' },
    { role: 'Judge' }, { role: 'toString' }, { description: 123 }, { date: '2026-02-30' },
  ])('rejects invalid entry input %j', patch => {
    expect(() => new TimeEntry({ ...entryInput, ...patch } as TimeEntryInput)).toThrow();
  });

  test.each([-1, 0.01, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '40000', null])('rejects invalid cents %s', cents => {
    expect(() => new Matter({ id: 'm', billingType: 'hourly', rateCents: { Partner: cents as number } })).toThrow('Rate cents');
    expect(() => new Matter({ id: 'm', billingType: 'flatFee', flatFeeCents: cents as number })).toThrow('Flat fee cents');
  });

  test('rejects invalid configuration and unknown fields from plain JS', () => {
    expect(() => new Matter({ id: 'm', billingType: 'other' } as never)).toThrow('billing type');
    expect(() => new Matter({ id: 'm', billingType: 'flatFee' } as never)).toThrow('Flat fee cents');
    expect(() => new Matter({ id: 'm', billingType: 'hourly', flatFeeCents: 100 } as never)).toThrow('cannot have');
    expect(() => new Matter({ id: 'm', billingType: 'hourly', rateCents: { Judge: 1 } } as never)).toThrow('Judge');
    expect(() => new Matter(null as never)).toThrow('input object');
    expect(() => new TimeEntry({ ...entryInput, extra: 1 } as never)).toThrow('extra');
  });

  test('copies constructor inputs and blocks runtime mutation', () => {
    const rates = { Partner: 100 }, input = { id: 'm', billingType: 'hourly' as const, rateCents: rates };
    const matter = new Matter(input), original = entry();
    rates.Partner = 0;
    expect(matter.rateCents.Partner).toBe(100);
    expect(Reflect.set(matter.rateCents, 'Partner', 0)).toBe(false);
    expect(Reflect.set(matter, 'billingType', 'flatFee')).toBe(false);
    expect(Reflect.set(original, 'minutes', 0)).toBe(false);
    expect(original.minutes).toBe(6);
  });
});
