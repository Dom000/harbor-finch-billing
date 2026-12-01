import { fields, integer, parseDate, priceInvoice } from "./rules.js";
import type { Pricing } from "./rules.js";
import { Invoice, Matter, TimeEntry } from "./model.js";
import type {
  EntryPatch,
  FinalizedInvoice,
  InvoiceInput,
  MatterDetails,
  MatterInput,
  MatterPatch,
  TimeEntryInput,
} from "./model.js";

function requireValue<T>(map: Map<string, T>, id: string, label: string): T {
  const value = map.get(id);
  if (!value) throw new Error(`${label} not found: ${String(id)}`);
  return value;
}

export class BillingService {
  #matters = new Map<string, Matter>();
  #entries = new Map<string, TimeEntry>();
  #invoices = new Map<string, Invoice>();
  #counters = new Map<string, number>();
  #recordOnly = new Set<string>();
  #ids = { matter: 0, entry: 0, invoice: 0 };

  getMatter(id: string): Matter {
    return requireValue(this.#matters, id, "Matter");
  }
  getEntry(id: string): TimeEntry {
    return requireValue(this.#entries, id, "Entry");
  }
  getInvoice(id: string): Invoice {
    return requireValue(this.#invoices, id, "Invoice");
  }

  createMatter(input: MatterDetails): Matter {
    fields(input, ["billingType", "flatFeeCents", "rateCents"]);
    const matter = new Matter({ ...input, id: this.#nextId("matter") });
    this.#ids.matter += 1;
    this.#matters.set(matter.id, matter);
    return matter;
  }

  updateMatter(id: string, patch: MatterPatch): Matter {
    fields(patch, ["rateCents", "flatFeeCents"]);
    const current = this.getMatter(id);
    if (patch.rateCents !== undefined)
      fields(patch.rateCents, Object.keys(current.rateCents));
    const matter = new Matter({
      ...current,
      ...patch,
      rateCents: { ...current.rateCents, ...patch.rateCents },
    } as MatterInput);
    this.#matters.set(id, matter);
    return matter;
  }

  createEntry(input: Omit<TimeEntryInput, "id">): TimeEntry {
    fields(input, [
      "matterId",
      "workerName",
      "role",
      "date",
      "minutes",
      "description",
    ]);
    const entry = new TimeEntry({ ...input, id: this.#nextId("entry") }),
      matter = this.getMatter(entry.matterId);
    const recordOnly =
      matter.billingType === "flatFee" &&
      [...this.#invoices.values()].some(
        (inv) => inv.matterId === matter.id && inv.state.status !== "draft",
      );
    this.#ids.entry += 1;
    this.#entries.set(entry.id, entry);
    if (recordOnly) this.#recordOnly.add(entry.id);
    return entry;
  }

  updateEntry(id: string, patch: EntryPatch): TimeEntry {
    fields(patch, ["workerName", "role", "date", "minutes", "description"]);
    const entry = new TimeEntry({ ...this.getEntry(id), ...patch });
    if (this.#owner(id)?.state.status === "finalized")
      throw new Error("Entry belongs to a finalized invoice");
    this.#entries.set(id, entry);
    return entry;
  }

  createDraftInvoice(input: Omit<InvoiceInput, "id">): Invoice {
    fields(input, ["matterId", "entryIds", "discountPercent"]);
    const invoice = Invoice.draft({ ...input, id: this.#nextId("invoice") }),
      matter = this.getMatter(invoice.matterId);
    if (
      matter.billingType === "flatFee" &&
      [...this.#invoices.values()].some(
        (inv) => inv.matterId === matter.id && inv.state.status !== "voided",
      )
    ) {
      throw new Error("Flat-fee matter already has an active invoice");
    }
    this.#validateEntries(invoice);
    this.#ids.invoice += 1;
    this.#invoices.set(invoice.id, invoice);
    return invoice;
  }

  addEntries(invoiceId: string, entryIds: readonly string[]): Invoice {
    const current = this.#requireDraft(invoiceId);
    if (!Array.isArray(entryIds)) throw new Error("Entry IDs must be an array");
    const invoice = current.withDraft([...current.entryIds, ...entryIds]);
    this.#validateEntries(invoice);
    this.#invoices.set(invoiceId, invoice);
    return invoice;
  }

  removeEntry(invoiceId: string, entryId: string): Invoice {
    const current = this.#requireDraft(invoiceId);
    if (!current.entryIds.includes(entryId))
      throw new Error("Entry is not on this invoice");
    const invoice = current.withDraft(
      current.entryIds.filter((id) => id !== entryId),
    );
    this.#invoices.set(invoiceId, invoice);
    return invoice;
  }

  setDiscount(invoiceId: string, discountPercent: number): Invoice {
    const current = this.#requireDraft(invoiceId);
    const invoice = current.withDraft(current.entryIds, discountPercent);
    this.#invoices.set(invoiceId, invoice);
    return invoice;
  }

  discardDraft(invoiceId: string): void {
    this.#requireDraft(invoiceId);
    this.#invoices.delete(invoiceId);
  }

  preview(invoiceId: string): Pricing {
    const invoice = this.getInvoice(invoiceId);
    return invoice.state.status === "draft"
      ? priceInvoice(
          this.getMatter(invoice.matterId),
          invoice.entryIds.map((id) => this.getEntry(id)),
          invoice.discountPercent,
        )
      : invoice.state.pricing;
  }

  finalize(invoiceId: string, issueDate: string): FinalizedInvoice {
    const current = this.#requireDraft(invoiceId),
      { year } = parseDate(issueDate);
    if (
      this.getMatter(current.matterId).billingType === "hourly" &&
      current.entryIds.length === 0
    ) {
      throw new Error("Hourly invoices require at least one entry");
    }
    const pricing = this.preview(invoiceId),
      seq = (this.#counters.get(year) ?? 0) + 1;
    integer(seq, "Invoice sequence", 1);
    const invoice = current.toFinalized(
      `INV-${year}-${String(seq).padStart(4, "0")}`,
      issueDate,
      pricing,
    );
    // Commit only after every validation, calculation, and replacement construction succeeds.
    this.#counters.set(year, seq);
    this.#invoices.set(invoiceId, invoice);
    return invoice;
  }

  voidInvoice(invoiceId: string): Invoice {
    const invoice = this.getInvoice(invoiceId).toVoided();
    this.#invoices.set(invoiceId, invoice);
    return invoice;
  }

  #requireDraft(id: string): Invoice {
    const invoice = this.getInvoice(id);
    if (invoice.state.status !== "draft")
      throw new Error("Invoice must be a draft");
    return invoice;
  }

  #nextId(kind: "matter" | "entry" | "invoice"): string {
    const seq = this.#ids[kind] + 1;
    integer(seq, `${kind} ID sequence`, 1);
    return `${kind}-${seq}`;
  }

  #owner(entryId: string): Invoice | undefined {
    return [...this.#invoices.values()].find(
      (inv) => inv.state.status !== "voided" && inv.entryIds.includes(entryId),
    );
  }

  #validateEntries(invoice: Invoice): void {
    for (const id of invoice.entryIds) {
      const entry = this.getEntry(id),
        owner = this.#owner(id);
      if (entry.matterId !== invoice.matterId)
        throw new Error("Entry belongs to a different matter");
      if (owner && owner.id !== invoice.id)
        throw new Error("Entry already belongs to an active invoice");
      if (this.#recordOnly.has(id))
        throw new Error(
          "Time logged after flat-fee finalization is record-only",
        );
    }
  }
}
