# Time and Billing AI Conversation Log

This log records the conversation from loading the caveman skill through the recorded project exchanges. User messages are lightly edited for spelling, punctuation, spacing, and readability. Their technical meaning and code examples are preserved. Assistant messages remain unchanged inside text fences. Message references are stable; timestamps are not invented.

The full original technical plan in [A03](#a03) is raw AI output for a key planning step. The [decision log](decision-log.md) explains what was kept, changed, dropped, and added, identifies AI mistakes, and maps corrections to code locations. The [technical plan](technical-plan.md) describes the current position; this transcript intentionally includes outdated positions.

Tool results, system context, and app events are outside this user and assistant transcript. User-visible clarification questions and submitted answers are included. Assistant turns with several visible messages retain them separately. The initial capture ended at U13; later exchanges are appended below.

## U01

User

Load caveman.

## A01

Assistant commentary

````text
I’ll load the caveman skill.
````

Assistant final response

````text
Loaded. Replies stay terse; technical details stay intact.
````

## U02

User

We're going to build a bare TypeScript project using OOP. I'll paste the spec below. Let's plan the approach, best practices, guidelines, and test cases from a senior software engineer's perspective.

## A02

Assistant

````text
Paste the spec. We’ll work through:

- Requirements, assumptions, and edge cases.
- OOP design: responsibilities, interfaces, composition versus inheritance.
- TypeScript setup and project structure with minimal dependencies.
- Implementation guidelines and error handling.
- Test cases covering normal behavior, boundaries, and failures.
- Implementation order and completion criteria.

Keep abstractions tied to requirements. Plan first; code after we agree.
````

## U03

User

Part 1. Build the module

Below is the spec for the time-and-billing module of a fictional solo law firm. Like most real specs, it is a draft and it is not perfect.

Time and Billing, spec v0.2 (Harbor & Finch Law, fictional)

1. An attorney or staff member records a time entry against a matter: who did the work (a name and a role), the matter, the date, the minutes worked, and a description.
2. The description is required and may be at most 200 characters. Minutes must be a whole number greater than 0.
3. Time is billed in tenths of an hour (6-minute increments), rounded up. Any entry longer than 0 minutes bills at least 0.1 hour.
4. Hourly rates by role: Partner $400, Associate $250, Paralegal $120. A matter can override the rate for a role.
5. A matter is either hourly or flat fee. Flat-fee matters record time entries but bill the flat fee, not the hours.
6. An invoice covers one matter. It lists its entries, a subtotal, an optional percentage discount (0 to 100) applied to the subtotal, and a total. Amounts are in US dollars and rounded to the nearest cent, with halves rounded up.
7. Invoice numbers look like `INV-2026-0001`: the year, then a number that counts up within that year.
8. Once an invoice is finalized, its entries cannot be changed. A finalized invoice can be voided, which frees its entries to be billed again.
9. A time entry can only be on one active invoice at a time.

Build:

1. A small set of classes (for example `TimeEntry`, `Matter`, `Invoice`, and whatever else your design needs) that implement the spec.
2. Validation that rejects bad input with clear errors.
3. Automated tests (pytest or unittest for Python, Vitest or Jest for TypeScript) covering the happy path, invalid input, rounding and the edge cases you find. Aim for tests that would catch a real mistake, not tests that only raise coverage.
4. A README (see below) with your design and decisions.

The spec has gaps and contradictions. Find them. A few things to think about: when exactly rounding happens, what a flat-fee matter's discount applies to, what happens to numbers when an invoice is voided, and what the "year" in an invoice number means near New Year. For each gap you find, write down the decision you made and why. We care more about a clear decision than about which way you decided.

Keep your solution small and readable. A focused 150 to 400 lines plus tests is plenty. We would rather read a clean small solution than a large one.

## A03

Assistant — full original plan and key raw AI output

````text
Use four classes, one place for billing rules, and integer money calculations. Keep the core independent of databases and HTTP.

The main risks are rounding, invoice ownership, and changing data after finalization.

**Proposed design**

| Class | Responsibility |
|---|---|
| `TimeEntry` | Identity, worker, role, matter, work date, minutes, description. |
| `Matter` | Identity, billing type, flat fee, and role rate overrides. |
| `Invoice` | Entry references, discount, lifecycle, finalized billing snapshot. |
| `BillingService` | Coordinates edits, entry reservations, finalization, voiding, and invoice numbering. |

Use a role union and a discriminated union for matter billing configuration. A flat-fee matter must have a fee; an hourly matter must not.

Prefer composition over inheritance. Partner, Associate, and Paralegal are rate categories; they do not need subclasses.

`BillingService` owns mutations that affect multiple objects. Return read-only views so callers cannot bypass invoice locks.

**Decisions for the draft spec**

These are proposed project rules, including choices the spec leaves open.

| Gap | Proposed decision and reason |
|---|---|
| Where time rounds | Round **each entry** up to six-minute units, then calculate its charge. Two one-minute entries bill 0.2 hours. |
| How money rounds | Store money as integer cents. Use exact integer arithmetic internally. Round each entry charge half up, then sum those charges. Invoice lines will reconcile with subtotal. |
| Discount precision | Accept percentages with at most two decimal places; represent them as integer basis points. Reject extra precision. |
| Discount rounding | Apply the discount to subtotal and round the resulting total once, half up. Displayed discount amount equals subtotal minus total. |
| Flat-fee subtotal | Use the matter’s flat fee. Recorded time remains visible but contributes no additional charge. Discount applies to the fee. |
| Repeated flat-fee invoices | Allow one non-void invoice per flat-fee matter. This prevents charging the entire fee repeatedly. Installments are outside scope. |
| Meaning of “active” | Both draft and finalized invoices reserve their entries. Voided invoices do not. |
| Editing drafts | Entries and discounts remain editable. Draft totals reflect current entry data and rates. |
| Finalization | Freeze entry contents, rates, charges, discount, and totals in a snapshot. Later matter changes cannot alter that invoice. |
| Voiding | Only finalized invoices can be voided. Release their entries, preserve the invoice snapshot, and retain its number. |
| Invoice numbering | Assign a number on successful finalization. Failed finalization consumes no number; voiding never recycles one. |
| Year boundary | Use an explicit invoice issue date, independent of work dates and machine timezone. Issue year selects the counter. |
| Empty invoices | Reject finalization without entries, including flat-fee invoices. Drafts may start empty. |
| Zero values | Allow zero rates and zero flat fees. Reject negative amounts. A 100% discount produces a valid zero total. |
| Dates and text | Require valid `YYYY-MM-DD` calendar dates. Trim names and descriptions; reject blank values. Count description length in Unicode code points. |
| Identity | Use IDs for matters, entries, and invoices. Names are labels and need not be unique. |

Number counters and reservations will be **in memory**. Restart persistence and coordination between multiple processes remain outside this module.

**Implementation guidelines**

- Enable TypeScript strict mode.
- Use Vitest with deterministic fixtures and explicit dates.
- Centralize rate defaults, validation, and rounding helpers.
- Validate complete operations before changing state.
- Report actionable errors, such as `Minutes must be a positive whole number`.
- Reject `NaN`, infinities, unsafe numeric inputs, unknown roles, and malformed dates.
- Avoid repositories, dependency injection frameworks, and generic billing strategies until requirements justify them.

The strongest invariant: **a failed operation leaves existing state unchanged.**

**Tests worth writing**

| Area | Cases that catch real mistakes |
|---|---|
| Time rounding | `1`, `6`, `7`, `60`, `61` minutes; two separate one-minute entries. |
| Default rates | Verify Partner, Associate, and Paralegal charges. |
| Overrides | Override affects only its matter and role; zero override works. |
| Money rounding | Override of `$100.05/hour`, six minutes, produces `$10.01`. |
| Discounts | Absent, 0%, fractional percentage, 100%, invalid values; `$0.05` discounted 50% totals `$0.03`. |
| Flat fees | Different recorded hours produce the same subtotal; discount reduces the fee. |
| Validation | Blank/overlong descriptions; fractional/nonpositive minutes; unknown roles; invalid dates and amounts. |
| Ownership | Duplicate entry IDs, wrong-matter entries, and entries already reserved elsewhere are rejected. |
| Finalization | Entry edits and invoice changes fail; later rate changes preserve finalized amounts. |
| Voiding | Entries become billable again; historical invoice stays unchanged; number remains consumed. |
| Numbering | Independent yearly counters; December/January boundary; work year differs from issue year. |
| Atomicity | Failed creation, entry replacement, or finalization leaves reservations and counters unchanged. |

**Build order**

1. Domain types, validation, and exact rounding.
2. Matters and time entries.
3. Draft invoices and entry reservations.
4. Finalization, snapshots, numbering, and voiding.
5. Focused tests and README documenting these decisions.

Target roughly 300–400 implementation lines, excluding tests. Let clear invariants determine the final size.
````

## U04

User

Storing cents internally doesn't help if inputs arrive as JS numbers in dollars or percentages. I checked in Node:

```javascript
0.07 * 100  → 7.000000000000001    Number.isInteger → false
2.3 * 100   → 229.99999999999997

```

So rejecting extra precision would reject 0.07% and 2.3%. If you patch that with `Math.round`, it quietly accepts 0.075%.

Instead, take integers at the API boundary. Use `rateCents`, `flatFeeCents`, and a whole-number `discountPercent` from 0 to 100, or `discountBps` if you need fractions. I'd drop fractional discounts since the spec doesn't ask for them and they add a parsing problem. What do you think?

## A04

Assistant

````text
Agreed. My proposal left the API boundary ambiguous. Integer inputs remove that problem.

Use:

- `rateCents` and `flatFeeCents`: nonnegative safe integers.
- `discountPercent`: a whole number from `0` to `100`, default `0`.
- `bigint` internally for multiplication and exact half-up rounding.

No dollar-to-cent conversion or fractional discount parsing inside the module. Document whole-percent discounts as a deliberate scope decision.

Update tests: accept `0`, `50`, `100`; reject `0.07`, `2.3`, `0.075`, negatives, values above `100`, `NaN`, and infinities.

Keep the rounding case: `$0.05` with a `50%` discount totals `$0.03`.
````

## U05

User

Another thing I noticed: drafts reserve entries, only finalized invoices can be voided, and nothing deletes a draft. An entry on a forgotten draft can never be billed. For a flat-fee matter, one forgotten draft blocks the matter for good.

Add `discardDraft(invoiceId)`. A draft has no number yet, so deleting it leaves no gap in the sequence. Also allow removing entries from a draft.

## A05

Assistant

````text
Agreed. Draft reservations need a release path.

Add:

- `discardDraft(invoiceId)`: only drafts; delete the draft and release all entry and flat-fee matter reservations. Consume no invoice number.
- `removeEntry(invoiceId, entryId)`: only drafts; release that entry and recalculate totals. Reject entries absent from the invoice.

An empty draft remains valid but cannot be finalized. For flat-fee matters, it still reserves the matter until discarded.

Tests should verify released entries can be added elsewhere, discarding frees a flat-fee matter, and both operations reject finalized or voided invoices. Failed operations must leave reservations unchanged.
````

## U06

User

Flat fees are usually billed upfront, before any time is logged. Spec item 5 treats time on a flat-fee matter as a record, not what gets billed. Require entries only for hourly invoices.

Say in the README that time logged after the flat-fee invoice is finalized is never invoiced because it's only a record.

## A06

Assistant

````text
Agreed. Update the rule:

- **Hourly invoices:** require at least one entry to finalize.
- **Flat-fee invoices:** may finalize with no entries; subtotal equals `flatFeeCents`.
- Later time entries remain valid records and never create additional charges.

README: “Time logged after a flat-fee invoice is finalized is retained for recordkeeping and is never invoiced.”

Tests: finalize an empty flat-fee invoice, reject an empty hourly invoice, and verify later time leaves the finalized fee and totals unchanged.
````

## U07

User

Two editable fields can already break the rules.

If an entry's matter changes while the entry sits on a draft, that invoice now holds another matter's entry. The wrong-matter check only runs when an entry is added. Make the matter fixed once the entry is created.

If a matter switches from hourly to flat fee after hourly invoices were finalized, the flat fee gets billed on top of them. Fix the billing type when the matter is created. The fee amount and rate overrides can still change. Drafts pick up the changes; snapshots don't.

## A07

Assistant

````text
Agreed. Make both immutable at creation:

- `TimeEntry.matterId`
- `Matter.billingType`

Enforce this through the update API and runtime encapsulation; TypeScript `readonly` alone is insufficient.

Allow fee and rate override edits. Drafts recalculate using current values; finalized and voided snapshots remain unchanged.

Tests should verify reassignment and billing-type changes are rejected, draft totals reflect pricing edits, and historical totals stay fixed.
````

## U08

User

Read-only types don't protect runtime data. `Readonly<T>` only exists at compile time. A cast like `(view as any).minutes = 0`, or a plain-JS caller, can still change the internal object. You'd need copies or freezing, plus a second set of view types.

Instead, make `TimeEntry` and `Matter` immutable. Validate in the constructor and call `Object.freeze(this)`. An edit becomes `updateEntry(id, patch)`: build a new validated entry, run the checks, then swap it in.

You can then hand out the real objects. A failed operation changes nothing automatically because nothing is swapped in until every check passes.

## A08

Assistant

````text
Agreed. Immutable entities simplify this design.

- Constructors validate, defensively copy nested inputs, freeze nested data, then call `Object.freeze(this)`. Freezing only `this` is shallow.
- `updateEntry(id, patch)` builds a replacement, checks invoice locks, then swaps it into storage.
- `updateMatter(id, patch)` follows the same pattern.
- Runtime patch validation rejects changes to IDs, `matterId`, and `billingType`.
- Drafts resolve current objects by ID. Finalized invoices retain immutable snapshots.

Replacement makes entity edits atomic. Reservation and numbering changes still need all checks completed before committing.

Tests should attempt mutation through `any`, mutate constructor inputs afterward, and verify rejected updates preserve objects, totals, and reservations.
````

## U09

User

Read the year from the date string, not the date object:

```csharp
TZ=America/New_York  new Date("2027-01-01").getFullYear()  → 2026

```

This is exactly the New Year bug the spec hints at. Take the year from the `YYYY-MM-DD` string. Check that it's a real calendar date with `Date.UTC` and the `getUTC*` methods.

Also, the caller chooses the issue date, so nothing stops backdating. INV-2026-0006 could be dated March after INV-2026-0005 was dated November. Reject an issue date earlier than the last one issued.

## A09

Assistant

````text
Agreed. Invoice numbering must use the validated date string.

- Validate exact `YYYY-MM-DD` format and calendar validity using `Date.UTC` and UTC getters.
- Handle `Date.UTC`’s special treatment of years `00–99`.
- Extract the numbering year from `issueDate.slice(0, 4)`.
- At finalization, reject dates earlier than the last successfully issued date **across all years**. Same-day invoices are allowed.
- Voiding never rolls back that date or the yearly counter. Failed finalization advances neither.

Validated, fixed-width date strings compare chronologically, so no timezone conversion is needed for ordering.

Tests: January 1 under different timezones, leap days, invalid dates, same-day issuance, backdating, year rollover, and backdating after voiding.
````

## U10

User

Minutes need an upper limit. One entry covers one date, so more than 1440 minutes is impossible. Under your rules, typing 6000 instead of 60 bills a partner $40,000 and passes validation. Cap entries at 1440.

## A10

Assistant

````text
Agreed. Require `minutes` to be an integer from **1 to 1440 inclusive**.

Error: `Minutes must be a whole number between 1 and 1440`.

Test `1` and `1440` as valid; reject `0`, `1441`, `6000`, fractions, `NaN`, and infinities.

Document this as a per-entry limit. Combined daily time across entries remains unrestricted.
````

## U11

User

Do you just agree with everything? Can you question my reasoning and ideas?

## A11

Assistant

````text
I’ve been too quick to agree. I should have separated fixes from new business rules and challenged their costs.

Here’s where I should have pushed back:

- **The 1440-minute cap is useful validation, but incomplete.** Five entries of 1000 minutes still pass. If the rule is physical plausibility, enforce a daily total per worker. That requires stable worker IDs; names aren’t reliable identities. For this small module, I’d keep the per-entry cap and explicitly exclude daily aggregation.

- **Rejecting backdated invoices adds a business rule the spec never requested.** Sequential numbers don’t necessarily imply chronological issue dates. A global restriction also prevents issuing a prior-year invoice after issuing one this year. I’d omit that restriction unless chronological issuance is an explicit requirement. The timezone bug needs fixing independently.

- **Immutability doesn’t automatically make an operation atomic.** It protects entity replacement. Reserving entries, assigning a number, and updating invoice state can still partially succeed. Those changes need validation before a coordinated commit.

- **“One non-void invoice per flat-fee matter” was my own restrictive assumption.** It excludes installments and supplemental billing. Reasonable for this exercise, but it needs a documented scope decision.

Your integer-input proposal is strong: it removes conversion ambiguity without adding machinery. Fixing an entry’s matter and a matter’s billing type also protects clear invariants cheaply.

My job is to explain those distinctions before accepting a change. I wasn’t doing that consistently.
````

## U12

User

You're right on three of the four, and I accept your conclusion on the fourth.

I agree on the daily cap, with one change to the reason. The per-entry cap catches a typo in one field, like 6000 typed for 60. It isn't about whether a day's total is physically possible. Explain that in the README so nobody reads it as a plausibility check. Leave out daily totals because workers are identified by name, which isn't a reliable ID for adding up a person's entries.

I was wrong about rejecting backdated invoices. That's a business policy, not input validation, and the spec doesn't ask for it. A single rule across all years would also block a valid prior-year invoice. Treat the issue date as trusted input. Say in the README that numbers increase within an issue year but don't have to follow date order.

You're correct about immutability and atomicity. I overstated it. Immutability only covers swapping one entity for another. Finalization changes the counter, invoice state, and snapshot together. Adding entries changes reservations. Those need two phases:

```ts
finalize(invoiceId: string, issueDate: string): FinalizedInvoice {
  // Phase 1: validate and compute. Nothing is mutated here, so anything may throw.
  const inv = this.requireDraft(invoiceId);
  const { year } = parseDate(issueDate);
  const priced = priceInvoice(this.requireMatter(inv.matterId), this.entriesOf(inv), inv.discountPercent);
  const seq = (this.counters.get(year) ?? 0) + 1;
  const final = inv.toFinalized(formatNumber(year, seq), issueDate, priced); // a new frozen object

  // Phase 2: commit. Plain assignments only, nothing here can throw.
  this.counters.set(year, seq);
  this.invoices.set(invoiceId, final);
  return final;
}

```

The rule is no validation or pricing calls after the first state change. Immutability still helps because new values are built in phase 1, leaving phase 2 with a few `Map.set` calls. Atomicity tests should check that counters and reservations are unchanged after a failed operation.

Keep one non-void invoice per flat-fee matter and record it as a scope decision. With `discardDraft` and void available, it can't leave a matter stuck. A README row could say:

A flat-fee matter has at most one non-void invoice, so the fee is billed once. Installments and supplemental billing are out of scope. They would need a fee schedule, which the spec doesn't define. Voiding or discarding the invoice lets the fee be billed again.

So far, we've settled on:

- Integer cents, whole percentages, and integer inputs at the API boundary.
- An entry's matter and a matter's billing type fixed at creation.
- A per-entry 1440-minute cap as a typo guard.
- Discarding drafts.
- Reading the year from the date string.
- Validating everything before committing.
- One flat-fee invoice, documented as a scope decision.

## A12

Assistant

````text
These decisions form a coherent scope. Keep them.

Two details to tighten:

- **“Trusted issue date” means no chronology restriction.** Still validate its format and calendar validity.
- **The two-phase rule applies to every multi-object operation.** Adding several entries must validate the entire batch before reserving any. Commit code must stay synchronous, with no callbacks, validation, or pricing.

One correction to the README wording: discarding a draft lets the fee **be invoiced**; voiding a finalized invoice lets it **be invoiced again**. A discarded draft never billed anything.

Add these regression tests:

- Issue November’s invoice, then March’s in the same year. Both succeed; March gets the next number.
- Issue a new-year invoice, then a prior-year invoice. Each uses its own year’s counter.
- Add a batch containing one available entry and one reserved entry. Failure reserves neither additional entry.
- Fail finalization, correct the input, then retry. The next number remains available.
- Discard or void a flat-fee invoice, then create its replacement.

The README should describe the 1440-minute limit explicitly as a typo guard and explain why daily worker totals remain outside scope.
````

## U13

User

How are you keeping track of all this technical planning? Create a plan or docs folder so I can revisit the technical disputes and decisions.

Also create an AI log of our conversations: what you proposed, what I challenged or corrected, what stands, and where each decision will be used in the code. Include my prompts and where you used them.

Include your raw output for at least one key step, a short table of what you kept, changed, dropped, and added with reasons, and at least two things you got wrong, missed, or invented. Explain how I noticed each flaw.

## A13

Assistant commentary

````text
I’ve tracked this in chat so far. I’ll create a docs folder with the plan, decision history, and verbatim conversation log.
````

Assistant commentary

````text
The workspace is empty. I’ll separate agreed rules from open proposals and link each correction to your original prompt.

I’m using the write-page skill’s documentation guidance, keeping everything in local files.
````

Assistant commentary

````text
The files now contain 13 user prompts, 12 assistant turns, and seven documented mistakes or omissions.

Each correction links to its source prompt and planned code location. Local links and transcript structure checks pass.
````

Assistant final response

````text
Created [docs/](/Users/user/Desktop/projects/personal/protomated-assesment/docs/README.md) with:

- [Technical plan](/Users/user/Desktop/projects/personal/protomated-assesment/docs/technical-plan.md): current rules, open choices, architecture, and tests.
- [Decision log](/Users/user/Desktop/projects/personal/protomated-assesment/docs/decision-log.md): disputes, corrections, kept/changed/dropped/added table, and planned code mappings.
- [AI log](/Users/user/Desktop/projects/personal/protomated-assesment/docs/ai-log.md): verbatim conversation through your request, including my full original plan.

Recorded seven mistakes or omissions and how each surfaced. Code mappings are explicitly marked as planned.

Checked all 90 local links. No application code added.
````

## U14

User

Alright, looks good so far. I approve the technical plan and business logic. Start implementation while I review the rest of your proposals. Don't forget to sync our conversations in the AI log Markdown file.

## A14

Assistant commentary

````text
I’ll implement the approved rules, run the tests, and update the AI log with this exchange.
````

Assistant commentary

````text
I’ll derive entry reservations from active invoices, avoiding a separate reservation map that could drift out of sync.

For the remaining API details, calculated cents will use `bigint`; I’ll document each choice.
````

## U15

User

Here are my final review findings and corrections. Challenge my opinions where you see a problem.

Put the billing math in pure functions rather than `BillingService`. One place for billing rules makes sense, but it should be a module with no state. Both draft totals and finalization should call `priceInvoice(matter, entries, discount)`. Their totals will match, rounding tests won't need a service setup, and `BillingService` can focus on maps, checks across objects, and counters.

For discount rounding, explain that one of the two amounts rounds down. With a $0.05 subtotal and a 50% discount, the exact discount and total are both 2.5 cents. If the total rounds up, the displayed discount is 2 cents, and vice versa.

I'd round the discount and get the total by subtraction, so the total itself is never rounded. That gives the tie to the client. Unclear fee terms are usually read against the lawyer, and the firm already wins every tie on time rounding. Your version is defensible too; just document that the other amount rounds down. If you switch, the test changes from $0.03 to $0.02.

Generate IDs in the service, such as `entry-1` and `entry-2`, instead of letting callers choose them. Tests stay deterministic and you can drop a uniqueness check. Keep the check for the same entry passed twice in one list.

The invoice format shows four digits. I'd allow `INV-2026-10000` and pad to at least four digits.

Here's a suggested layout of about 300 lines:

```bash
src/rules.ts    rates, rounding, pricing, date/text validation (pure, ~90)
src/model.ts    TimeEntry, Matter (immutable), Invoice (state machine) (~110)
src/billing.ts  BillingService: maps, reservations, counters (~120)
test/rules.test.ts, test/billing.test.ts, README.md

```

```ts
export type Role = 'partner' | 'associate' | 'paralegal';
export const DEFAULT_RATE_CENTS: Record<Role, number> = {
  partner: 40_000, associate: 25_000, paralegal: 12_000,
};

export const billableTenths = (minutes: number) => Math.ceil(minutes / 6);

// n / d rounded half up; n, d are non-negative safe integers
export function divHalfUp(n: number, d: number): number {
  const q = Math.floor(n / d);
  return 2 * (n - q * d) >= d ? q + 1 : q;
}

export const lineCents = (tenths: number, rateCents: number) =>
  divHalfUp(tenths * rateCents, 10);

export const discountCents = (subtotal: number, percent: number) =>
  divHalfUp(subtotal * percent, 100);

export function parseDate(s: string): { iso: string; year: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new ValidationError(`Date must be YYYY-MM-DD, got "${s}"`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
    throw new ValidationError(`"${s}" is not a real calendar date`);
  return { iso: s, year: y };
}

```

Add these tests:

- `discardDraft` frees its entries and uses no invoice number.
- A flat-fee invoice can finalize without entries.
- Changing an entry's matter is rejected.
- Changing a matter's billing type is rejected.
- 1440 minutes is accepted and 1441 is rejected.
- A backdated issue date is rejected.
- An invoice issued on `2027-01-01` gets `INV-2027-0001`.
- A draft's total equals its total after finalizing.

Drop the read-only view tests since the views go away. Also drop the fractional discount cases if you switch to whole percentages.

Each new rule needs a row in the README's decisions table. Send the code when it's ready and I'll review it the same way.

## A15

Assistant commentary

````text
Pure pricing is already separate from the service. I’ll adopt discount-first rounding and allow sequence numbers beyond four digits.

Three corrections to your suggestions:

- Safe integer inputs can still overflow during multiplication; I’ll keep `bigint` arithmetic.
- The date helper needs to handle `Date.UTC`’s years 0–99 behavior and validate the year too.
- Fractional discounts still need rejection tests, and runtime mutation tests still protect the immutable models.
````

Assistant user-visible clarification question

````text
Your new test list rejects backdated issue dates, but we previously agreed to allow them. Which policy should the implementation use?
````

Options shown in order

````text
Keep backdating allowed, as previously agreed
Change policy to reject backdating
````

## U16

User submitted clarification answer

Keep backdating allowed, as previously agreed.

## A16

Assistant commentary

````text
Backdating stays allowed, as confirmed. I’ll generate IDs in the service too, advancing those counters only after validation succeeds.

The dependency install hit a DNS restriction. I’m retrying with network access while I finish the tests.
````

Assistant commentary

````text
The core and regression tests are written. Pricing uses the shared pure function, discount ties favor the client, and IDs come from the service.

The first check found a TypeScript configuration issue with Node types. I’m fixing that before running the suite.
````

Assistant commentary

````text
All 106 tests pass, along with strict type checking and the build. The implementation is 362 source lines.

I’m now syncing the README, decision history, and conversation log. They’ll record the discount change and your confirmation that backdating remains allowed.
````

Assistant commentary

````text
The docs and conversation log now include your latest review and the backdating clarification.

Final review found one helper edge case: a negative subtotal with a 0% discount escaped validation. I’m adding a regression test and fixing that before the last check.
````

Assistant final response

````text
Implemented.

- [rules.ts](/Users/user/Desktop/projects/personal/protomated-assesment/src/rules.ts): pure pricing and exact rounding.
- [model.ts](/Users/user/Desktop/projects/personal/protomated-assesment/src/model.ts): immutable entities and invoice states.
- [billing.ts](/Users/user/Desktop/projects/personal/protomated-assesment/src/billing.ts): IDs, drafts, reservations, finalization, voids, and counters.
- [README.md](/Users/user/Desktop/projects/personal/protomated-assesment/README.md): usage and business decisions.

`npm run check` passes: **110 tests**, strict type checking, and build. Compiled README examples also pass.

Backdating remains allowed. [AI log](/Users/user/Desktop/projects/personal/protomated-assesment/docs/ai-log.md) and [decision log](/Users/user/Desktop/projects/personal/protomated-assesment/docs/decision-log.md) are synced, including your latest corrections.
````

## U17

User

Create a public Git repository and push the changes.

## A17

Assistant commentary

````text
I’ll check the files and GitHub login, then create a public repo and push the project.
````

Assistant commentary

````text
GitHub login works with network access. I’ll publish as `Dom000/harbor-finch-billing`, matching the package name.

Source, tests, and docs will be included. Dependencies, build output, and caches are ignored.
````

Assistant commentary

````text
The public repo is created and `main` is pushed. All 110 tests, type checking, and build pass.

I’m syncing the publication record and verifying the remote commit.
````

Assistant final response

````text
Created and pushed to [Dom000/harbor-finch-billing](https://github.com/Dom000/harbor-finch-billing).

Public repository; `main` is synced. All 110 tests, type checking, and build pass.
````

## U24

User

What about the HTML artifact?

## A24

Assistant commentary

````text
I’ll check the project for an HTML artifact.
````

Assistant final response

````text
I haven’t created an HTML artifact yet. Do you mean an interactive billing demo or an HTML version of the explanation guide?
````
