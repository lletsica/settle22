import test from "node:test";
import assert from "node:assert/strict";

import {
  buildInstruction,
  createInMemorySettlementStore,
  executeSettlement,
  TransientChainError,
  type ChainExecutor,
  type SettlementInstruction,
} from "../src/settlement.js";

function baseInstruction(overrides: Partial<SettlementInstruction> = {}): SettlementInstruction {
  return {
    idempotencyKey: "batch-1:e2e-1",
    batchId: "batch-1",
    endToEndId: "e2e-1",
    amount: "1000.00",
    currency: "USD",
    recipientAddress: "0x000000000000000000000000000000000000dEaD",
    ...overrides,
  };
}

test("buildInstruction uses UETR as idempotency key when present", () => {
  const instruction = buildInstruction(
    {
      endToEndId: "E2E-1",
      uetr: "123e4567-e89b-12d3-a456-426614174000",
      amount: "10.00",
      currency: "USD",
    },
    { messageId: "MSG-1" },
    "0x000000000000000000000000000000000000dEaD",
  );

  assert.equal(instruction.idempotencyKey, "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(instruction.batchId, "MSG-1");
});

test("buildInstruction falls back to MsgId + EndToEndId without UETR", () => {
  const instruction = buildInstruction(
    { endToEndId: "E2E-1", amount: "10.00", currency: "USD" },
    { messageId: "MSG-1" },
    "0x000000000000000000000000000000000000dEaD",
  );

  assert.equal(instruction.idempotencyKey, "MSG-1:E2E-1");
});

test("executeSettlement settles a new instruction to FINALIZED", async () => {
  const store = createInMemorySettlementStore();
  const calls = { submit: 0, confirm: 0 };
  const executor: ChainExecutor = {
    async submit() {
      calls.submit += 1;
      return { txHash: "0xtx1" };
    },
    async confirm(txHash) {
      calls.confirm += 1;
      assert.equal(txHash, "0xtx1");
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(baseInstruction(), { store, executor, now: () => "2026-01-01T00:00:00Z" });

  assert.deepEqual(record, {
    key: "batch-1:e2e-1",
    state: "FINALIZED",
    txHash: "0xtx1",
    updatedAt: "2026-01-01T00:00:00Z",
  });
  assert.equal(calls.submit, 1);
  assert.equal(calls.confirm, 1);
});

test("executeSettlement returns terminal duplicate without re-executing", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xtx1" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const first = await executeSettlement(baseInstruction(), { store, executor, now: () => "2026-01-01T00:00:00Z" });
  const second = await executeSettlement(baseInstruction(), { store, executor, now: () => "2026-01-02T00:00:00Z" });

  assert.deepEqual(second, first);
  assert.equal(submits, 1);
});

test("executeSettlement keeps SUBMITTED when confirmation is pending", async () => {
  const store = createInMemorySettlementStore();
  const executor: ChainExecutor = {
    async submit() {
      return { txHash: "0xtx-pending" };
    },
    async confirm() {
      return "PENDING";
    },
  };

  const record = await executeSettlement(baseInstruction(), { store, executor, now: () => "2026-01-01T00:00:00Z" });

  assert.equal(record.state, "SUBMITTED");
  assert.equal(record.txHash, "0xtx-pending");
});

test("executeSettlement resumes a SUBMITTED record without resubmitting", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  let confirmations: Array<"PENDING" | "FINALIZED" | "REVERTED"> = ["PENDING", "FINALIZED"];
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xtx-resume" };
    },
    async confirm() {
      return confirmations.shift() ?? "FINALIZED";
    },
  };

  const pending = await executeSettlement(baseInstruction(), { store, executor, now: () => "2026-01-01T00:00:00Z" });
  assert.equal(pending.state, "SUBMITTED");

  const finalized = await executeSettlement(baseInstruction(), { store, executor, now: () => "2026-01-01T00:05:00Z" });
  assert.equal(finalized.state, "FINALIZED");
  assert.equal(finalized.txHash, "0xtx-resume");
  assert.equal(submits, 1);
});

