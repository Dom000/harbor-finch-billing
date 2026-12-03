import { DEFAULT_RATES, fields, integer, parseDate, text } from "./rules.js";
import type { Pricing, Role } from "./rules.js";

export interface TimeEntryInput {
  id: string;
  matterId: string;
  workerName: string;
  role: Role;
  date: string;
  minutes: number;
  description: string;
}
export type EntryPatch = Partial<Omit<TimeEntryInput, "id" | "matterId">>;

export class TimeEntry implements Readonly<TimeEntryInput> {
  readonly id: string;
  readonly matterId: string;
  readonly workerName: string;
  readonly role: Role;
  readonly date: string;
  readonly minutes: number;
  readonly description: string;

  constructor(input: TimeEntryInput) {
    fields(input, [
      "id",
      "matterId",
      "workerName",
      "role",
      "date",
      "minutes",
      "description",
    ]);
    this.id = text(input.id, "Entry ID");
    this.matterId = text(input.matterId, "Matter ID");
    this.workerName = text(input.workerName, "Worker name");
    if (
      typeof input.role !== "string" ||
      !Object.hasOwn(DEFAULT_RATES, input.role)
    )
      throw new Error("Unknown worker role");
    this.role = input.role;
    parseDate(input.date);
    this.date = input.date;
    integer(input.minutes, "Minutes", 1, 1440);
    this.minutes = input.minutes;
    this.description = text(input.description, "Description", 200);
    Object.freeze(this);
  }
}

type Rates = Partial<Record<Role, number>>;
export type MatterDetails = { rateCents?: Rates } & (
  | { billingType: "hourly"; flatFeeCents?: never }
  | { billingType: "flatFee"; flatFeeCents: number }
);
export type MatterInput = { id: string } & MatterDetails;
export interface MatterPatch {
  rateCents?: Rates;
  flatFeeCents?: number;
}

export class Matter {
  readonly id: string;
  readonly billingType: "hourly" | "flatFee";
  readonly rateCents: Readonly<Record<Role, number>>;
  readonly flatFeeCents: number | undefined;

  constructor(input: MatterInput) {
    fields(input, ["id", "billingType", "rateCents", "flatFeeCents"]);
    this.id = text(input.id, "Matter ID");
    if (input.billingType !== "hourly" && input.billingType !== "flatFee")
      throw new Error("Unknown billing type");
    this.billingType = input.billingType;
    if (input.billingType === "flatFee")
      integer(input.flatFeeCents, "Flat fee cents");
    else if (input.flatFeeCents !== undefined)
      throw new Error("Hourly matters cannot have a flat fee");
    this.flatFeeCents = input.flatFeeCents;
    const overrides = input.rateCents === undefined ? {} : input.rateCents;
    fields(overrides, Object.keys(DEFAULT_RATES));
    for (const rate of Object.values(overrides)) integer(rate, "Rate cents");
    this.rateCents = Object.freeze({ ...DEFAULT_RATES, ...overrides });
    Object.freeze(this);
  }
}

export interface InvoiceInput {
  id: string;
  matterId: string;
  entryIds?: readonly string[];
  discountPercent?: number;
}
export type InvoiceState =
  | { readonly status: "draft" }
  | {
      readonly status: "finalized" | "voided";
      readonly number: string;
      readonly issueDate: string;
      readonly pricing: Pricing;
    };
export type FinalizedInvoice = Invoice & {
  readonly state: Extract<InvoiceState, { number: string }> & {
    readonly status: "finalized";
  };
};

export class Invoice {
  private constructor(
    readonly id: string,
    readonly matterId: string,
    readonly entryIds: readonly string[],
    readonly discountPercent: number,
    readonly state: InvoiceState,
  ) {
    this.entryIds = Object.freeze([...entryIds]);
    this.state = Object.freeze({ ...state });
    Object.freeze(this);
  }

  static draft(input: InvoiceInput): Invoice {
    fields(input, ["id", "matterId", "entryIds", "discountPercent"]);
    const id = text(input.id, "Invoice ID"),
      matterId = text(input.matterId, "Matter ID");
    const discount =
      input.discountPercent === undefined ? 0 : input.discountPercent;
    integer(discount, "Discount percent", 0, 100);
    const entries = input.entryIds === undefined ? [] : input.entryIds;
    if (!Array.isArray(entries)) throw new Error("Entry IDs must be an array");
    const entryIds = entries.map((entry) => text(entry, "Entry ID"));
    if (new Set(entryIds).size !== entryIds.length)
      throw new Error("Duplicate entry on invoice");
    return new Invoice(id, matterId, entryIds, discount, { status: "draft" });
  }

  withDraft(
    entryIds: readonly string[],
    discountPercent = this.discountPercent,
  ): Invoice {
    if (this.state.status !== "draft")
      throw new Error("Invoice must be a draft");
    return Invoice.draft({
      id: this.id,
      matterId: this.matterId,
      entryIds,
      discountPercent,
    });
  }

  toFinalized(
    number: string,
    issueDate: string,
    pricing: Pricing,
  ): FinalizedInvoice {
    if (this.state.status !== "draft")
      throw new Error("Invoice must be a draft");
    return new Invoice(
      this.id,
      this.matterId,
      this.entryIds,
      this.discountPercent,
      { status: "finalized", number, issueDate, pricing },
    ) as FinalizedInvoice;
  }

  toVoided(): Invoice {
    if (this.state.status !== "finalized")
      throw new Error("Only a finalized invoice can be voided");
    return new Invoice(
      this.id,
      this.matterId,
      this.entryIds,
      this.discountPercent,
      { ...this.state, status: "voided" },
    );
  }
}
