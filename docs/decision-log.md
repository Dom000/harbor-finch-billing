# Time and Billing Decision Log

The current design includes corrections made by the user, reversals of earlier advice, and explicit limits on scope. Message references link to the original wording in the [AI conversation log](ai-log.md). The implementation was authorized in U14 and refined in U15–U16. Code links below now identify implemented locations. Historical proposals and their reversals remain recorded.

## Change summary

| Action | What | Why |
| --- | --- | --- |
| Kept | Small OOP module, exact money calculations, per-entry rounding, historical snapshots, and the single-invoice flat-fee scope. | Fit the specification and bounded exercise. Rounding details still proposed by the assistant are identified in the technical plan. |
| Changed | Integer API inputs; immutable entities and replacement updates; entries required only for hourly invoices; minute cap explained as a typo guard. | Remove conversion and mutation holes, support upfront flat fees, and state the actual purpose of the cap. |
| Dropped | Fractional discount parsing, backdating rejection, and runtime protection based only on `Readonly<T>`. | Unrequested complexity or business policy; compile-time types do not protect runtime state. |
| Added | Draft discard and entry removal; fixed matter association and billing type; 1440-minute cap; two-phase mutations; string-derived issue years; focused regression tests. | Release reservations, preserve billing invariants, catch typing errors, prevent partial updates, and avoid timezone-dependent numbering. |

## Prompt traceability

The prompt mappings below identify current implementation or documentation use. Verification passed 110 tests, strict type checking, and compilation.

