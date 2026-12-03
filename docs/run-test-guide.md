# Time and Billing Run and Test Guide

Use this guide to run the module, exercise every public service operation, and check the implemented validation and lifecycle rules. The module is a library: examples call its API directly. Each `BillingService` instance starts with empty in-memory storage and fresh counters.

The guide follows the [current business decisions](../README.md#specification-decisions), including the user's corrections to the original draft. Backdating is allowed, discounts are whole percentages, the discount is rounded before subtraction, and flat fees can be invoiced before time is logged.

## Setup

Use Node.js 22.16 or newer and npm. If you need a fresh checkout:

```sh
git clone https://github.com/Dom000/harbor-finch-billing.git
cd harbor-finch-billing
```

If you already have the project, open a terminal in its root instead. Then run:

```sh
npm ci
npm run check
```

`check` runs strict type checking, the complete Vitest suite, and compilation to `dist/`. At the time this guide was verified, all 110 tests passed across two files. Exit code 0 means the command succeeded. An assertion or validation failure in an uncaught path gives a nonzero exit code.

| Command | Purpose |
| --- | --- |
| `npm test` | Run all automated tests once. |
| `npm run test:watch` | Rerun affected tests while editing; press `q` to leave. |
| `npm run typecheck` | Check TypeScript without building. |
| `npm run build` | Compile source and declarations into `dist/`. |
| `npm run check` | Run all three required checks. |

## Running the examples

Each JavaScript block below is independent. Save one block as `try-billing.mjs` in the project root and run:

```sh
npm run build
node try-billing.mjs
```

Replace that file's contents to run another example. Run from the root so `./dist/index.js` resolves correctly. No additional package is required. The assertions are executable checks; expected failures are caught with `assert.throws`, so they do not stop the rest of the example.

Monetary inputs are safe integer JS numbers in cents. Calculated cents are `bigint`: `4000n` means 4000 cents, or $40. Roles are case-sensitive: `Partner`, `Associate`, and `Paralegal`.

## Hourly billing and editing

Create work, select it on a draft, edit the entry and rate, set a discount, preview, and finalize. A draft uses current values. A finalized invoice keeps its historical snapshot.

```js
import assert from 'node:assert/strict';
import { BillingService } from './dist/index.js';

const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'hourly' });
const entry = billing.createEntry({
  matterId: matter.id, workerName: 'Alex Finch', role: 'Partner',
  date: '2026-12-01', minutes: 7, description: 'Review agreement',
});
const draft = billing.createDraftInvoice({ matterId: matter.id, entryIds: [entry.id] });
assert.equal(billing.preview(draft.id).subtotalCents, 8000n);

billing.updateEntry(entry.id, { minutes: 6, description: 'Updated review' });
billing.updateMatter(matter.id, { rateCents: { Partner: 30000 } });
billing.setDiscount(draft.id, 10);
const preview = billing.preview(draft.id);
assert.equal(preview.subtotalCents, 3000n);
assert.equal(preview.discountCents, 300n);
assert.equal(preview.totalCents, 2700n);
const final = billing.finalize(draft.id, '2026-12-01');
assert.deepEqual(final.state.pricing, preview);

billing.updateMatter(matter.id, { rateCents: { Partner: 50000 } });
assert.equal(billing.getMatter(matter.id).rateCents.Partner, 50000);
assert.equal(billing.preview(final.id).totalCents, 2700n);
assert.equal(entry.minutes, 7);
assert.equal(billing.getEntry(entry.id).minutes, 6);
console.log(final.state.number, final.state.pricing.totalCents);
```

Expected output:

```text
INV-2026-0001 2700n
```

The old `entry` variable remains unchanged after replacement. Use `getEntry`, `getMatter`, or `getInvoice` when you need the current stored value.

## Draft reservations and discard

Drafts reserve their entries. Removing an entry or discarding the draft releases the relevant reservation. Discarding consumes no issued invoice number.

```js
import assert from 'node:assert/strict';
import { BillingService } from './dist/index.js';

const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'hourly' });
const entry = billing.createEntry({
  matterId: matter.id, workerName: 'Alex', role: 'Partner',
  date: '2026-12-01', minutes: 6, description: 'Review',
});
const first = billing.createDraftInvoice({ matterId: matter.id, entryIds: [entry.id] });
assert.throws(() => billing.createDraftInvoice({
  matterId: matter.id, entryIds: [entry.id],
}), /active invoice/);

billing.removeEntry(first.id, entry.id);
const replacement = billing.createDraftInvoice({ matterId: matter.id });
billing.addEntries(replacement.id, [entry.id]);
assert.throws(() => billing.addEntries(replacement.id, [entry.id]), /Duplicate/);
assert.throws(() => billing.removeEntry(replacement.id, 'missing'), /not on this invoice/);
billing.discardDraft(first.id);
assert.throws(() => billing.getInvoice(first.id), /not found/);
const final = billing.finalize(replacement.id, '2026-12-01');
console.log(final.state.number, final.entryIds.length);
```

Expected output:

```text
INV-2026-0001 1
```

An empty hourly draft is valid but cannot finalize. An empty flat-fee draft still reserves its matter until discarded. The automated flat-fee tests exercise that release path.

## Finalization voiding and rebilling

Finalization locks selected entry edits. Voiding preserves history, releases the entries, and permits a replacement invoice. It does not recycle the old invoice number.

```js
import assert from 'node:assert/strict';
import { BillingService } from './dist/index.js';

const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'hourly' });
const entry = billing.createEntry({
  matterId: matter.id, workerName: 'Alex', role: 'Partner',
  date: '2026-12-01', minutes: 6, description: 'Review',
});
const draft = billing.createDraftInvoice({ matterId: matter.id, entryIds: [entry.id] });
assert.throws(() => billing.voidInvoice(draft.id), /Only a finalized invoice/);
const final = billing.finalize(draft.id, '2026-12-01');
assert.throws(() => billing.updateEntry(entry.id, { minutes: 12 }), /finalized/);
for (const action of [
  () => billing.addEntries(final.id, []),
  () => billing.removeEntry(final.id, entry.id),
  () => billing.setDiscount(final.id, 10),
  () => billing.discardDraft(final.id),
  () => billing.finalize(final.id, '2026-12-01'),
]) assert.throws(action, /draft/);

const voided = billing.voidInvoice(final.id);
assert.equal(voided.state.status, 'voided');
assert.throws(() => billing.voidInvoice(final.id), /Only a finalized invoice/);
assert.throws(() => billing.discardDraft(final.id), /draft/);
billing.updateEntry(entry.id, { minutes: 12 });
const replacement = billing.createDraftInvoice({ matterId: matter.id, entryIds: [entry.id] });
const reissued = billing.finalize(replacement.id, '2026-12-01');
assert.equal(billing.preview(voided.id).totalCents, 4000n);
assert.equal(billing.preview(reissued.id).totalCents, 8000n);
assert.equal(billing.getInvoice(final.id).state.status, 'voided');
assert.equal(final.state.status, 'finalized');
console.log(voided.state.number, reissued.state.number);
console.log(billing.preview(voided.id).totalCents, billing.preview(reissued.id).totalCents);
```

Expected output:

```text
INV-2026-0001 INV-2026-0002
4000n 8000n
```

The old returned `final` object still represents the state when it was returned. The getter returns the current voided value. All draft-only operations also reject voided invoices; see the lifecycle test command below.

## Flat fees and later time records

An upfront flat-fee invoice needs no entries. Its discount applies to the fee. A flat-fee matter permits one non-void invoice; voiding permits a replacement. Time created after the first finalization remains record-only even after voiding, regardless of its work date.

```js
import assert from 'node:assert/strict';
import { BillingService } from './dist/index.js';

const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'flatFee', flatFeeCents: 10000 });
const draft = billing.createDraftInvoice({ matterId: matter.id, discountPercent: 10 });
assert.throws(() => billing.createDraftInvoice({ matterId: matter.id }), /active invoice/);
const final = billing.finalize(draft.id, '2026-12-01');
assert.equal(final.state.pricing.totalCents, 9000n);
const later = billing.createEntry({
  matterId: matter.id, workerName: 'Alex', role: 'Partner',
  date: '2020-01-01', minutes: 1440, description: 'Recordkeeping only',
});
assert.equal(billing.preview(final.id).totalCents, 9000n);
billing.voidInvoice(final.id);
assert.throws(() => billing.createDraftInvoice({
  matterId: matter.id, entryIds: [later.id],
}), /record-only/);

const replacement = billing.createDraftInvoice({ matterId: matter.id, discountPercent: 10 });
billing.updateMatter(matter.id, { flatFeeCents: 20000 });
const next = billing.finalize(replacement.id, '2026-12-01');
assert.equal(billing.preview(final.id).totalCents, 9000n);
assert.equal(billing.getEntry(later.id).minutes, 1440);
console.log(final.state.pricing.totalCents, next.state.pricing.totalCents);
```

Expected output:

```text
9000n 18000n
```

Pre-finalization time can be selected explicitly on a flat-fee draft. Those lines have zero billed tenths and zero charge. Installments and supplemental billing are outside scope.

## Rounding rates and discounts

Pure functions can be tested without service setup. Time rounds per entry, each line rounds half up to cents, and the discount rounds half up before subtraction. At a half-cent discount tie, the derived total rounds down relative to the exact total.

```js
import assert from 'node:assert/strict';
import { billableTenths, lineCents, discountCents, priceInvoice, Matter, TimeEntry } from './dist/index.js';

assert.deepEqual([1, 6, 7, 60, 61, 1440].map(billableTenths), [1, 1, 2, 10, 11, 240]);
assert.equal(lineCents(1, 40000), 4000n);
assert.equal(lineCents(1, 25000), 2500n);
assert.equal(lineCents(1, 12000), 1200n);
assert.equal(lineCents(1, 10005), 1001n);
assert.equal(lineCents(240, Number.MAX_SAFE_INTEGER), BigInt(Number.MAX_SAFE_INTEGER) * 24n);

const matter = new Matter({ id: 'm', billingType: 'hourly' });
const entries = ['a', 'b'].map(id => new TimeEntry({
  id, matterId: 'm', workerName: 'Alex', role: 'Partner',
  date: '2026-12-01', minutes: 1, description: 'Separate task',
}));
assert.equal(priceInvoice(matter, entries, 0).subtotalCents, 8000n);
assert.equal(discountCents(5n, 50), 3n);
const tie = priceInvoice(new Matter({ id: 'f', billingType: 'flatFee', flatFeeCents: 5 }), [], 50);
assert.equal(tie.totalCents, 2n);
assert.equal(priceInvoice(matter, entries, 100).totalCents, 0n);
assert.equal(lineCents(1, 0), 0n);
console.log('Two one-minute entries:', 8000n);
console.log('Five-cent subtotal at 50%:', tie.discountCents, tie.totalCents);
```

Expected output:

```text
Two one-minute entries: 8000n
Five-cent subtotal at 50%: 3n 2n
```

## Input validation

These examples intentionally use plain JavaScript so invalid values reach runtime validation rather than being blocked by TypeScript first. Each assertion checks the relevant error, not just that something threw.

```js
import assert from 'node:assert/strict';
import { BillingService, discountCents } from './dist/index.js';

const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'hourly' });
const add = patch => billing.createEntry({
  matterId: matter.id, workerName: 'Alex', role: 'Partner',
  date: '2026-12-01', minutes: 6, description: 'Review', ...patch,
});
for (const minutes of [0, -1, 1.5, 1441, 6000, NaN, Infinity, '6', null, undefined]) {
  assert.throws(() => add({ minutes }), /Minutes must be a whole number between 1 and 1440/);
}
for (const discountPercent of [-1, 0.07, 2.3, 0.075, 101, NaN, Infinity, '50', null]) {
  assert.throws(() => billing.createDraftInvoice({ matterId: matter.id, discountPercent }), /Discount percent/);
}
for (const cents of [-1, 0.01, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '40000', null]) {
  assert.throws(() => billing.createMatter({ billingType: 'hourly', rateCents: { Partner: cents } }), /Rate cents/);
  assert.throws(() => billing.createMatter({ billingType: 'flatFee', flatFeeCents: cents }), /Flat fee cents/);
}
assert.throws(() => add({ workerName: ' ' }), /Worker name is required/);
assert.throws(() => add({ description: ' ' }), /Description is required/);
assert.throws(() => add({ description: 'x'.repeat(201) }), /at most 200/);
assert.throws(() => add({ role: 'partner' }), /Unknown worker role/);
assert.throws(() => add({ date: '2026-02-30' }), /real calendar date/);
assert.throws(() => add({ extra: true }), /Field cannot be set: extra/);
assert.throws(() => billing.createMatter({ billingType: 'other' }), /Unknown billing type/);
assert.throws(() => billing.createMatter({ billingType: 'flatFee' }), /Flat fee cents/);
assert.throws(() => billing.createMatter({ billingType: 'hourly', flatFeeCents: 100 }), /cannot have a flat fee/);
assert.throws(() => billing.createMatter({ billingType: 'hourly', rateCents: { Judge: 100 } }), /Judge/);
assert.throws(() => billing.createMatter(null), /Expected an input object/);
assert.throws(() => billing.getEntry('missing'), /Entry not found/);
assert.throws(() => discountCents(-1n, 0), /Subtotal cents/);
assert.throws(() => discountCents(100, 10), /Subtotal cents/);
assert.equal(add({ minutes: 1 }).minutes, 1);
assert.equal(add({ minutes: 1440 }).minutes, 1440);
assert.equal(add({ description: '  Review  ' }).description, 'Review');
assert.equal([...add({ description: '😀'.repeat(200) }).description].length, 200);
assert.equal(billing.createMatter({ billingType: 'flatFee', flatFeeCents: 0 }).flatFeeCents, 0);
console.log('Validation examples passed');
```

Expected output:

```text
Validation examples passed
```

### Validation checklist

| Input | Accepted boundary or behavior | Rejected cases |
| --- | --- | --- |
| Worker name | Nonblank trimmed string; names need not be unique. | Missing, blank, or non-string. |
| Role | Exactly `Partner`, `Associate`, or `Paralegal`. | Other roles, wrong case, inherited property names such as `toString`. |
| Description | Required; trimmed; 1 to 200 Unicode code points. | Missing, blank, non-string, or 201 code points. |
| Minutes | Integer 1 through 1440. | Zero, negatives, fractions, 1441, 6000, non-finite numbers, strings, null, or missing value. |
| Rates and fee | Integer cents from 0 through `Number.MAX_SAFE_INTEGER`. | Negative, fractional, unsafe, non-finite, string, or null amounts. A flat fee is required for flat-fee matters. |
| Percentage | Integer 0 through 100; omitted on draft creation defaults to 0. | Negative, fractional, over 100, non-finite, string, or null values. |
| Dates | Fixed-width real `YYYY-MM-DD`, years 0001 through 9999. | Bad format, timestamps, surrounding spaces, impossible dates, or year 0000. |
| Matter configuration | `hourly` or `flatFee`; role overrides use valid role keys. | Unknown type or role, hourly matter with a fee, or flat-fee matter without a fee. |
| Service creation IDs | Generated by the service. | Caller-supplied `id` or other unsupported input fields. |
| Entry update patch | Worker name, role, date, minutes, description. | `id`, `matterId`, unknown fields, or invalid replacement data. |
| Matter update patch | Fee and role overrides; overrides merge by role. | `id`, `billingType`, unknown fields, invalid pricing, or a fee on an hourly matter. |
| Invoice selection | Existing entries for the same matter, reserved by no other active invoice. | Missing entries, other-matter entries, duplicates, reserved entries, record-only entries, or a non-array selection. |
| Record lookup | A stored service-generated ID. | Missing matter, entry, or invoice IDs; discarded drafts no longer exist. |

The 1440-minute limit catches a single-field typo. It does not check daily totals across entries. Names are not reliable worker IDs, so daily aggregation is outside scope.

## Dates backdating and invoice numbers

Issue dates select the year independently of work dates. Backdating is valid. Number sequences grow within each issue year, not by date order.

```js
import assert from 'node:assert/strict';
import { BillingService, parseDate } from './dist/index.js';

assert.equal(parseDate('0096-02-29').year, '0096');
assert.equal(parseDate('2027-01-01').year, '2027');
for (const date of ['2026-02-29', '1900-02-29', '0099-02-29', '0000-01-01', '2026-1-01']) {
  assert.throws(() => parseDate(date), /Date must/);
}
const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'hourly' });
const issue = date => {
  const entry = billing.createEntry({
    matterId: matter.id, workerName: 'Alex', role: 'Partner',
    date: '2020-01-01', minutes: 6, description: 'Review',
  });
  const draft = billing.createDraftInvoice({ matterId: matter.id, entryIds: [entry.id] });
  return billing.finalize(draft.id, date).state.number;
};
const numbers = ['2026-11-28', '2026-03-01', '2027-01-01', '2026-01-01'].map(issue);
assert.deepEqual(numbers, ['INV-2026-0001', 'INV-2026-0002', 'INV-2027-0001', 'INV-2026-0003']);
console.log(numbers.join('\n'));
```

Expected output:

```text
INV-2026-0001
INV-2026-0002
INV-2027-0001
INV-2026-0003
```

Drafts have an internal `invoice-N` ID but no issued number. Only finalization allocates `state.number`. Discard and failure consume no issued number; void retains it. Padding is a minimum of four digits, so invoice 10000 is supported. The focused tests below exercise invoice 10000 and fresh processes in four timezones.

## Atomicity and failed operations

A failed batch must not reserve its first valid entry before discovering a later invalid one. Failed finalization must leave both the draft and the next invoice number available.

```js
import assert from 'node:assert/strict';
import { BillingService } from './dist/index.js';

const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'hourly' });
const add = () => billing.createEntry({
  matterId: matter.id, workerName: 'Alex', role: 'Partner',
  date: '2026-12-01', minutes: 6, description: 'Review',
});
const available = add(), reserved = add();
const owner = billing.createDraftInvoice({ matterId: matter.id, entryIds: [reserved.id] });
const target = billing.createDraftInvoice({ matterId: matter.id });
assert.throws(() => billing.addEntries(target.id, [available.id, reserved.id]), /active invoice/);
assert.equal(billing.getInvoice(target.id), target);
assert.equal(billing.getInvoice(owner.id), owner);
const free = billing.createDraftInvoice({ matterId: matter.id, entryIds: [available.id] });
assert.throws(() => billing.finalize(target.id, '2026-12-01'), /at least one entry/);
assert.throws(() => billing.finalize(free.id, '2026-02-30'), /real calendar date/);
assert.equal(billing.getInvoice(free.id), free);
const final = billing.finalize(free.id, '2026-12-01');
assert.equal(final.state.number, 'INV-2026-0001');

const otherMatter = billing.createMatter({ billingType: 'hourly' });
assert.throws(() => billing.createDraftInvoice({
  matterId: otherMatter.id, entryIds: [reserved.id],
}), /different matter/);
console.log('Atomicity examples passed:', final.state.number);
```

Expected output:

```text
Atomicity examples passed: INV-2026-0001
```

## Immutability fixed fields and generated IDs

Returned values cannot mutate stored state. Changes go through replacement APIs. Failed creation consumes no internal ID; `invoice-N` IDs are separate from issued invoice numbers.

```js
import assert from 'node:assert/strict';
import { BillingService } from './dist/index.js';

const billing = new BillingService();
assert.throws(() => billing.createMatter({ billingType: 'flatFee', flatFeeCents: -1 }), /Flat fee cents/);
assert.throws(() => billing.createMatter({ id: 'custom', billingType: 'hourly' }), /Field cannot be set: id/);
const rates = { Partner: 10000 };
const matter = billing.createMatter({ billingType: 'hourly', rateCents: rates });
assert.equal(matter.id, 'matter-1');
rates.Partner = 0;
assert.equal(matter.rateCents.Partner, 10000);
assert.equal(Reflect.set(matter.rateCents, 'Partner', 0), false);
assert.throws(() => billing.updateMatter(matter.id, { billingType: 'flatFee' }), /billingType/);

const entry = billing.createEntry({
  matterId: matter.id, workerName: 'Alex', role: 'Partner',
  date: '2026-12-01', minutes: 6, description: 'Review',
});
assert.equal(entry.id, 'entry-1');
assert.equal(Reflect.set(entry, 'minutes', 0), false);
assert.throws(() => billing.updateEntry(entry.id, { matterId: 'other' }), /matterId/);
assert.throws(() => billing.updateEntry(entry.id, { id: 'other' }), /Field cannot be set: id/);
assert.throws(() => billing.updateEntry(entry.id, { minutes: 0 }), /Minutes/);
assert.equal(billing.getEntry(entry.id), entry);
const replacement = billing.updateEntry(entry.id, { minutes: 12 });
assert.equal(entry.minutes, 6);
assert.equal(replacement.minutes, 12);
assert.notEqual(replacement, entry);
console.log('Immutability and ID examples passed');
```

Expected output:

```text
Immutability and ID examples passed
```

Use `Reflect.set` to inspect mutation failure without depending on whether assignment throws in a particular JS context. The automated tests also cover frozen invoice arrays, nested pricing, and state objects.

## Focused automated test commands

Run these commands from the project root. `--` forwards arguments to Vitest. Quoted `-t` values match test or suite names; skipped unrelated tests are expected during a focused run.

| What to review | Command |
| --- | --- |
| All pure rules and constructor validation | `npm test -- tests/rules.test.ts` |
| All service operations and lifecycle rules | `npm test -- tests/billing.test.ts` |
| Input rejection cases across both suites | `npm test -- -t 'rejects'` |
| Rounding and the client-favoring discount tie | `npm test -- -t 'rounds'` |
| Preview and finalized total consistency | `npm test -- -t 'draft pricing equals final pricing'` |
| Draft reservations and release | `npm test -- -t 'drafts reserve entries'` |
| Voiding, released entries, and historical totals | `npm test -- -t 'voiding releases entries'` |
| Finalized and voided draft-operation rejection | `npm test -- -t 'rejects draft operations'` |
| Flat fees, upfront billing, and record-only time | `npm test -- -t 'flat fees'` |
| Failed batch reservation | `npm test -- -t 'validates the entire entry batch'` |
| Failed finalization and unconsumed number | `npm test -- -t 'empty hourly and invalid-date finalizations'` |
| Calendar input validation | `npm test -- -t 'calendar and entity validation'` |
| Backdating and independent yearly counters | `npm test -- -t 'accepts backdated issues'` |
| New Year in four fresh timezone processes | `npm test -- -t 'New Year'` |
| Invoice 10000 | `npm test -- -t 'pads to at least four digits'` |
| Generated IDs and failed creations | `npm test -- -t 'failed creations leave deterministic'` |
| Runtime mutation of invoice snapshots | `npm test -- -t 'returned invoice arrays'` |

The source of each assertion is available in [rules.test.ts](../tests/rules.test.ts) and [billing.test.ts](../tests/billing.test.ts). The tests check behavior rather than coverage percentages.

## Public operation checklist

| Operations | Example or test area |
| --- | --- |
| `createMatter`, `createEntry`, `getMatter`, `getEntry` | Hourly billing; validation; immutability. |
| `updateMatter`, `updateEntry`, `setDiscount`, `preview`, `finalize` | Hourly billing; flat fees; failure atomicity. |
| `createDraftInvoice`, `addEntries`, `removeEntry`, `discardDraft` | Draft reservations; lifecycle restrictions; wrong-matter and duplicate selection tests. |
| `getInvoice`, `voidInvoice` | Voiding and rebilling; immutable historical values; repeated void rejection. |

## Reading results and common mistakes

| Symptom | Cause and action |
| --- | --- |
| `Cannot find module .../dist/index.js` | Run `npm run build`, and keep `try-billing.mjs` in the project root. |
| TypeScript rejects an intentionally invalid input before execution | Use the plain-JS examples here to exercise runtime validation. Production TypeScript should retain its checks. |
| An error appears to stop an example | Expected failures must be inside `assert.throws` or a `try/catch`. Read the error rather than deleting validation. |
| A focused test run skips everything | Check the exact test name or file path. Use `npm test` for the complete suite. |
| An old returned entry or invoice still shows its previous value | Objects are immutable. Fetch current state using the service getter. |
| A second invoice rejects an entry | The first draft or finalized invoice reserves it. Remove it from a draft, discard that draft, or void its finalized invoice. |
| A second flat-fee invoice is rejected despite no selected entries | The matter itself is reserved by its active invoice. Discard its draft or void its finalized invoice. |
| `JSON.stringify` rejects calculated cents | Amounts are `bigint`. Use a replacer such as `(_, value) => typeof value === 'bigint' ? value.toString() : value`. This preserves exact cents as strings. |
| A total looks 100 times too small | Inputs and outputs are cents. `rateCents: 400` means $4/hour, not $400/hour. |
| Data or numbering disappears between runs | Storage is in memory. A new process or service is a fresh ledger. |

Daily worker totals, persistence, concurrent processes, tax, retainers, installments, supplemental flat fees, and a browser interface are outside this module's scope. The [decision history](decision-log.md) explains the agreed boundaries and the [AI log](ai-log.md) records the discussion that established them.