test("executeSettlement marks REJECTED when chain reports revert", async () => {
  const store = createInMemorySettlementStore();
  const executor: ChainExecutor = {
    async submit() {
      return { txHash: "0xtx-revert" };
    },
    async confirm() {
      return "REVERTED";
    },
  };

  const record = await executeSettlement(baseInstruction(), { store, executor, now: () => "2026-01-01T00:00:00Z" });

  assert.equal(record.state, "REJECTED");
  assert.equal(record.txHash, "0xtx-revert");
  assert.equal(record.reasonCode, undefined);
  assert.equal(record.reasonProprietary, "SETTLE22_REVERT");
  assert.ok(record.reasonNarrative);
});

test("executeSettlement rejects an invalid recipient address before submit", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xshould-not-happen" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({ recipientAddress: "not-an-address" }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "REJECTED");
  assert.equal(record.txHash, undefined);
  assert.equal(record.reasonCode, "AC04");
  assert.equal(record.reasonProprietary, undefined);
  assert.match(record.reasonNarrative ?? "", /recipient/i);
  assert.equal(submits, 0);
});

test("executeSettlement rejects an empty recipient address before submit", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xshould-not-happen" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({ recipientAddress: "" }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "REJECTED");
  assert.equal(record.reasonCode, "AC04");
  assert.equal(submits, 0);
});

test("executeSettlement rejects amount with more than 6 decimal places before submit", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xshould-not-happen" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({ amount: "1.2345678" }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "REJECTED");
  assert.equal(record.txHash, undefined);
  assert.equal(record.reasonProprietary, "SETTLE22_INVALID_AMOUNT");
  assert.match(record.reasonNarrative ?? "", /decimal/);
  assert.equal(submits, 0);
});

test("executeSettlement rejects non-positive amount before submit", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xshould-not-happen" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({ amount: "0.00" }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "REJECTED");
  assert.equal(record.reasonProprietary, "SETTLE22_INVALID_AMOUNT");
  assert.equal(submits, 0);
});

