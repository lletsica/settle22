import type { Pacs008GroupHeader, Pacs008Transaction } from "./pacs008.js";
import { UETR_RE } from "./codes.js";

export type SettlementState =
  | "RECEIVED"
  | "VALIDATED"
  | "SUBMITTED"
  | "FINALIZED"
  | "REJECTED";

export interface SettlementInstruction {
  /** Primary idempotency key (UETR or MsgId+EndToEndId). */
  idempotencyKey: string;
  batchId?: string;
  instructionId?: string;
  endToEndId: string;
  amount: string;
  currency: string;
  recipientAddress: string;
  fundingAccount?: string;
  memo?: string;
}

/** EVM address: 0x followed by exactly 40 hex characters. */
export const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** USDC supports up to 6 fractional digits (Stage 1 / A1). */
export const USDC_MAX_DECIMALS = 6;
const USDC_AMOUNT_RE = /^\d{1,18}(\.\d{1,6})?$/;

/** Proprietary rejection reasons used when no ISO 20022 reason code applies. */
export const SETTLEMENT_PROPRIETARY_REASONS = {
  REVERTED: "SETTLE22_REVERT",
  INVALID_STATE: "SETTLE22_INVALID_STATE",
  INVALID_AMOUNT: "SETTLE22_INVALID_AMOUNT",
  INVALID_IDEMPOTENCY_KEY: "SETTLE22_INVALID_IDEMPOTENCY_KEY",
} as const;

function isValidEvmAddress(address: string): boolean {
  return EVM_ADDRESS_RE.test(address);
}

function isValidUsdcAmount(amount: string): boolean {
  return USDC_AMOUNT_RE.test(amount) && Number(amount) > 0;
}

function isValidIdempotencyKey(key: string): boolean {
  if (UETR_RE.test(key)) return true;
  const separator = key.indexOf(":");
  if (separator <= 0) return false;
  const messageId = key.slice(0, separator).trim();
  const endToEndId = key.slice(separator + 1).trim();
  return messageId.length > 0 && endToEndId.length > 0;
}

export interface SettlementRecord {
  key: string;
  state: SettlementState;
  txHash?: string;
  /** ISO 20022 reason code when known (SPEC §6), e.g. AM04, AC04, FF01. */
  reasonCode?: string;
  /** Proprietary reason code when no ISO code applies. */
  reasonProprietary?: string;
  /** Free-text narrative for proprietary rejections (Rsn/AddtlInf). */
  reasonNarrative?: string;
  updatedAt: string;
}

export interface ChainSubmitResult {
  txHash: string;
}

export type ChainConfirmation = "PENDING" | "FINALIZED" | "REVERTED";

export interface ChainExecutor {
  submit(instruction: SettlementInstruction): Promise<ChainSubmitResult>;
  confirm(txHash: string): Promise<ChainConfirmation>;
}

export interface SettlementStore {
  get(key: string): Promise<SettlementRecord | undefined>;
  put(record: SettlementRecord): Promise<void>;
}

/** In-memory store. Useful for tests and single-process demos. */
export function createInMemorySettlementStore(): SettlementStore {
  const records = new Map<string, SettlementRecord>();
  return {
    async get(key: string) {
      const record = records.get(key);
      return record ? { ...record } : undefined;
    },
    async put(record: SettlementRecord) {
      records.set(record.key, { ...record });
    },
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function isTerminal(state: SettlementState): boolean {
  return state === "FINALIZED" || state === "REJECTED";
}

/** True for terminal settlement states (`FINALIZED`/`REJECTED`). */
export function isTerminalState(state: SettlementState): boolean {
  return isTerminal(state);
}

export function idempotencyKeyFor(
  tx: Pick<Pacs008Transaction, "uetr" | "endToEndId">,
  header: Pick<Pacs008GroupHeader, "messageId">,
): string {
  if (tx.uetr) return tx.uetr;
  const msgId = header.messageId ?? "";
  const endToEndId = tx.endToEndId ?? "";
  return `${msgId}:${endToEndId}`;
}

/** Build a settlement instruction from a parsed pacs.008 transaction (A2: address is supplied). */
export function buildInstruction(
  tx: Pick<
    Pacs008Transaction,
    "instructionId" | "endToEndId" | "uetr" | "amount" | "currency" | "debtorName" | "remittanceInformation"
  >,
  header: Pick<Pacs008GroupHeader, "messageId">,
  recipientAddress: string,
): SettlementInstruction {
  const endToEndId = tx.endToEndId ?? "";
  const amount = tx.amount ?? "";
  const currency = tx.currency ?? "";
  return {
    idempotencyKey: idempotencyKeyFor({ uetr: tx.uetr, endToEndId }, header),
    batchId: header.messageId,
    instructionId: tx.instructionId,
    endToEndId,
    amount,
    currency,
    recipientAddress,
    fundingAccount: tx.debtorName,
    memo: tx.remittanceInformation,
  };
}

/** Signals a transient RPC failure from a {@link ChainExecutor} that may be retried safely. */
export class TransientChainError extends Error {
  readonly transient = true;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "TransientChainError";
  }
}

/** True for errors explicitly flagged as transient (including {@link TransientChainError}). */
export function isTransientError(error: unknown): boolean {
  return (
    error instanceof TransientChainError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { transient?: unknown }).transient === true)
  );
}

export interface RetryPolicy {
  /** Total attempts including the first. Default: 3. */
  maxAttempts?: number;
  /** Delay before the first retry in ms; doubles on each subsequent retry. Default: 50. */
  initialDelayMs?: number;
  /** Injectable timer for deterministic tests. */
  sleep?: (ms: number) => Promise<void>;
}

