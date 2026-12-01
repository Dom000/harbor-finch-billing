import { execFileSync } from "node:child_process";
import { describe, expect, test } from "vitest";
import { BillingService } from "../src/index.js";
import type {
  EntryPatch,
  MatterDetails,
  TimeEntryInput,
} from "../src/index.js";

function setup(config: MatterDetails = { billingType: "hourly" }) {
  const billing = new BillingService(),
    matter = billing.createMatter(config);
  const addEntry = (patch: Partial<Omit<TimeEntryInput, "id">> = {}) =>
    billing.createEntry({
      matterId: matter.id,
      workerName: "Alex Finch",
      role: "Partner",
      date: "2026-11-28",
      minutes: 6,
      description: "Review agreement",
      ...patch,
    });
  const draft = (entryIds: readonly string[] = [], discountPercent = 0) =>
    billing.createDraftInvoice({
      matterId: matter.id,
      entryIds,
      discountPercent,
    });
  return { billing, matter, addEntry, draft };
}

describe("drafts, replacements, and reservations", () => {
  test("draft pricing equals final pricing and historical values survive later changes", () => {
    const { billing, matter, addEntry, draft } = setup();
    const entry = addEntry({ minutes: 7 }),
      inv = draft([entry.id], 10);
    billing.updateMatter(matter.id, { rateCents: { Partner: 10005 } });
    billing.updateEntry(entry.id, {
      minutes: 6,
      description: "Updated review",
    });
    const preview = billing.preview(inv.id),
      final = billing.finalize(inv.id, "2026-11-28");
    expect(preview.totalCents).toBe(901n);
    expect(final.state.pricing).toEqual(preview);
    billing.updateMatter(matter.id, { rateCents: { Partner: 50000 } });
    expect(billing.preview(inv.id)).toBe(final.state.pricing);
    expect(billing.getEntry(entry.id)).not.toBe(entry);
    expect(entry.description).toBe("Review agreement");
    expect(() => billing.updateEntry(entry.id, { minutes: 12 })).toThrow(
      "finalized",
    );
  });

  test("failed entity updates preserve objects and draft prices", () => {
    const { billing, matter, addEntry, draft } = setup();
    const entry = addEntry(),
      inv = draft([entry.id]),
      before = billing.preview(inv.id);
    expect(() => billing.updateEntry(entry.id, { minutes: 0 })).toThrow(
      "Minutes",
    );
    expect(() =>
      billing.updateMatter(matter.id, { rateCents: { Partner: -1 } }),
    ).toThrow("Rate cents");
    expect(billing.getEntry(entry.id)).toBe(entry);
    expect(billing.getMatter(matter.id)).toBe(matter);
    expect(billing.preview(inv.id)).toEqual(before);
  });

  test.each(["id", "matterId"])(
    "rejects entry patch field %s at runtime",
    (field) => {
      const { billing, addEntry } = setup();
      const entry = addEntry();
      expect(() =>
        billing.updateEntry(entry.id, { [field]: "other" } as EntryPatch),
      ).toThrow(field);
      expect(billing.getEntry(entry.id)).toBe(entry);
    },
  );

  test("rejects billing-type and matter-ID edits at runtime", () => {
    const { billing, matter } = setup();
    expect(() =>
      billing.updateMatter(matter.id, { billingType: "flatFee" } as never),
    ).toThrow("billingType");
    expect(() =>
      billing.updateMatter(matter.id, { id: "other" } as never),
    ).toThrow("id");
    expect(() => billing.updateMatter(matter.id, { flatFeeCents: 10 })).toThrow(
      "cannot have",
    );
    expect(billing.getMatter(matter.id)).toBe(matter);
  });

  test("drafts reserve entries, and removal and discard release them without consuming a number", () => {
    const { billing, addEntry, draft } = setup();
    const first = addEntry(),
      second = addEntry(),
      abandoned = draft([first.id, second.id]);
    expect(() => draft([first.id])).toThrow("active invoice");
    billing.removeEntry(abandoned.id, first.id);
    const replacement = draft([first.id]);
    expect(billing.preview(abandoned.id).subtotalCents).toBe(4000n);
    billing.discardDraft(abandoned.id);
    expect(() => billing.getInvoice(abandoned.id)).toThrow("not found");
    billing.addEntries(replacement.id, [second.id]);
    expect(billing.finalize(replacement.id, "2026-11-28").state.number).toBe(
      "INV-2026-0001",
    );
  });

  test("validates the entire entry batch before committing any reservation", () => {
    const { billing, addEntry, draft } = setup();
    const available = addEntry(),
      reserved = addEntry(),
      owner = draft([reserved.id]),
      target = draft();
    expect(() =>
      billing.addEntries(target.id, [available.id, reserved.id]),
    ).toThrow("active invoice");
    expect(billing.getInvoice(target.id)).toBe(target);
    expect(billing.getInvoice(owner.id)).toBe(owner);
    expect(draft([available.id]).entryIds).toEqual([available.id]);
    expect(() => draft([reserved.id])).toThrow("active invoice");
  });

  test("failed draft creation reserves nothing and consumes no generated ID", () => {
    const { billing, matter, addEntry, draft } = setup();
    const available = addEntry(),
      other = billing.createMatter({ billingType: "hourly" });
    const wrong = addEntry({ matterId: other.id });
    expect(() => draft([available.id, wrong.id])).toThrow("different matter");
    expect(() => draft([available.id, available.id])).toThrow("Duplicate");
    const valid = draft([available.id]);
    expect(valid.id).toBe("invoice-1");
    expect(
      billing.createDraftInvoice({ matterId: other.id, entryIds: [wrong.id] })
        .id,
    ).toBe("invoice-2");
    expect(billing.getMatter(matter.id)).toBe(matter);
  });

  test("duplicate additions and absent removals preserve the draft", () => {
    const { billing, addEntry, draft } = setup();
    const entry = addEntry(),
      inv = draft([entry.id]);
    expect(() => billing.addEntries(inv.id, [entry.id])).toThrow("Duplicate");
    expect(() => billing.removeEntry(inv.id, "missing")).toThrow(
      "not on this invoice",
    );
    expect(billing.getInvoice(inv.id)).toBe(inv);
  });

  test("discount edits are validated and reflected in current draft prices", () => {
    const { billing, addEntry, draft } = setup();
    const inv = draft([addEntry().id]);
    billing.setDiscount(inv.id, 25);
    expect(billing.preview(inv.id).totalCents).toBe(3000n);
    const before = billing.getInvoice(inv.id);
    expect(() => billing.setDiscount(inv.id, 2.3)).toThrow("Discount");
    expect(billing.getInvoice(inv.id)).toBe(before);
    billing.setDiscount(inv.id, 100);
    expect(
      billing.finalize(inv.id, "2026-11-28").state.pricing.totalCents,
    ).toBe(0n);
  });

  test("voiding releases entries while preserving historical data after rebilling", () => {
    const { billing, addEntry, draft } = setup();
    const entry = addEntry(),
      inv = draft([entry.id]),
      final = billing.finalize(inv.id, "2026-11-28");
    const historical = final.state.pricing;
    const voided = billing.voidInvoice(inv.id);
    billing.updateEntry(entry.id, { minutes: 12, description: "Revised work" });
    const replacement = draft([entry.id]);
    expect(billing.preview(replacement.id).totalCents).toBe(8000n);
    expect(billing.preview(voided.id)).toBe(historical);
    expect(historical.lines[0]?.entry.minutes).toBe(6);
    expect(billing.finalize(replacement.id, "2026-11-28").state.number).toBe(
      "INV-2026-0002",
    );
    expect(final.state.status).toBe("finalized");
    expect(billing.getInvoice(inv.id).state.status).toBe("voided");
  });

  test.each(["finalized", "voided"] as const)(
    "rejects draft operations on a %s invoice",
    (state) => {
      const { billing, addEntry, draft } = setup();
      const entry = addEntry(),
        inv = draft([entry.id]);
      billing.finalize(inv.id, "2026-11-28");
      if (state === "voided") billing.voidInvoice(inv.id);
      const before = billing.getInvoice(inv.id);
      expect(() => billing.addEntries(inv.id, [])).toThrow("draft");
      expect(() => billing.removeEntry(inv.id, entry.id)).toThrow("draft");
      expect(() => billing.discardDraft(inv.id)).toThrow("draft");
      expect(() => billing.setDiscount(inv.id, 0)).toThrow("draft");
      expect(() => billing.finalize(inv.id, "2026-11-28")).toThrow("draft");
      expect(billing.getInvoice(inv.id)).toBe(before);
      if (state === "voided")
        expect(() => billing.voidInvoice(inv.id)).toThrow("finalized");
    },
  );

  test("returned invoice arrays and pricing snapshots resist runtime mutation", () => {
    const { billing, addEntry, draft } = setup();
    const ids = [addEntry().id],
      inv = draft(ids);
    ids.length = 0;
    expect(inv.entryIds).toHaveLength(1);
    expect(Reflect.set(inv.entryIds, "0", "other")).toBe(false);
    const final = billing.finalize(inv.id, "2026-11-28"),
      pricing = final.state.pricing;
    expect(Reflect.set(final.state, "number", "fake")).toBe(false);
    expect(Reflect.set(pricing, "totalCents", 0n)).toBe(false);
    expect(Reflect.set(pricing.lines[0]!, "amountCents", 0n)).toBe(false);
    expect(Reflect.set(pricing.lines, "length", 0)).toBe(false);
    expect(billing.preview(inv.id).totalCents).toBe(4000n);
  });
});