test("executeSettlement accepts amount with exactly 6 decimal places", async () => {
  const store = createInMemorySettlementStore();
  const executor: ChainExecutor = {
    async submit() {
      return { txHash: "0xtx-usdc" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({ amount: "1.234567" }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "FINALIZED");
  assert.equal(record.txHash, "0xtx-usdc");
});

test("executeSettlement rejects missing idempotency key material before touching store or chain", async () => {
  let storeGets = 0;
  let storePuts = 0;
  const store = {
    async get() {
      storeGets += 1;
      return undefined;
    },
    async put() {
      storePuts += 1;
    },
  };
  let submits = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xshould-not-happen" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({ idempotencyKey: ":", batchId: "", endToEndId: "" }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "REJECTED");
  assert.equal(record.reasonProprietary, "SETTLE22_INVALID_IDEMPOTENCY_KEY");
  assert.match(record.reasonNarrative ?? "", /idempotency/i);
  assert.equal(submits, 0);
  assert.equal(storeGets, 0);
  assert.equal(storePuts, 0);
});

test("executeSettlement rejects when fallback key is missing EndToEndId", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xshould-not-happen" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({ idempotencyKey: "MSG-1:", batchId: "MSG-1", endToEndId: "" }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "REJECTED");
  assert.equal(record.reasonProprietary, "SETTLE22_INVALID_IDEMPOTENCY_KEY");
  assert.equal(submits, 0);
});

test("executeSettlement accepts a valid UETR idempotency key", async () => {
  const store = createInMemorySettlementStore();
  const executor: ChainExecutor = {
    async submit() {
      return { txHash: "0xtx-uetr" };
    },
    async confirm() {
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(
    baseInstruction({
      idempotencyKey: "123e4567-e89b-12d3-a456-426614174000",
      batchId: undefined,
      endToEndId: "",
    }),
    { store, executor, now: () => "2026-01-01T00:00:00Z" },
  );

  assert.equal(record.state, "FINALIZED");
});

test("executeSettlement retries transient confirm errors with exponential backoff", async () => {
  const store = createInMemorySettlementStore();
  const delays: number[] = [];
  let submits = 0;
  let confirms = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xtx-retry" };
    },
    async confirm() {
      confirms += 1;
      if (confirms < 3) throw new TransientChainError("RPC unavailable");
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(baseInstruction(), {
    store,
    executor,
    now: () => "2026-01-01T00:00:00Z",
    retry: {
      maxAttempts: 3,
      initialDelayMs: 50,
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  });

  assert.equal(record.state, "FINALIZED");
  assert.equal(record.txHash, "0xtx-retry");
  assert.equal(submits, 1);
  assert.equal(confirms, 3);
  assert.deepEqual(delays, [50, 100]);
});

test("executeSettlement uses default retry policy when only sleep is injected", async () => {
  const store = createInMemorySettlementStore();
  const delays: number[] = [];
  let confirms = 0;
  const executor: ChainExecutor = {
    async submit() {
      return { txHash: "0xtx-default-retry" };
    },
    async confirm() {
      confirms += 1;
      if (confirms < 3) throw new TransientChainError("timeout");
      return "FINALIZED";
    },
  };

  const record = await executeSettlement(baseInstruction(), {
    store,
    executor,
    retry: {
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  });

  assert.equal(record.state, "FINALIZED");
  assert.equal(confirms, 3);
  assert.deepEqual(delays, [50, 100]);
});

test("executeSettlement keeps SUBMITTED when transient confirm errors exhaust retries and resumes without resubmitting", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  let confirms = 0;
  let failConfirm = true;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      return { txHash: "0xtx-exhausted" };
    },
    async confirm() {
      confirms += 1;
      if (failConfirm) throw new TransientChainError("RPC down");
      return "FINALIZED";
    },
  };
  const options = {
    store,
    executor,
    now: () => "2026-01-01T00:00:00Z",
    retry: { maxAttempts: 2, initialDelayMs: 10, sleep: async () => {} },
  };

  await assert.rejects(
    () => executeSettlement(baseInstruction(), options),
    TransientChainError,
  );
  assert.equal(submits, 1);
  assert.equal(confirms, 2);
  const stored = await store.get("batch-1:e2e-1");
  assert.equal(stored?.state, "SUBMITTED");
  assert.equal(stored?.txHash, "0xtx-exhausted");

  failConfirm = false;
  const record = await executeSettlement(baseInstruction(), options);
  assert.equal(record.state, "FINALIZED");
  assert.equal(record.txHash, "0xtx-exhausted");
  assert.equal(submits, 1);
  assert.equal(confirms, 3);
});

test("executeSettlement does not retry non-transient confirm errors", async () => {
  const store = createInMemorySettlementStore();
  const delays: number[] = [];
  let confirms = 0;
  const executor: ChainExecutor = {
    async submit() {
      return { txHash: "0xtx-fatal" };
    },
    async confirm() {
      confirms += 1;
      throw new Error("unexpected RPC response");
    },
  };

  await assert.rejects(
    () =>
      executeSettlement(baseInstruction(), {
        store,
        executor,
        retry: {
          sleep: async (ms) => {
            delays.push(ms);
          },
        },
      }),
    /unexpected RPC response/,
  );
  assert.equal(confirms, 1);
  assert.deepEqual(delays, []);
});

test("executeSettlement does not retry transient submit errors to avoid double submission", async () => {
  const store = createInMemorySettlementStore();
  let submits = 0;
  let confirms = 0;
  const executor: ChainExecutor = {
    async submit() {
      submits += 1;
      throw new TransientChainError("RPC timeout");
    },
    async confirm() {
      confirms += 1;
      return "FINALIZED";
    },
  };

  await assert.rejects(
    () => executeSettlement(baseInstruction(), { store, executor }),
    TransientChainError,
  );
  assert.equal(submits, 1);
  assert.equal(confirms, 0);
});
