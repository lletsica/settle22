# settle22 — Message Mapping Specification (Stage 1)

## 1. Scope

Translate one ISO 20022 payment flow into an on-chain stablecoin settlement and
back:

```
pacs.008 (FI-to-FI customer credit transfer)
        ──▶  USDC transfer on Base
        ──▶  pacs.002 (payment status report)
```

One chain (Base), one settlement asset (USDC), one message pair. Everything else
is a later stage.

## 2. Assumptions (explicit)

These are Stage 1 simplifications. Each is a candidate to revisit.

- **A1 — Settlement currency equals message currency.** The `IntrBkSttlmAmt`
  currency is treated as the settlement asset (USDC). FX conversion is out of
  scope.
- **A2 — Recipient address resolution is out of scope.** The creditor wallet
  address is provided by a beneficiary directory / configuration map, not derived
  from `Cdtr` free text. A later stage can add address resolution.
- **A3 — Signing is external.** The engine receives an already-authorized signing
  capability (key/HSM); key management is not part of Stage 1.
- **A4 — Finality is configurable.** Settlement is only final after a
  configurable number of block confirmations (or chain-specific finality), not
  after the first confirmation.
- **A5 — One transfer per `pacs.008` transaction.** Batch/grouped rendering is
  preserved in the group header but settlement is per-transaction.

## 3. Message set and versions

| Message | Meaning | Example version |
| --- | --- | --- |
| `pacs.008.001.xx` | FI to FI Customer Credit Transfer | `pacs.008.001.08` |
| `pacs.002.001.xx` | FI to FI Payment Status Report | `pacs.002.001.10` |

Versions are negotiable; the parser targets a declared subset and rejects
unmapped versions explicitly.

## 4. `pacs.008` → settlement instruction (field mapping)

Path notation: `GroupHeader/…` or `CdtTrfTxInf[n]/…`.

| ISO 20022 element | Settlement field | Notes |
| --- | --- | --- |
| `GroupHeader/MsgId` | `batch_id` | Correlation for the batch. |
| `CdtTrfTxInf/PmtId/InstrId` | `instruction_id` | Point-to-point instruction id. |
| `CdtTrfTxInf/PmtId/EndToEndId` | `end_to_end_id` | Passed through unchanged to `pacs.002`. |
| `CdtTrfTxInf/PmtId/UETR` | `idempotency_key` | If present, primary idempotency key (SWIFT gpi UETR). |
| `CdtTrfTxInf/IntrBkSttlmAmt` (`@Ccy`, value) | `amount`, `asset` | See A1. Decimal precision validated against asset. |
| `CdtTrfTxInf/Cdtr` + beneficiary directory | `recipient_address` | See A2. |
| `CdtTrfTxInf/Dbtr` | `funding_account` | Off-chain; selects the signing wallet. |
| `CdtTrfTxInf/ChrgBr` | `fee_mode` | Stage 1: recorded, not yet acted on. |
| `CdtTrfTxInf/RmtInf` | `memo` | Optional, length-bounded, sanitized. |
| `CdtTrfTxInf/IntrBkSttlmDt` | `settlement_date` | Recorded; on-chain time is authoritative. |

## 5. Settlement result → `pacs.002` (status mapping)

Emitted under `TxInfAndSts/Sts` per transaction.

| Settlement state | `pacs.002` status | Meaning |
| --- | --- | --- |
| Received, validated | `ACSP` | Accepted, settlement in process |
| Submitted to chain, awaiting finality | `PDNG` | Pending |
| Finalized on-chain | `ACSC` | Accepted, settlement completed |
| On-chain revert / permanent failure | `RJCT` | Rejected (with reason, §6) |
| Message validation failure | `RJCT` | Rejected (with reason, §6) |

The payment is only `ACSC` after the finality condition (A4) is satisfied. A
confirmation before finality is `PDNG`/`ACSP`, never `ACSC`.

## 6. Reason codes

Populated in `TxInfAndSts/Sts/Rsn/Cd` when status is `RJCT`.

| Condition | Reason code |
| --- | --- |
| Sender wallet underfunded | `AM04` (insufficient funds) |
| Invalid or closed recipient address | `AC04` (closed account) |
| Message fails schema/validation | `FF01` (invalid file format) |
| Duplicate submission (idempotency hit) | `DUPL` — returns the original status, does not reject |
| Other / unmapped internal error | proprietary code + `NARR` free text |

Unmapped conditions never silently become `ACSC`; they default to `RJCT` with a
proprietary code and narrative.

## 7. Idempotency model

- **Key:** `UETR` if present, else `EndToEndId` + `MsgId`.
- **Guarantee:** a second submission with the same key never re-executes
  settlement. It returns the *current stored state* (including a terminal
  `ACSC`/`RJCT`).
- **Persistence:** the state store is the source of truth; the chain is the
  execution record. Both are reconciled on restart.

## 8. State machine

```
RECEIVED ─▶ VALIDATED ─▶ SUBMITTED ─▶ FINALIZED (ACSC)
                │             │
                │             └──▶ REJECTED (RJCT)
                └──▶ REJECTED (RJCT)

(any state) + duplicate key ─▶ return current state, no side effect
```

- `SUBMITTED` may be retried on transient RPC errors (same key). Confirmation
  RPC calls retry with exponential backoff (default: 3 attempts, 50 ms base
  delay; configurable via `ExecuteSettlementOptions.retry`). Executors signal
  transient failures with `TransientChainError` (or an error flagged
  `transient: true`). `submit` is not retried automatically because an ambiguous
  failure could double-send on-chain; the persisted `SUBMITTED` record lets a
  later call resume confirmation safely.
- A reorg before `FINALIZED` re-evaluates; the engine may resubmit, still under
  the same idempotency key.

## 9. Non-goals (Stage 1)

- FX / currency conversion.
- `camt.053` / `camt.054` reconciliation (Stage 2).
- SOAP transport and bank connectivity.
- KYC/AML, sanctions screening.
- Multi-chain routing.

## 10. Open questions

- Exact `pacs.008`/`pacs.002` version set to support first.
- Finality threshold per chain and per risk tier.
- Beneficiary directory format for address resolution (Stage 2).