describe("flat fees", () => {
  test("finalizes upfront without entries and follows draft fee changes", () => {
    const { billing, matter, draft } = setup({
      billingType: "flatFee",
      flatFeeCents: 10000,
    });
    const inv = draft([], 10);
    billing.updateMatter(matter.id, { flatFeeCents: 20000 });
    expect(billing.preview(inv.id).totalCents).toBe(18000n);
    const final = billing.finalize(inv.id, "2026-11-28");
    billing.updateMatter(matter.id, { flatFeeCents: 30000 });
    expect(final.state.pricing.totalCents).toBe(18000n);
    expect(final.entryIds).toEqual([]);
  });

  test("an empty flat-fee draft keeps the matter reserved until discarded", () => {
    const { billing, addEntry, draft } = setup({
      billingType: "flatFee",
      flatFeeCents: 10000,
    });
    const entry = addEntry(),
      inv = draft([entry.id]);
    billing.removeEntry(inv.id, entry.id);
    expect(() => draft()).toThrow("active invoice");
    billing.discardDraft(inv.id);
    const replacement = draft([entry.id]);
    expect(billing.finalize(replacement.id, "2026-11-28").state.number).toBe(
      "INV-2026-0001",
    );
    expect(() => draft()).toThrow("active invoice");
    billing.voidInvoice(replacement.id);
    expect(billing.finalize(draft().id, "2026-11-28").state.number).toBe(
      "INV-2026-0002",
    );
  });

  test("later time is record-only, including after voiding and backdating its work date", () => {
    const { billing, addEntry, draft } = setup({
      billingType: "flatFee",
      flatFeeCents: 10000,
    });
    const before = addEntry(),
      inv = draft([before.id]),
      final = billing.finalize(inv.id, "2026-11-28");
    const later = addEntry({ date: "2026-01-01", minutes: 1440 });
    expect(billing.preview(inv.id)).toBe(final.state.pricing);
    billing.voidInvoice(inv.id);
    expect(() => draft([later.id])).toThrow("record-only");
    const replacement = draft([before.id]);
    expect(billing.preview(replacement.id).totalCents).toBe(10000n);
    expect(billing.getEntry(later.id).minutes).toBe(1440);
  });
});

