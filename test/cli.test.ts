import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { runSettlementDemo } from "../src/demo.js";
import { main, parseArgs } from "../src/cli.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixturePath = (name: string): string => join(fixturesDir, name);
const fixture = (name: string): string => readFileSync(fixturePath(name), "utf8");

const baseOptions = {
  recipientAddress: "0x000000000000000000000000000000000000dEaD",
  txHash: "0xdemo",
  confirmation: "FINALIZED" as const,
  now: () => "2026-01-01T00:00:00Z",
  messageId: "STS-DEMO-1",
};

const duplicateXml = `<?xml version="1.0" encoding="UTF-8"?>
<Document>
  <FIToFICstmrCdtTrf>
    <GrpHdr>
      <MsgId>MSG-DUP-0001</MsgId>
      <CreDtTm>2026-12-07T10:00:00Z</CreDtTm>
      <NbOfTxs>2</NbOfTxs>
      <SttlmInf><SttlmMtd>CLRG</SttlmMtd></SttlmInf>
    </GrpHdr>
    <CdtTrfTxInf>
      <PmtId>
        <EndToEndId>E2E-DUP</EndToEndId>
        <UETR>123e4567-e89b-12d3-a456-426614174000</UETR>
      </PmtId>
      <IntrBkSttlmAmt Ccy="USD">10.00</IntrBkSttlmAmt>
    </CdtTrfTxInf>
    <CdtTrfTxInf>
      <PmtId>
        <EndToEndId>E2E-DUP</EndToEndId>
        <UETR>123e4567-e89b-12d3-a456-426614174000</UETR>
      </PmtId>
      <IntrBkSttlmAmt Ccy="USD">10.00</IntrBkSttlmAmt>
    </CdtTrfTxInf>
  </FIToFICstmrCdtTrf>
</Document>`;

test("demo settles a valid pacs.008 to ACSC", async () => {
  const result = await runSettlementDemo(fixture("pacs008.valid.xml"), baseOptions);

  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.duplicate, false);
  assert.equal(result.pacs002.groupHeader.messageId, "STS-DEMO-1");
  assert.equal(result.pacs002.originalMessageId, "MSG-2026-0001");

  const tx = result.pacs002.transactions[0]!;
  assert.equal(tx.status, "ACSC");
  assert.equal(tx.originalEndToEndId, "E2E-0001");
  assert.equal(tx.originalUetr, "8d3e6c1a-2b4f-4c9d-9e7a-1f2b3c4d5e6f");
});

test("demo reports PDNG when finality is pending", async () => {
  const result = await runSettlementDemo(fixture("pacs008.valid.xml"), {
    ...baseOptions,
    confirmation: "PENDING",
  });
  assert.equal(result.pacs002.transactions[0]!.status, "PDNG");
});

test("demo maps a chain revert to RJCT with a proprietary reason", async () => {
  const result = await runSettlementDemo(fixture("pacs008.valid.xml"), {
    ...baseOptions,
    confirmation: "REVERTED",
  });
  const tx = result.pacs002.transactions[0]!;
  assert.equal(tx.status, "RJCT");
  assert.equal(tx.reasonProprietary, "SETTLE22_REVERT");
});

test("demo rejects an invalid pacs.008 as RJCT/FF01", async () => {
  const result = await runSettlementDemo(fixture("pacs008.invalid-uetr.xml"), baseOptions);

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.code === "INVALID_UETR"));
  const tx = result.pacs002.transactions[0]!;
  assert.equal(tx.status, "RJCT");
  assert.equal(tx.reasonCode, "FF01");
  assert.match(tx.reasonNarrative ?? "", /INVALID_UETR/);
});

test("demo flags a duplicate transaction without re-executing it", async () => {
  const result = await runSettlementDemo(duplicateXml, baseOptions);

  assert.equal(result.duplicate, true);
  assert.equal(result.pacs002.transactions.length, 2);
  assert.deepEqual(
    result.pacs002.transactions.map((tx) => tx.status),
    ["ACSC", "ACSC"],
  );
});

test("parseArgs applies defaults and parses flags", () => {
  const args = parseArgs([
    "input.xml",
    "--recipient",
    "0xabc",
    "--tx-hash",
    "0x1",
    "--confirm",
    "PENDING",
  ]);

  assert.equal(args.inputPath, "input.xml");
  assert.equal(args.recipientAddress, "0xabc");
  assert.equal(args.txHash, "0x1");
  assert.equal(args.confirmation, "PENDING");
  assert.equal(args.help, false);
});

test("parseArgs rejects unknown options", () => {
  assert.throws(() => parseArgs(["--nope"]), /Unknown option/);
});

test("main prints the pacs.002 as JSON and exits 0 on ACSC", async () => {
  const lines: string[] = [];
  const errors: string[] = [];

  const code = await main([fixturePath("pacs008.valid.xml")], {
    out: (line) => lines.push(line),
    err: (line) => errors.push(line),
  });

  assert.equal(code, 0);
  assert.equal(errors.length, 0);
  const parsed = JSON.parse(lines.join("\n"));
  assert.equal(parsed.valid, true);
  assert.equal(parsed.pacs002.transactions[0].status, "ACSC");
});

test("main returns exit code 1 when the payment is rejected", async () => {
  const lines: string[] = [];

  const code = await main([fixturePath("pacs008.invalid-uetr.xml")], {
    out: (line) => lines.push(line),
    err: () => {},
  });

  const parsed = JSON.parse(lines.join("\n"));
  assert.equal(parsed.valid, false);
  assert.equal(parsed.pacs002.transactions[0].status, "RJCT");
  assert.equal(code, 1);
});
