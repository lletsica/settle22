import { PACS002_REASON_CODES } from "./codes.js";
import type { Pacs002, Pacs002Transaction } from "./pacs002.js";
import type { ValidationError } from "./result.js";
import type { SettlementRecord, SettlementState } from "./settlement.js";

/** pacs.002 status codes emitted by the Stage 1 mapper (SPEC §5). */
export type Pacs002TransactionStatus = "ACSP" | "PDNG" | "ACSC" | "RJCT";

/** Settlement state -> pacs.002 status (SPEC §5). */
export const SETTLEMENT_STATE_STATUS: Record<SettlementState, Pacs002TransactionStatus> = {
  RECEIVED: "ACSP",
  VALIDATED: "ACSP",
  SUBMITTED: "PDNG",
  FINALIZED: "ACSC",
  REJECTED: "RJCT",
};

/** Default proprietary reason when a rejection carries no reason at all (SPEC §6). */
export const UNMAPPED_REASON = "SETTLE22_UNMAPPED";

/** Correlation between the original pacs.008 and the emitted pacs.002. */
export interface Pacs002Correlation {
  originalMessageId: string;
  originalEndToEndId?: string;
  originalTransactionId?: string;
  originalUetr?: string;
}

export interface MapSettlementStatusOptions {
  /** MessageId of the emitted pacs.002. */
  messageId: string;
  /** CreationDateTime; defaults to now. */
  creationDateTime?: string;
  correlation: Pacs002Correlation;
  /** True when this report answers an idempotent duplicate; status is the stored one. */
  duplicate?: boolean;
}

export interface RejectPacs008Options {
  messageId: string;
  creationDateTime?: string;
  correlation: Pacs002Correlation;
}

export interface Pacs002Mapping {
  message: Pacs002;
  status: Pacs002TransactionStatus;
  /** True when the report reflects an idempotency hit (DUPL) instead of a new settlement. */
  duplicate: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

type CorrelationFields = Pick<
  Pacs002Transaction,
  "originalEndToEndId" | "originalTransactionId" | "originalUetr"
>;

function correlationFields(correlation: Pacs002Correlation): CorrelationFields {
  const fields: CorrelationFields = {};
  if (correlation.originalEndToEndId !== undefined) {
    fields.originalEndToEndId = correlation.originalEndToEndId;
  }
  if (correlation.originalTransactionId !== undefined) {
    fields.originalTransactionId = correlation.originalTransactionId;
  }
  if (correlation.originalUetr !== undefined) {
    fields.originalUetr = correlation.originalUetr;
  }
  return fields;
}

type ReasonFields = Pick<Pacs002Transaction, "reasonCode" | "reasonProprietary" | "reasonNarrative">;

function rejectionFields(record: SettlementRecord): ReasonFields {
  const fields: ReasonFields = {};
  if (record.reasonCode) fields.reasonCode = record.reasonCode;
  if (record.reasonProprietary) fields.reasonProprietary = record.reasonProprietary;
  if (record.reasonNarrative) fields.reasonNarrative = record.reasonNarrative;
  if (!fields.reasonCode && !fields.reasonProprietary) {
    fields.reasonProprietary = UNMAPPED_REASON;
    fields.reasonNarrative = fields.reasonNarrative ?? "Unmapped settlement failure";
  }
  return fields;
}

/**
 * Map a settlement record to a pacs.002 payment status report (SPEC §5, §6).
 *
 * The settlement record is the source of truth; the emitted status only ever
 * reflects the stored state. A duplicate idempotency hit is flagged, never
 * rejected: it reports the original status.
 */
export function mapSettlementToPacs002(
  record: SettlementRecord,
  options: MapSettlementStatusOptions,
): Pacs002Mapping {
  const status = SETTLEMENT_STATE_STATUS[record.state];
  const tx: Pacs002Transaction = {
    status,
    ...correlationFields(options.correlation),
  };
  if (status === "RJCT") {
    Object.assign(tx, rejectionFields(record));
  }

  return {
    message: {
      groupHeader: {
        messageId: options.messageId,
        creationDateTime: options.creationDateTime ?? nowIso(),
      },
      originalMessageId: options.correlation.originalMessageId,
      transactions: [tx],
    },
    status,
    duplicate: options.duplicate ?? false,
  };
}

/**
 * Reject a pacs.008 that failed validation as RJCT/FF01 (SPEC §5, §6).
 * The validation errors become the rejection narrative so operators can diagnose
 * the failure without losing the original reasons.
 */
export function rejectPacs008(
  errors: ValidationError[],
  options: RejectPacs008Options,
): Pacs002Mapping {
  const narrative =
    errors.length > 0
      ? errors.map((error) => `${error.code} at ${error.path}: ${error.message}`).join("; ")
      : "pacs.008 validation failed";

  const tx: Pacs002Transaction = {
    status: "RJCT",
    reasonCode: PACS002_REASON_CODES.INVALID_FORMAT,
    reasonNarrative: narrative,
    ...correlationFields(options.correlation),
  };

  return {
    message: {
      groupHeader: {
        messageId: options.messageId,
        creationDateTime: options.creationDateTime ?? nowIso(),
      },
      originalMessageId: options.correlation.originalMessageId,
      transactions: [tx],
    },
    status: "RJCT",
    duplicate: false,
  };
}