| User prompt | Where it is used |
| --- | --- |
| [U01](ai-log.md#u01) | Terse chat style only. Stored technical records retain full explanations and raw messages retain their original wording. |
| [U02](ai-log.md#u02) | Small TypeScript OOP design, planning before coding, implementation guidelines, and the test matrix. |
| [U03](ai-log.md#u03) | The baseline specification for all four proposed classes, pricing helpers, tests, and eventual root README. |
| [U04](ai-log.md#u04) | Integer monetary and discount inputs in [src/model.ts](../src/model.ts) and [src/rules.ts](../src/rules.ts); D01 and D02. |
| [U05](ai-log.md#u05) | Draft discard and entry removal in `BillingService`; D06. |
| [U06](ai-log.md#u06) | Hourly-only entry requirement, upfront flat-fee billing, and README recordkeeping explanation; D07. |
| [U07](ai-log.md#u07) | Fixed entry matter and matter billing type, replaceable pricing, and snapshot tests; D04. |
| [U08](ai-log.md#u08) | Immutable constructors, runtime protection, and replacement update methods; D03. The broader atomicity claim is qualified in D12. |
| [U09](ai-log.md#u09) | String-derived issue year and UTC calendar validation; D09. Its backdating restriction was later withdrawn, as recorded in D10. |
| [U10](ai-log.md#u10) | Minute bounds in `TimeEntry` validation; D05. U12 supersedes the original physical-plausibility rationale. |
| [U11](ai-log.md#u11) | Design review practice: challenge counterexamples, distinguish input validation from business policy, and identify the cost of each proposal. This affects collaboration, not runtime behavior. |
| [U12](ai-log.md#u12) | Final cap rationale, permitted backdating, two-phase commits, and accepted single-invoice flat-fee scope; D05, D08, D10, and D12. |
| [U13](ai-log.md#u13) | This documentation folder, the raw conversation log, decision history, change summary, mistake analysis, and code mappings. |

## D01

**Integer cents at the API boundary — agreed.**

The initial plan proposed integer cents internally without defining how dollar inputs would be converted. The user showed that `0.07 * 100` and `2.3 * 100` do not reliably produce integer JS numbers. Adding `Math.round` could accept input with excess precision instead of rejecting it.

Use `rateCents` and `flatFeeCents` as nonnegative safe integer inputs. Keep exact integer arithmetic internally; the assistant proposed `bigint` for intermediate calculations. No implicit dollar-to-cent conversion belongs in the module.

Evidence: [A03](ai-log.md#a03), [U04](ai-log.md#u04), [A04](ai-log.md#a04). Implementation: constructors in [src/model.ts](../src/model.ts), validation and pricing in [src/rules.ts](../src/rules.ts), and input and rounding tests in `tests/billing.test.ts`.

## D02

**Whole-number discounts — agreed.**

Drop the assistant's proposed fractional discount precision and basis-point conversion. Accept `discountPercent` as an integer from 0 to 100, default 0. Fractional discount parsing is unnecessary for this spec.

Evidence: [U04](ai-log.md#u04), [A04](ai-log.md#a04), [U12](ai-log.md#u12). Implementation: invoice input validation, `priceInvoice`, and discount tests. The original total-first rounding proposal was superseded by D13: round the discount first, so five cents at 50% totals two cents.

## D03

**Immutable entities and replacement updates — agreed.**

The original plan offered read-only views. The user demonstrated why a cast or plain-JS caller can still mutate the returned object. Use validated constructors, defensive copies, nested freezing where necessary, and `Object.freeze(this)` for `TimeEntry` and `Matter`. Updates construct and validate replacements before swapping them into the service's maps.

Evidence: [A03](ai-log.md#a03), [U08](ai-log.md#u08), [A08](ai-log.md#a08). Implementation: [src/model.ts](../src/model.ts), [src/model.ts](../src/model.ts), `BillingService.updateEntry`, and `BillingService.updateMatter`. Tests must cover runtime mutation and aliasing of constructor inputs.

## D04

**Fixed matter association and billing type — agreed.**

Changing an entry's matter while it belongs to a draft would invalidate the invoice's one-matter rule. Changing an hourly matter to flat fee after finalized hourly invoices could charge both models. Fix `TimeEntry.matterId` and `Matter.billingType` at creation. Fee amounts and role overrides can still be replaced; drafts resolve current pricing and snapshots retain historical pricing. Keep IDs fixed too.

Evidence: [U07](ai-log.md#u07), [A07](ai-log.md#a07), [U12](ai-log.md#u12). Implementation: constructor types, runtime update patch validation, draft lookup, and snapshot tests.

## D05

**Minute cap as a typo guard — agreed.**

Allow integer minutes from 1 through 1440. The user's final rationale is a guard against a likely single-field typo such as 6000 for 60. Do not describe this as checking whether a worker's day is physically possible. Multiple entries can still exceed 1440 in total. Daily aggregation is outside scope because worker names are not reliable IDs.

Evidence: [U10](ai-log.md#u10), [A10](ai-log.md#a10), [A11](ai-log.md#a11), [U12](ai-log.md#u12). Implementation: `TimeEntry` validation, boundary tests, and the root README.

## D06

**Releasing draft reservations — agreed.**

Both draft and finalized invoices are active and reserve entries. The initial plan provided only a finalized-to-voided release path. Add `discardDraft(invoiceId)` to delete a draft and release its entry and flat-fee matter reservations without consuming a number. Add `removeEntry(invoiceId, entryId)` to release a selected draft entry. Neither operation applies to finalized or voided invoices. An empty flat-fee draft still reserves its matter until discarded.

Evidence: [U05](ai-log.md#u05), [A05](ai-log.md#a05). Implementation: `BillingService` lifecycle and reservation methods, draft release tests, and atomicity tests.

## D07

**Flat-fee invoices without time entries — agreed.**

The assistant initially required entries before any invoice could finalize. The user pointed out that flat fees can be billed upfront and time is a record, not the billing base. Require entries only for hourly invoice finalization. Flat-fee subtotal is the fee, and discounts apply to that fee. Time logged after flat-fee finalization is retained for recordkeeping and never invoiced.

Evidence: [A03](ai-log.md#a03), [U06](ai-log.md#u06), [A06](ai-log.md#a06). Implementation: `priceInvoice`, `BillingService.finalize`, flat-fee tests, and the root README. Selection of time recorded before finalization remains a display/API detail to settle.

## D08

**One non-void invoice per flat-fee matter — agreed scope decision.**

Retain at most one draft or finalized invoice per flat-fee matter. Installments and supplemental billing are outside scope; they would require a fee schedule absent from the spec. Discarding a draft permits invoicing the fee; voiding a finalized invoice permits invoicing it again. Voided history remains available.

This restriction originated in the assistant's plan, was challenged by the assistant during reassessment, and was explicitly accepted by the user as a scope decision.

Evidence: [A03](ai-log.md#a03), [A11](ai-log.md#a11), [U12](ai-log.md#u12). Implementation: draft creation and flat-fee matter reservations in `BillingService`, replacement tests, and the README scope table.

## D09

**Calendar validation and issue year — agreed.**

Validate the caller-supplied `YYYY-MM-DD` string as a real calendar date using `Date.UTC` and UTC getters. Derive the numbering year from the validated string, not local date getters. The user demonstrated how local `getFullYear()` can turn January 1 into the previous year in a negative-offset timezone.

Handle `Date.UTC`'s treatment of years 0 through 99 deliberately. The implementation supports years 0001 through 9999 and validates all three UTC components. Work dates do not choose invoice-number years.

Evidence: [U09](ai-log.md#u09), [A09](ai-log.md#a09), [U12](ai-log.md#u12). Implementation: `parseDate`, `formatNumber`, `BillingService.finalize`, and timezone and calendar regression tests. This is a preventative correction: no defective date implementation existed yet.

## D10

**Backdating permitted — earlier proposal dropped.**

The user initially proposed rejecting issue dates earlier than the last issued date. The assistant accepted and extended it to a threshold across all years. During reassessment the assistant identified this as an unrequested business policy that would block issuing a prior-year invoice after a newer-year invoice. The user then explicitly withdrew the restriction.

Validate issue-date syntax and calendar validity, but do not enforce chronological issuance. Sequences increase independently within each issue year and need not match date order. Do not implement a last-issued-date field.

Evidence: [U09](ai-log.md#u09), [A09](ai-log.md#a09), [A11](ai-log.md#a11), [U12](ai-log.md#u12), [A12](ai-log.md#a12). Implementation: absence of chronology checks in `finalize`, backdating regression tests, and README numbering explanation.

## D11

**Number allocation and retention — retained planning decision.**

Allocate the invoice number only on successful finalization. A draft has no number, discarding it creates no gap, and voiding retains the original number. Failed finalization must not advance the counter. Counters are per issue year and in memory for this module.

Evidence: [A03](ai-log.md#a03), [U05](ai-log.md#u05), [U12](ai-log.md#u12). Implementation: `BillingService.finalize`, yearly counters, void history, and numbering tests. D16 settles padding as a minimum of four digits; unsafe integer sequences are rejected before commit.

## D12

**Validation before commit — agreed.**

Immutability protects replacement of an individual entity but does not automatically coordinate multiple state changes. Finalization prepares the price, sequence, immutable snapshot, and new invoice before updating maps. Batch entry additions validate every candidate before reserving any. No validation, pricing, callbacks, or asynchronous work occurs after the first state change.

The user's supplied two-phase example is preserved verbatim in [U12](ai-log.md#u12). It is an illustration of ordering, not a complete implementation: finalization must still enforce hourly entry presence and the rest of the domain rules.

Evidence: [U08](ai-log.md#u08), [A08](ai-log.md#a08), [A11](ai-log.md#a11), [U12](ai-log.md#u12), [A12](ai-log.md#a12). Implementation: every multi-record mutation in `BillingService` and state-preservation regression tests.

## AI mistakes and how the flaws were found

| Mistake, omission, or invention | How it was noticed | Correction and status |
| --- | --- | --- |
| Integer internal storage was proposed without a precise integer input boundary. | The user tested `0.07 * 100` and `2.3 * 100` in Node and explained why integer checks fail and rounding can conceal excess precision. [U04](ai-log.md#u04) | Integer cents and whole percentages at the API boundary. Agreed. |
| Drafts reserved entries but had no way to release them without finalizing. | The user traced the lifecycle: only finalized invoices could be voided, so a forgotten draft trapped entries and possibly a flat-fee matter. [U05](ai-log.md#u05) | Add discard and entry removal. Agreed. |
| All invoice finalization required time entries. | The user compared that restriction with upfront flat-fee billing and spec item 5's recordkeeping purpose. [U06](ai-log.md#u06) | Only hourly invoices require entries. Agreed. |
| The plan allowed field edits without preserving matter and billing-model invariants. | The user constructed two counterexamples: move an entry already on a draft, or change a matter's type after hourly billing. [U07](ai-log.md#u07) | Fix the association and billing type at creation. Agreed. |
| Read-only views were described as preventing callers from bypassing locks. | The user showed that `(view as any).minutes = 0` or a plain-JS caller could mutate the underlying object. [U08](ai-log.md#u08) | Immutable objects, copied nested inputs, and replacement updates. Agreed. |
| The assistant accepted a backdating policy too readily and expanded it globally. | After the user challenged blanket agreement in [U11](ai-log.md#u11), the assistant identified the prior-year issuance counterexample; the user accepted it in [U12](ai-log.md#u12). | Drop chronology restrictions. Agreed. The original suggestion came from the user; the assistant's error was accepting and broadening it without questioning scope. |
| The discussion briefly treated the minute cap as a physical-plausibility rule. | The assistant pointed out that several individually valid entries could exceed a day; the user refined the actual purpose to typo detection and noted unreliable worker identity. [U12](ai-log.md#u12) | Keep the cap as a typo guard and exclude daily totals. Agreed. |

The timezone and atomicity discussions also prevented implementation errors. They should not be misreported as bugs found in running code: no implementation existed during this exchange. The assistant had already qualified the atomicity claim in [A08](ai-log.md#a08); the user later supplied the concrete two-phase pattern.

## D13

**Discount-first rounding — implemented following U15.**

Replace the original total-first proposal. Calculate the percentage discount exactly, round it half up to cents, then obtain total by subtraction. A five-cent subtotal at 50% gives a three-cent discount and two-cent total. The exact discounted total rounds down on that tie; both displayed values cannot round up and reconcile. This is a stated arithmetic policy, without asserting a legal rule.

Evidence: [U15](ai-log.md#u15), [A15](ai-log.md#a15). Implementation: `discountCents` and `priceInvoice` in [src/rules.ts](../src/rules.ts), and discount tests in [tests/rules.test.ts](../tests/rules.test.ts). Historical three-cent-total examples remain unchanged in raw AI messages.

## D14

**Pure pricing and compact layout — implemented following U15.**

Use [src/rules.ts](../src/rules.ts) for pure functions, [src/model.ts](../src/model.ts) for immutable models, and [src/billing.ts](../src/billing.ts) for the stateful service. `preview` calls `priceInvoice`; finalization uses the preview result. Pure-rule tests need no service fixture. Retain capitalized roles from the spec rather than changing labels as an incidental effect of copying sample code.

Evidence: [U15](ai-log.md#u15), [A15](ai-log.md#a15). Tests: [tests/rules.test.ts](../tests/rules.test.ts) and the preview/final consistency case in [tests/billing.test.ts](../tests/billing.test.ts).

## D15

**Generated internal IDs — implemented following U15.**

The service generates independent `matter-N`, `entry-N`, and `invoice-N` IDs. Validate and prepare before advancing each generator; failed creations consume no ID. Discarded IDs are not reused. Issued invoice numbers remain independent yearly sequences. Reject caller-supplied IDs on service creation methods; still reject duplicate entry selection. Model constructors can accept explicit IDs for detached pure-rule fixtures.

Evidence: [U15](ai-log.md#u15), [A16](ai-log.md#a16). Implementation: creation methods and `#nextId` in [src/billing.ts](../src/billing.ts). Tests cover deterministic sequences, failed creation, and duplicate selection.

## D16

**At least four sequence digits — implemented following U15.**

Permit `INV-2026-10000`; the displayed sequence has a minimum of four digits, not a maximum. Validate safe integer counter values before state changes. The service regression test issues and voids 10000 invoices to exercise the real numbering path.

Evidence: [U15](ai-log.md#u15). Implementation: `BillingService.finalize` and the invoice-10000 case in [tests/billing.test.ts](../tests/billing.test.ts).

## D17

**Review feedback challenged rather than copied blindly.**

The user's sample uses JS-number multiplication, which can lose precision even if its factors are safe integers. The implementation keeps `bigint` multiplication. The sample calendar helper does not handle the year-0–99 UTC behavior or compare the resulting year; the implementation uses a leap-safe reference year followed by `setUTCFullYear` and full component comparison.

Keep fractional-percent rejection tests: unsupported inputs still need validation. Replace obsolete read-only-view assumptions with runtime entity and snapshot mutation tests, rather than deleting runtime protection tests. The conflicting backdating-rejection test was clarified with the user and remains an acceptance test instead.

Evidence: [U15](ai-log.md#u15), [A15](ai-log.md#a15), [U16](ai-log.md#u16). The backdating clarification reaffirms D10.

## Current implementation map

| Decisions | Code | Verification |
| --- | --- | --- |
| D01, D02, D09, D13 | [src/rules.ts](../src/rules.ts), validated constructor inputs in [src/model.ts](../src/model.ts) | [tests/rules.test.ts](../tests/rules.test.ts) |
| D03, D04, D05 | Immutable constructors in [src/model.ts](../src/model.ts), replacement updates in [src/billing.ts](../src/billing.ts) | Runtime mutation, fixed-field, replacement, and minute boundary cases in both test files |
| D06, D07, D08 | Draft, flat-fee, record-only, and void operations in [src/billing.ts](../src/billing.ts) | [tests/billing.test.ts](../tests/billing.test.ts) |
| D10, D11, D12, D15, D16 | `finalize`, creation operations, `#nextId`, and derived entry ownership in [src/billing.ts](../src/billing.ts) | Backdating, counters, invoice 10000, failure-state, and generated-ID regressions |
| D14, D17 | [src/rules.ts](../src/rules.ts), [src/model.ts](../src/model.ts), [src/billing.ts](../src/billing.ts) | Pure-rule tests and preview/finalization consistency |
| All decisions | [README.md](../README.md) | Current decision table and usage examples |

## Additional prompt traceability

| Prompt | Use |
| --- | --- |
| [U14](ai-log.md#u14) | Authorization to implement the approved plan and keep the conversation log synchronized. |
| [U15](ai-log.md#u15) | D13–D17, compact source layout, pure-function tests, generated IDs, new README rows, and explicit review of sample-code limitations. |
| [U16](ai-log.md#u16) | Confirmation that backdating remains allowed despite the contradictory test suggestion. |
| [U17](ai-log.md#u17) | Public GitHub repository creation and push, recorded in the documentation index. |
| [U18](ai-log.md#u18) | Getting-started commands and a verified billing example; no change to business rules. |
| [U19](ai-log.md#u19) | [Run and test guide](run-test-guide.md): every public service operation, nine standalone examples, validation boundaries, expected errors, and 17 focused test commands. |
| [U20](ai-log.md#u20) | [Code explanation guide](code-explanation-guide.md): every production class and function, OOP approach, algorithms, types, lifecycle, and complexity. |
| [U21](ai-log.md#u21) | The explanation guide connects algorithm choices to the issues encountered, user corrections, rejected alternatives, and architecture tradeoffs; no new business rule was introduced. |

## Implementation choices available for review

The [technical plan](technical-plan.md#implementation-choices-available-for-review) and root README record choices for the remaining details, including Unicode code points, years 0001–9999, `bigint` outputs, error behavior, and explicit selection of pre-finalization flat-fee time. Time entries created after a flat-fee matter's first finalization remain record-only even if that invoice is later voided. Reservations are derived from active invoices rather than maintained in a second map.

## Implementation issue found during review

The first implementation of the exported `discountCents` helper validated the percentage but not the subtotal itself. A negative subtotal multiplied by zero became zero, so division validation missed the negative input. Invalid non-bigint inputs also produced an unhelpful mixed-type error. Four regression cases failed before the fix; explicit subtotal validation now rejects all four with a clear error. This was found by the assistant during implementation review, not by the user.

## Verification

`npm run check` passed strict type checking, all 110 Vitest cases across two files, and compilation. Compiled README examples also passed a Node smoke check. Development packages are pinned in the lockfile. No persistence or external service was added.
