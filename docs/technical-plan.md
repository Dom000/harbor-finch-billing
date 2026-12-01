# Time and Billing Technical Plan

Implement the fictional Harbor & Finch Law specification in a small, strict TypeScript module. Preserve the decisions reached during planning, especially the user's corrections. Build the domain and tests before adding infrastructure.

Status: implemented following approval in U14 and review in U15–U16. Strict type checking, 110 Vitest cases, and compilation passed. The original specification is preserved in [U03](ai-log.md#u03); the original AI plan is preserved in [A03](ai-log.md#a03).

## Requirements from the specification

- A time entry records a worker name and role, matter, work date, minutes, and description.
- Roles have default hourly rates: Partner 40000 cents, Associate 25000 cents, and Paralegal 12000 cents. A matter may override a role's rate.
- Descriptions are required and at most 200 characters. Minutes are positive whole numbers, with an additional agreed upper limit described below.
- Bill hourly time in six-minute increments, rounded up.
- A matter is hourly or flat fee. Flat-fee time is a record and does not determine the charge.
- An invoice covers one matter, lists its selected entries, and has a subtotal, optional discount, and total.
- USD amounts round to the nearest cent, with halves rounded up.
- Invoice numbers include an issue year and a sequence within that year, such as `INV-2026-0001`.
- Finalized entries cannot be edited. Voiding releases their reservations. An entry may belong to only one active invoice at a time.

## Agreed rules

| Area | Current rule | Decision |
| --- | --- | --- |
| Inputs | Accept `rateCents` and `flatFeeCents` as nonnegative safe integers. Accept `discountPercent` as an integer from 0 to 100, defaulting to 0. No dollar or fractional-percent conversion in the domain API. | [D01](decision-log.md#d01), [D02](decision-log.md#d02) |
| Immutability | Validate `TimeEntry` and `Matter` in constructors, copy and freeze nested data, and freeze each object. Updates build replacements rather than modifying existing objects. | [D03](decision-log.md#d03) |
| Fixed fields | An entry's matter and a matter's billing type are fixed at creation. IDs also remain fixed. Runtime patch validation must enforce this. | [D04](decision-log.md#d04) |
| Editable pricing | Fee amounts and rate overrides may change. Drafts resolve current data; finalized and voided snapshots retain historical values. | [D04](decision-log.md#d04) |
| Minute limit | Require integer minutes from 1 through 1440. The cap catches single-field typing errors; it is not a check of a person's daily total. | [D05](decision-log.md#d05) |
| Daily totals | Do not aggregate worker time per day. Names are not reliable worker identities. | [D05](decision-log.md#d05) |
| Reservations | Draft and finalized invoices reserve entries. Voiding, removing a draft entry, or discarding a draft releases the applicable reservations. | [D06](decision-log.md#d06) |
| Draft removal | `discardDraft(invoiceId)` deletes only a draft and releases its reservations, including a flat-fee matter reservation. It consumes no invoice number. | [D06](decision-log.md#d06) |
| Draft entry removal | `removeEntry(invoiceId, entryId)` removes an existing entry from a draft, releases that entry, and updates draft totals. An empty flat-fee draft still reserves its matter until discarded. | [D06](decision-log.md#d06) |
| Empty invoices | Hourly invoices need at least one entry at finalization. Flat-fee invoices can finalize without entries. | [D07](decision-log.md#d07) |
| Flat-fee records | Time logged after a flat-fee invoice is finalized remains a record and is never invoiced. It does not alter the invoice or create further charges. | [D07](decision-log.md#d07) |
| Flat-fee scope | At most one non-void invoice per flat-fee matter. Installments and supplemental billing are outside scope. Discarding a draft or voiding a finalized invoice allows a replacement. | [D08](decision-log.md#d08) |
| Issue date | The caller supplies a valid `YYYY-MM-DD` issue date. Validate calendar correctness with UTC operations; extract the numbering year from the string. | [D09](decision-log.md#d09) |
| Backdating | Permit backdating. Numbers increase within an issue year but need not follow issue-date order. Do not store or enforce a last-issued-date threshold. | [D10](decision-log.md#d10) |
| Number allocation | Allocate on successful finalization. Failed finalization and discarded drafts consume no number. Voiding retains the number and never recycles it. | [D11](decision-log.md#d11) |
| Atomic operations | Complete validation, pricing, and construction before the first state change. Commit synchronously using plain internal assignments or map updates. | [D12](decision-log.md#d12) |

## Implemented architecture

The implementation follows the compact layout suggested in U15. Pure rules are independent of service state.

| Location | Responsibility |
| --- | --- |
| [src/model.ts](../src/model.ts) | Immutable validated `TimeEntry`, `Matter`, and `Invoice` values and invoice transitions. |
| [src/billing.ts](../src/billing.ts) | `BillingService`: private maps, generated IDs, cross-object checks, yearly counters, and lifecycle operations. |
| [src/rules.ts](../src/rules.ts) | Pure pricing, half-up rounding, validation, and default rates. |
| [src/index.ts](../src/index.ts) | Public API exports. |
| [tests/rules.test.ts](../tests/rules.test.ts) | Pure rules, boundary, calendar, and entity validation tests. |
| [tests/billing.test.ts](../tests/billing.test.ts) | Service behavior, lifecycle, snapshots, and atomicity tests. |
| [README.md](../README.md) | Setup, usage examples, and current specification decisions. |

Use a role union and discriminated billing configuration rather than subclasses for roles or billing types. Keep storage private. Drafts retain entry IDs and resolve current immutable entries by ID. Historical invoices retain immutable entry and pricing snapshots.

Implemented API operations are `createMatter`, `createEntry`, `updateMatter`, `updateEntry`, `createDraftInvoice`, `addEntries`, `removeEntry`, `discardDraft`, `setDiscount`, `preview`, `finalize`, and `voidInvoice`. Getters expose immutable stored objects. The service generates IDs; callers supply matter associations and selected entry IDs.

Use `bigint` for exact monetary arithmetic and all calculated cent outputs. Monetary inputs remain safe integer JS numbers. Reservations are derived from active invoices instead of kept in a separate mutable map.

## Current pricing rules

U15 changed the original total-first discount proposal to discount-first rounding. Pure `priceInvoice` supplies both draft previews and finalized snapshots.

1. Round each hourly entry separately: `tenths = ceil(minutes / 6)`.
2. Charge each entry using `rateCents * tenths / 10`, rounded half up to cents with integer arithmetic.
3. Sum the rounded line charges for an hourly subtotal. A flat-fee subtotal is `flatFeeCents` regardless of time.
4. Calculate the whole-number percentage discount against the subtotal and round the discount half up once.
5. Subtract that rounded discount to obtain the total. At a half-cent tie the total may round down relative to the exact discounted value; the client receives the tie.

Examples to preserve: two separate one-minute entries bill 0.2 hours; six minutes at 10005 cents per hour charges 1001 cents; a five-cent subtotal discounted by 50% totals two cents.

## Lifecycle and atomicity

A draft has no invoice number. It can accept or release entries, change its discount, or be discarded. A finalized invoice has an issue date, number, and frozen snapshot. A finalized invoice can become voided; the voided invoice remains available as history while its reservations are released. Finalized and voided invoices cannot be edited, discarded as drafts, or accept entry changes.

Every operation that affects multiple records has two phases:

1. Read current state, validate the entire operation, calculate prices where needed, check the sequence, and construct replacement values. No shared state changes occur here.
2. Commit those prepared values. Do not call pricing, validation, user callbacks, or asynchronous operations after the first state change.

This is synchronous in-memory coordination, not a database transaction. Persistence and concurrent processes would require a separate design.

For `finalize`, validate draft status, issue date, hourly entry presence, current matter and entry data, and number availability before replacing the invoice and advancing the counter. Existing draft entry reservations remain in force. For `addEntries`, validate the whole batch before reserving any entry. Do not partially accept a batch.

## Implementation choices available for review

The implementation resolves the remaining details as follows. These choices are documented in the root README and can be changed during review:

- Trim IDs, worker names, and descriptions; reject blanks; count description Unicode code points after trimming.
- Allow zero rates and flat fees; reject invalid numeric values, unknown roles, and unknown input or update fields.
- Support calendar years 0001 through 9999, including correct validation for years below 100.
- Pad invoice sequences to at least four digits and reject unsafe integer sequences before commit.
- Return all calculated cents as `bigint` rather than rejecting valid calculations that exceed JS safe integer range.
- Generate deterministic service-owned IDs; failed creation consumes no ID, and discarded IDs are never reused.
- Throw on missing records, duplicate entry selection, absent entry removal, and invalid/repeated lifecycle operations.
- Select pre-finalization flat-fee time entries explicitly. Entries created after the matter's first finalization remain record-only even after voiding; work-date edits cannot change that classification.
- Keep capitalized role values matching the spec. No role hierarchy or worker registry is introduced.

## Completed implementation sequence

1. Set up a bare TypeScript package, strict compiler configuration, and Vitest. Keep runtime dependencies minimal.
2. Implement the pure date and pricing helpers and immutable domain objects.
3. Implement draft creation, edits, entry reservations, removal, and discard.
4. Implement finalization, snapshots, yearly numbering, voiding, and flat-fee restrictions.
5. Run the focused tests below and the TypeScript compiler. Resolve failures before adding unrelated checks.
6. Write the root README, replace planned paths with actual references in these records, and record verification results.

Aim for roughly 150 to 400 implementation lines plus tests. Readability and correct invariants take precedence over an artificial line limit. Avoid databases, HTTP, worker registries, installment schedules, frameworks, and generic repository layers for this exercise.

## Test matrix

| Area | Meaningful cases |
| --- | --- |
| Defaults and overrides | All three default rates; override changes only its matter and role; zero override. |
| Time rounding | 1, 6, 7, 60, 61, and 1440 minutes; two one-minute entries round independently. |
| Minute validation | Accept 1 and 1440; reject 0, negative values, 1441, 6000, fractions, `NaN`, and infinities. No daily aggregation requirement. |
| Money inputs | Accept whole safe cents; reject fractional cents, negatives, unsafe integers, and non-finite values. |
| Money rounding | Six minutes at 10005 cents per hour yields 1001 cents; multiple rounded lines reconcile with subtotal. |
| Discounts | Omitted, 0, 50, and 100; reject 0.07, 2.3, 0.075, negatives, values over 100, `NaN`, and infinities. Five cents at 50% yields two cents with a three-cent discount. |
| Text and dates | Blank names and descriptions, description boundaries, invalid roles, malformed dates, leap days, and invalid calendar dates. Descriptions count Unicode code points after trimming. |
| Entity immutability | Mutation through `any` cannot change the entity; mutating constructor-owned input objects afterward cannot change stored rates. Avoid depending solely on whether assignment throws. |
| Replacement updates | Accepted updates appear in drafts. Invalid updates preserve the original object and totals. Reject fixed-field changes and edits to entries reserved by finalized invoices. |
| Entry ownership | Reject duplicate entry selection, entries for another matter, and entries already on another active invoice. |
| Draft release | Removing an entry frees it. Discard frees all entries and the flat-fee matter. Empty drafts remain valid but an empty hourly draft cannot finalize. |
| Flat-fee behavior | Empty invoice finalizes; hours do not change the fee; discount applies to the fee; one non-void invoice; discard and void permit replacements; later time remains a record. |
| Historical snapshots | Changing fees or overrides affects drafts, not finalized or voided history. Voiding and subsequent entry edits preserve the old snapshot. |
| Lifecycle | Reject draft-only operations against finalized or voided invoices. Reject invalid voiding according to the settled error policy. |
| Numbering | Separate yearly counters; January 1 works under different host timezones; work dates do not choose the issue year; voids retain numbers; discards consume none. |
| Permitted backdating | November followed by March in one year succeeds and uses the next sequence; a prior-year invoice after a new-year invoice uses the prior-year counter. |
| Atomicity | Batch with an available and a reserved entry releases or reserves nothing extra; failed finalization leaves the draft, counters, snapshots, and reservations unchanged; corrected retry receives the next available number. |

## Required README explanations

- Integer cents and whole-number percentages are intentional public API choices.
- Rounding stages, flat-fee discount base, and historical snapshot behavior are explicit.
- The minute cap catches a likely typo in one entry. It does not validate daily plausibility. Names are inadequate for aggregating a worker's day reliably.
- Numbers increase within an issue year but need not follow date order. The issue year comes from the validated date string.
- A flat-fee matter has at most one non-void invoice; installments and supplemental billing are outside scope because the spec defines no fee schedule.
- Discarding a draft permits the fee to be invoiced. Voiding a finalized invoice permits it to be invoiced again.
- Time logged after a flat-fee invoice is finalized is retained for recordkeeping and is never invoiced.
- Storage and numbering are in memory and provide no durability or coordination between processes.

## Completion criteria

The module implements the agreed rules and records the remaining implementation choices for review. `npm run check` passed strict type checking, 110 Vitest tests across two files, and the build. The root README includes examples and specification decisions. Source references and this record are synchronized; the historical AI transcript preserves superseded advice.
