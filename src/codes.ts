/** Maximum length for ISO 20022 Max35Text fields. */
export const MAX35_TEXT = 35;

/** ISO 8601 date-time, e.g. 2026-12-07T10:00:00Z or 2026-12-07T10:00:00+01:00. */
export const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** ISO 4217 currency code: three uppercase letters. */
export const CURRENCY_RE = /^[A-Z]{3}$/;

/** Positive decimal with up to 18 integer digits and up to 5 fractional digits. */
export const AMOUNT_RE = /^\d{1,18}(\.\d{1,5})?$/;

/** UETR: a UUID (SWIFT gpi end-to-end transaction reference). */
export const UETR_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ISO 20022 reason codes emitted by the Stage 1 status mapper (SPEC §6). */
export const PACS002_REASON_CODES = {
  INSUFFICIENT_FUNDS: "AM04",
  CLOSED_ACCOUNT: "AC04",
  INVALID_FORMAT: "FF01",
} as const;

/** ISO 20022 TransactionIndividualStatus codes accepted by the pacs.002 validator. */
export const PACS002_STATUS_CODES: ReadonlySet<string> = new Set([
  "ACCP",
  "ACSC",
  "ACSP",
  "ACTC",
  "ACWC",
  "PDNG",
  "RCVD",
  "RJCT",
]);
