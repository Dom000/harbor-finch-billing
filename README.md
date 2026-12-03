# Harbor and Finch Time and Billing

A small TypeScript OOP module for the fictional firm's time and billing specification. It uses immutable domain objects, pure pricing functions, and an in-memory service for invoice ownership and lifecycle rules. There are no runtime dependencies.

## Run and verify

Use Node.js 22.16 or newer and npm.

```sh
npm ci
npm run check
```

`check` runs strict type checking, the Vitest suite, and compilation to `dist/`. Use `npm run test:watch` during development. The lockfile pins development dependencies.

For runnable examples covering validation, drafts, voiding, rebilling, flat fees, rounding, dates, and failure atomicity, use the [run and test guide](docs/run-test-guide.md).

For each class, function, algorithm, and the reasons behind the architecture, use the [code explanation guide](docs/code-explanation-guide.md).

## Example

After `npm run build`, import the compiled ESM module:

```js
import { BillingService } from './dist/index.js';

const billing = new BillingService();
const matter = billing.createMatter({ billingType: 'hourly' });
const entry = billing.createEntry({
  matterId: matter.id,
  workerName: 'Alex Finch',
  role: 'Associate',
  date: '2026-11-28',
  minutes: 7,
  description: 'Review agreement',
});
const draft = billing.createDraftInvoice({
  matterId: matter.id,
  entryIds: [entry.id],
  discountPercent: 10,
});

billing.preview(draft.id).totalCents; // 4500n: two tenths at $250/hour, less 10%.
const invoice = billing.finalize(draft.id, '2026-11-28');
invoice.state.number; // INV-2026-0001
invoice.state.pricing.totalCents; // 4500n
```

Flat fees can be invoiced upfront:

```js
const flat = billing.createMatter({ billingType: 'flatFee', flatFeeCents: 150000 });
const upfront = billing.createDraftInvoice({ matterId: flat.id });
billing.finalize(upfront.id, '2026-11-28'); // No time entries required.
```

## Design and API

| File | Responsibility |
| --- | --- |
| [src/rules.ts](src/rules.ts) | Pure pricing, rounding, calendar and input validation, and frozen default rates. |
| [src/model.ts](src/model.ts) | Validated immutable `TimeEntry` and `Matter`; immutable `Invoice` values and lifecycle transitions. |
| [src/billing.ts](src/billing.ts) | Private maps, generated IDs, checks across objects, yearly invoice counters, and two-phase mutations. |
| [src/index.ts](src/index.ts) | Public exports. |

`BillingService` is the entry point for managed state. Model constructors and transition methods produce detached values; they do not register objects, reserve entries, or allocate invoice numbers. Roles are `Partner`, `Associate`, and `Paralegal`; subclasses would add no useful behavior.

| Service operation | Behavior |
| --- | --- |
| `createMatter(input)` / `createEntry(input)` | Validate and store immutable objects; generate their IDs. |
| `getMatter(id)` / `getEntry(id)` / `getInvoice(id)` | Return immutable stored values, or throw if absent. |
| `updateMatter(id, patch)` / `updateEntry(id, patch)` | Build and validate a replacement, check restrictions, then swap it in. Existing returned objects remain unchanged. |
| `createDraftInvoice(input)` | Generate a draft ID and reserve its explicitly selected entries; flat-fee drafts also reserve their matter. |
| `addEntries(invoiceId, entryIds)` / `removeEntry(invoiceId, entryId)` | Change a draft's selection. Validate a whole batch before accepting any entries. |
| `setDiscount(invoiceId, percent)` | Change a draft's whole-number percentage discount. |
| `preview(invoiceId)` | Price a draft from current objects, or return the stored historical pricing for finalized and voided invoices. |
| `finalize(invoiceId, issueDate)` | Price and snapshot the draft, allocate a yearly number, and commit the finalized value. |
| `discardDraft(invoiceId)` | Delete a draft and release its reservations. |
| `voidInvoice(invoiceId)` | Preserve finalized history as voided and release reservations. |

Money inputs are safe integer JS numbers in cents. Every calculated amount, including line amounts, is a `bigint` in cents. For example, `$100.05/hour` is `rateCents: { Partner: 10005 }`; a calculated `$10.01` is `1001n`. Big integers prevent multiplication overflow even when individually safe inputs produce an unsafe JS-number result. Convert amounts to strings when serializing to JSON; ordinary `JSON.stringify` does not serialize `bigint` directly.

## Specification decisions

