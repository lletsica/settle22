import type { Pacs002, Pacs002Transaction } from "./pacs002.js";
import { parseAndValidatePacs008 } from "./pacs008.js";
import type { ValidationError } from "./result.js";
import {
  buildInstruction,
  createInMemorySettlementStore,
  executeSettlement,
  isTerminalState,
  type ChainConfirmation,
  type ChainExecutor,
} from "./settlement.js";
import { mapSettlementToPacs002, rejectPacs008 } from "./status-mapper.js";

export interface DemoOptions {
  /** Beneficiary wallet address (A2: resolved externally, not from the XML). */
  recipientAddress: string;
  /** Deterministic chain transaction hash for the demo (no network is used). */
  txHash: string;
  /** What the fake chain reports on confirmation. */
  confirmation: ChainConfirmation;
  /** MessageId of the emitted pacs.002; defaults to `STS-<original message id>`. */
  messageId?: string;
  /** Injectable clock for deterministic runs. */
  now?: () => string;
}

export interface DemoResult {
  /** True when the pacs.008 parsed and validated. */
  ok: boolean;
  /** Validation errors when `ok` is false. */
  errors: ValidationError[];
  /** True when at least one transaction hit an idempotency duplicate. */
  duplicate: boolean;
  /** The emitted pacs.002 status report. */
  pacs002: Pacs002;
}

function nowIso(): string {
  return new Date().toISOString();
}

function demoExecutor(txHash: string, confirmation: ChainConfirmation): ChainExecutor {
  return {
    async submit() {
      return { txHash };
    },
    async confirm() {
      return confirmation;
    },
  };
}

/**
 * End-to-end demo: pacs.008 -> settlement engine (in-memory store and a fake
 * chain executor) -> pacs.002. No network, no durable storage.
 *
 * A validation failure still produces a pacs.002, as RJCT/FF01 (SPEC §5).
 */
export async function runSettlementDemo(xml: string, options: DemoOptions): Promise<DemoResult> {
  const now = options.now ?? nowIso;
  const parsed = parseAndValidatePacs008(xml);
  const originalMessageId = parsed.message?.groupHeader.messageId ?? "UNKNOWN";
  const messageId = options.messageId ?? `STS-${originalMessageId}`;
  const creationDateTime = now();

  if (!parsed.ok || !parsed.message) {
    const mapping = rejectPacs008(parsed.errors, {
      messageId,
      creationDateTime,
      correlation: { originalMessageId },
    });
    return { ok: false, errors: parsed.errors, duplicate: false, pacs002: mapping.message };
  }

  const store = createInMemorySettlementStore();
  const executor = demoExecutor(options.txHash, options.confirmation);
  const transactions: Pacs002Transaction[] = [];
  let duplicate = false;

  for (const tx of parsed.message.transactions) {
    const instruction = buildInstruction(tx, parsed.message.groupHeader, options.recipientAddress);
    const existing = await store.get(instruction.idempotencyKey);
    const isDuplicate = existing !== undefined && isTerminalState(existing.state);
    if (isDuplicate) duplicate = true;

    const record = await executeSettlement(instruction, { store, executor, now });
    const mapping = mapSettlementToPacs002(record, {
      messageId,
      creationDateTime,
      correlation: {
        originalMessageId,
        originalEndToEndId: tx.endToEndId,
        originalTransactionId: tx.transactionId,
        originalUetr: tx.uetr,
      },
      duplicate: isDuplicate,
    });
    transactions.push(...mapping.message.transactions);
  }

  return {
    ok: true,
    errors: [],
    duplicate,
    pacs002: {
      groupHeader: { messageId, creationDateTime },
      originalMessageId,
      transactions,
    },
  };
}
