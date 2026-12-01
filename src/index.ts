export { BillingService } from "./billing.js";
export { TimeEntry, Matter, Invoice } from "./model.js";
export type {
  TimeEntryInput,
  EntryPatch,
  MatterInput,
  MatterDetails,
  MatterPatch,
  InvoiceInput,
  InvoiceState,
  FinalizedInvoice,
} from "./model.js";
export {
  DEFAULT_RATES,
  billableTenths,
  divHalfUp,
  lineCents,
  discountCents,
  parseDate,
  priceInvoice,
} from "./rules.js";
export type { Role, Pricing, PricedLine } from "./rules.js";