interface ResolvedRetryPolicy {
  maxAttempts: number;
  initialDelayMs: number;
  sleep: (ms: number) => Promise<void>;
}

const DEFAULT_RETRY_POLICY: ResolvedRetryPolicy = {
  maxAttempts: 3,
  initialDelayMs: 50,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

function resolveRetryPolicy(policy?: RetryPolicy): ResolvedRetryPolicy {
  return {
    maxAttempts: policy?.maxAttempts ?? DEFAULT_RETRY_POLICY.maxAttempts,
    initialDelayMs: policy?.initialDelayMs ?? DEFAULT_RETRY_POLICY.initialDelayMs,
    sleep: policy?.sleep ?? DEFAULT_RETRY_POLICY.sleep,
  };
}

async function withTransientRetry<T>(
  operation: () => Promise<T>,
  policy: ResolvedRetryPolicy,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= policy.maxAttempts || !isTransientError(error)) throw error;
      await policy.sleep(policy.initialDelayMs * 2 ** (attempt - 1));
    }
  }
}

export interface ExecuteSettlementOptions {
  store: SettlementStore;
  executor: ChainExecutor;
  now?: () => string;
  /** Retry policy for transient RPC errors during confirmation (SPEC §8). */
  retry?: RetryPolicy;
}

/**
 * Execute a settlement instruction with idempotency.
 *
 * - Terminal duplicate (same key) returns the stored record with no side effects.
 * - SUBMITTED duplicate resumes confirmation instead of resubmitting.
 * - New instruction is submitted, then confirmed (finality-aware via executor).
 * - Transient RPC errors on `confirm` are retried with exponential backoff;
 *   `submit` is never retried because an ambiguous failure could double-send on-chain.
 */
export async function executeSettlement(
  instruction: SettlementInstruction,
  options: ExecuteSettlementOptions,
): Promise<SettlementRecord> {
  const now = options.now ?? nowIso;
  if (!isValidIdempotencyKey(instruction.idempotencyKey)) {
    return {
      key: instruction.idempotencyKey,
      state: "REJECTED",
      reasonProprietary: SETTLEMENT_PROPRIETARY_REASONS.INVALID_IDEMPOTENCY_KEY,
      reasonNarrative:
        "Invalid idempotency key: provide a UETR or a non-empty MsgId:EndToEndId",
      updatedAt: now(),
    };
  }

  const existing = await options.store.get(instruction.idempotencyKey);
  if (existing && isTerminal(existing.state)) {
    return existing;
  }

  if (!isValidEvmAddress(instruction.recipientAddress)) {
    const rejected: SettlementRecord = {
      key: instruction.idempotencyKey,
      state: "REJECTED",
      reasonCode: "AC04",
      reasonNarrative: "Invalid recipient address: expected 0x-prefixed 40-hex EVM address",
      updatedAt: now(),
    };
    await options.store.put(rejected);
    return rejected;
  }

  if (!isValidUsdcAmount(instruction.amount)) {
    const rejected: SettlementRecord = {
      key: instruction.idempotencyKey,
      state: "REJECTED",
      reasonProprietary: SETTLEMENT_PROPRIETARY_REASONS.INVALID_AMOUNT,
      reasonNarrative: `Invalid amount: expected positive decimal with up to ${USDC_MAX_DECIMALS} fractional digits (USDC)`,
      updatedAt: now(),
    };
    await options.store.put(rejected);
    return rejected;
  }

  let txHash = existing?.txHash;
  if (!existing) {
    const received: SettlementRecord = {
      key: instruction.idempotencyKey,
      state: "RECEIVED",
      updatedAt: now(),
    };
    await options.store.put(received);

    const validated: SettlementRecord = { ...received, state: "VALIDATED", updatedAt: now() };
    await options.store.put(validated);

    const submitted = await options.executor.submit(instruction);
    txHash = submitted.txHash;
    await options.store.put({
      key: instruction.idempotencyKey,
      state: "SUBMITTED",
      txHash,
      updatedAt: now(),
    });
  }

  if (!txHash) {
    // Defensive: SUBMITTED record without txHash is invalid; mark rejected.
    const rejected: SettlementRecord = {
      key: instruction.idempotencyKey,
      state: "REJECTED",
      reasonProprietary: SETTLEMENT_PROPRIETARY_REASONS.INVALID_STATE,
      reasonNarrative: "Submitted record without a transaction hash",
      updatedAt: now(),
    };
    await options.store.put(rejected);
    return rejected;
  }

  const confirmation = await withTransientRetry(
    () => options.executor.confirm(txHash),
    resolveRetryPolicy(options.retry),
  );
  if (confirmation === "PENDING") {
    const pending: SettlementRecord = {
      key: instruction.idempotencyKey,
      state: "SUBMITTED",
      txHash,
      updatedAt: now(),
    };
    await options.store.put(pending);
    return pending;
  }

  if (confirmation === "REVERTED") {
    const rejected: SettlementRecord = {
      key: instruction.idempotencyKey,
      state: "REJECTED",
      txHash,
      reasonProprietary: SETTLEMENT_PROPRIETARY_REASONS.REVERTED,
      reasonNarrative: "On-chain transfer reverted",
      updatedAt: now(),
    };
    await options.store.put(rejected);
    return rejected;
  }

  const finalized: SettlementRecord = {
    key: instruction.idempotencyKey,
    state: "FINALIZED",
    txHash,
    updatedAt: now(),
  };
  await options.store.put(finalized);
  return finalized;
}