| Gap or ambiguity | Decision and reason |
| --- | --- |
| API amounts and discounts | Accept nonnegative safe integer `rateCents` and `flatFeeCents`; `discountPercent` is an integer from 0 to 100, default 0. Fractional discounts are outside scope. Do not convert dollar or percentage decimals inside the module. |
| Time rounding | Round each entry up separately to six-minute units. Two one-minute entries bill two tenths. |
| Line rounding | Calculate each line with exact integer arithmetic, round half up to cents, and sum the rounded lines. Six minutes at 10005 cents/hour is 1001 cents. |
| Discount rounding | Round the discount half up once, then subtract it. A five-cent subtotal at 50% gives a three-cent discount and a two-cent total. The derived total rounds down relative to the exact value on that tie; both amounts cannot round up and still reconcile. This deliberately gives the tie to the client. |
| Pricing consistency | Both previews and finalization call the same pure `priceInvoice(matter, entries, discountPercent)`. Finalization preserves the resulting snapshot. |
| Default and override rates | Partner 40000, Associate 25000, Paralegal 12000 cents/hour. `rateCents` overrides only specified roles for one matter. Updates merge role overrides; pass a default rate explicitly to restore it. Zero rates and zero flat fees are valid. |
| Flat-fee subtotal | Use the fee, irrespective of hours. Discount the fee. Optional selected time entries are displayed with zero billed tenths, zero hourly rate, and zero charge. |
| Empty invoice | Only hourly invoices need at least one entry to finalize. Flat fees can be billed before any time is logged. |
| Later flat-fee time | Time logged after a flat-fee invoice is finalized is retained for recordkeeping and is never invoiced. The service marks entries created after the first finalization as record-only, including after a void. Changing their work date does not change that classification. |
| Flat-fee billing scope | A matter has at most one non-void invoice. Installments and supplemental billing are out of scope; the spec defines no fee schedule. Discarding a draft permits the fee to be invoiced. Voiding a finalized invoice permits it to be invoiced again. |
| Fixed associations | An entry's matter and a matter's billing type are fixed at creation. Runtime patch checks reject changes, even from plain JS. |
| Other edits | Entry fields can change unless reserved by a finalized invoice. Matter fees and rates can change at any time. Drafts use current data; historical snapshots remain unchanged. |
| Runtime immutability | Validate and freeze entities; copy and freeze nested rate and invoice data. Updates replace values. TypeScript `readonly` is an additional compile-time aid. |
| Active ownership | Draft and finalized invoices reserve entries; voided invoices do not. Reservations are derived from active invoices, avoiding a second mutable reservation map. |
| Draft release | Remove individual draft entries or discard the draft. An empty flat-fee draft still reserves its matter until discarded. Neither action consumes an invoice number. |
| Minute cap | Integer minutes must be 1 through 1440. This is a typo guard for one field, not a daily-plausibility check. No daily totals: worker names are not reliable identities for aggregating a person's work. |
| Text | Trim names, IDs, and descriptions; reject blanks. A trimmed description may contain at most 200 Unicode code points. |
| Dates | Require a real calendar date in fixed `YYYY-MM-DD` form, years 0001 through 9999. Validate with UTC operations and account for years 0–99; extract the invoice year directly from the string. No host-timezone dependency. |
| Backdating | Allowed. Numbers increase within an issue year but do not have to follow date order. Work dates do not determine invoice years. |
| Number timing | Allocate only on successful finalization. Voided invoices retain their numbers. Failed finalization consumes none. |
| Number width | Pad to at least four digits; `INV-2026-10000` is valid. Sequences remain safe integers and cannot wrap or silently lose precision. |
| Internal IDs | Generate independent `matter-N`, `entry-N`, and `invoice-N` sequences within one service. Invalid creation consumes no ID. Discarded IDs are not reused. Internal invoice IDs differ from issued invoice numbers. Duplicate selection of one entry is rejected. |
| Failures | Invalid inputs, missing records, invalid transitions, repeated void/discard, and removal of absent entries throw clear errors. Failed operations preserve state. |
| Atomicity | Build and validate everything before committing. After the first state change, perform only synchronous internal assignments/map updates; no pricing, validation, or callbacks. |
| Storage | In-memory only. No persistence, process coordination, worker registry, database, HTTP, installments, or supplemental fees. A new service starts fresh counters. |

## Tests and planning history

[Pure-rule tests](tests/rules.test.ts) exercise rounding, default/override rates, safe boundaries, invalid inputs, calendar correctness, and runtime immutability. [Service tests](tests/billing.test.ts) cover drafts, finalization, voids, snapshots, batch failure atomicity, record-only time, generated IDs, backdating, yearly counters, and invoice 10000. Timezone regression tests run the date parser in fresh processes with different `TZ` values.

The [planning records](docs/README.md) preserve the original specification, raw AI output, user corrections, decision history, and prompt-to-code mappings. The implementation is intentionally small; the records contain more discussion than the module needs code.