describe("dates, counters, and failed finalization", () => {
  test("empty hourly and invalid-date finalizations leave the next number available", () => {
    const { billing, addEntry, draft } = setup();
    const inv = draft();
    expect(() => billing.finalize(inv.id, "2026-11-28")).toThrow(
      "at least one entry",
    );
    expect(() => billing.voidInvoice(inv.id)).toThrow("finalized");
    const entry = addEntry();
    billing.addEntries(inv.id, [entry.id]);
    const before = billing.getInvoice(inv.id);
    expect(() => billing.finalize(inv.id, "2026-02-30")).toThrow(
      "real calendar date",
    );
    expect(billing.getInvoice(inv.id)).toBe(before);
    expect(() => draft([entry.id])).toThrow("active invoice");
    expect(billing.finalize(inv.id, "2026-11-28").state.number).toBe(
      "INV-2026-0001",
    );
  });

  test("accepts backdated issues, keeps independent year counters, and ignores work year", () => {
    const { billing, addEntry, draft } = setup();
    const issue = (date: string) =>
      billing.finalize(draft([addEntry({ date: "2020-01-01" }).id]).id, date)
        .state.number;
    expect(issue("2026-11-28")).toBe("INV-2026-0001");
    expect(issue("2026-03-01")).toBe("INV-2026-0002");
    expect(issue("2027-01-01")).toBe("INV-2027-0001");
    expect(issue("2026-01-01")).toBe("INV-2026-0003");
    expect(issue("2027-01-01")).toBe("INV-2027-0002");
  });

  test.each(["UTC", "America/New_York", "Pacific/Honolulu", "Africa/Lagos"])(
    "New Year is correct in a fresh %s process",
    (timezone) => {
      const result = execFileSync(
        process.execPath,
        [
          "--experimental-strip-types",
          "--input-type=module",
          "-e",
          `
      import { parseDate } from './src/rules.ts';
      process.stdout.write(parseDate('2027-01-01').year);
    `,
        ],
        {
          cwd: process.cwd(),
          env: { ...process.env, TZ: timezone },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      expect(result).toBe("2027");
    },
  );

  test("pads to at least four digits and permits invoice 10000", () => {
    const { billing, draft } = setup({
      billingType: "flatFee",
      flatFeeCents: 0,
    });
    let number = "";
    for (let i = 1; i <= 10000; i++) {
      const inv = draft();
      number = billing.finalize(inv.id, "2026-11-28").state.number;
      billing.voidInvoice(inv.id);
    }
    expect(number).toBe("INV-2026-10000");
  });

  test("failed creations leave deterministic generated IDs unchanged", () => {
    const billing = new BillingService();
    expect(() =>
      billing.createMatter({ billingType: "flatFee", flatFeeCents: -1 }),
    ).toThrow();
    expect(() =>
      billing.createMatter({ id: "custom", billingType: "hourly" } as never),
    ).toThrow("id");
    const matter = billing.createMatter({ billingType: "hourly" });
    expect(matter.id).toBe("matter-1");
    expect(() =>
      billing.createEntry({
        matterId: "missing",
        workerName: "A",
        role: "Partner",
        date: "2026-01-01",
        minutes: 1,
        description: "Work",
      }),
    ).toThrow("Matter not found");
    const entry = billing.createEntry({
      matterId: matter.id,
      workerName: "A",
      role: "Partner",
      date: "2026-01-01",
      minutes: 1,
      description: "Work",
    });
    expect(entry.id).toBe("entry-1");
    expect(() =>
      billing.createDraftInvoice({ matterId: matter.id, discountPercent: 101 }),
    ).toThrow("Discount");
    expect(billing.createDraftInvoice({ matterId: matter.id }).id).toBe(
      "invoice-1",
    );
  });
});
