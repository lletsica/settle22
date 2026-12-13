import test from "node:test";
import assert from "node:assert/strict";

import {
  mapSettlementToPacs002,
  rejectPacs008,
  type Pacs002Correlation,
} from "../src/status-mapper.js";
import { validatePacs002 } from "../src/pacs002.js";
import type { SettlementRecord, SettlementState } from "../src/settlement.js";

const correlation: Pacs002Correlation = {
  originalMessageId: "MSG-1",
  originalEndToEndId: "E2E-1",
  originalTransactionId: "TX-1",
  originalUetr: "123e4567-e89b-12d3-a456-426614174000",
};

function record(state: SettlementState, overrides: Partial<SettlementRecord> = {}): SettlementRecord {
  return { key: "k", state, updatedAt: "2026-01-01T00:00:00Z", ...overrides };
}

function map(rec: SettlementRecord, extra: Record<string, unknown> = {}) {
  return mapSettlementToPacs002(rec, {
    messageId: "STS-1",
    creationDateTime: "2026-01-02T00:00:00Z",
    correlation,
    ...extra,
  });
}

test("FINALIZED maps to ACSC and carries correlation", () => {
  const mapping = map(record("FINALIZED", { txHash: "0xtx" }));

  assert.equal(mapping.status, "ACSC");
  assert.equal(mapping.duplicate, false);
  assert.equal(mapping.message.groupHeader.messageId, "STS-1");
  assert.equal(mapping.message.groupHeader.creationDateTime, "2026-01-02T00:00:00Z");
  assert.equal(mapping.message.originalMessageId, "MSG-1");

  const tx = mapping.message.transactions[0]!;
  assert.equal(tx.status, "ACSC");
  assert.equal(tx.originalEndToEndId, "E2E-1");
  assert.equal(tx.originalTransactionId, "TX-1");
  assert.equal(tx.originalUetr, correlation.originalUetr);
  assert.deepEqual(validatePacs002(mapping.message), []);
});

test("SUBMITTED (awaiting finality) maps to PDNG", () => {
  const mapping = map(record("SUBMITTED", { txHash: "0xtx" }));
  assert.equal(mapping.status, "PDNG");
  assert.equal(mapping.message.transactions[0]!.status, "PDNG");
});

test("RECEIVED and VALIDATED map to ACSP", () => {
  assert.equal(map(record("RECEIVED")).status, "ACSP");
  assert.equal(map(record("VALIDATED")).status, "ACSP");
});

test("REJECTED keeps an ISO reason code", () => {
  const mapping = map(record("REJECTED", { reasonCode: "AM04" }));
  const tx = mapping.message.transactions[0]!;

  assert.equal(mapping.status, "RJCT");
  assert.equal(tx.status, "RJCT");
  assert.equal(tx.reasonCode, "AM04");
  assert.equal(tx.reasonProprietary, undefined);
});

test("REJECTED keeps a proprietary reason and its narrative", () => {
  const mapping = map(
    record("REJECTED", {
      reasonProprietary: "SETTLE22_REVERT",
      reasonNarrative: "On-chain transfer reverted",
    }),
  );
  const tx = mapping.message.transactions[0]!;

  assert.equal(tx.status, "RJCT");
  assert.equal(tx.reasonCode, undefined);
  assert.equal(tx.reasonProprietary, "SETTLE22_REVERT");
  assert.equal(tx.reasonNarrative, "On-chain transfer reverted");
});

test("REJECTED without a reason defaults to a proprietary code and narrative", () => {
  const mapping = map(record("REJECTED"));
  const tx = mapping.message.transactions[0]!;

  assert.equal(tx.status, "RJCT");
  assert.equal(tx.reasonProprietary, "SETTLE22_UNMAPPED");
  assert.ok(tx.reasonNarrative);
});

test("duplicate idempotency hit reports the stored status and flags duplicate", () => {
  const mapping = map(record("FINALIZED", { txHash: "0xtx" }), { duplicate: true });

  assert.equal(mapping.duplicate, true);
  assert.equal(mapping.status, "ACSC");
  assert.equal(mapping.message.transactions[0]!.status, "ACSC");
});

test("pacs.008 validation failure maps to RJCT FF01 with a narrative", () => {
  const mapping = rejectPacs008(
    [{ code: "INVALID_UETR", path: "transactions[0].uetr", message: "UETR must be a valid UUID" }],
    { messageId: "STS-2", creationDateTime: "2026-01-02T00:00:00Z", correlation },
  );
  const tx = mapping.message.transactions[0]!;

  assert.equal(mapping.status, "RJCT");
  assert.equal(mapping.duplicate, false);
  assert.equal(tx.status, "RJCT");
  assert.equal(tx.reasonCode, "FF01");
  assert.match(tx.reasonNarrative ?? "", /INVALID_UETR/);
  assert.deepEqual(validatePacs002(mapping.message), []);
});
