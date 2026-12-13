import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { parseAndValidatePacs002 } from "../src/index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string): string => readFileSync(join(fixturesDir, name), "utf8");
const codes = (errors: { code: string }[]): string[] => errors.map((e) => e.code);

test("valid pacs.002 parses the ACSC status", () => {
  const result = parseAndValidatePacs002(fixture("pacs002.valid.xml"));
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  const tx = result.message!.transactions[0]!;
  assert.equal(tx.status, "ACSC");
  assert.equal(tx.originalEndToEndId, "E2E-0001");
});

test("unknown status code yields INVALID_STATUS", () => {
  const result = parseAndValidatePacs002(fixture("pacs002.invalid-status.xml"));
  assert.equal(result.ok, false);
  assert.ok(codes(result.errors).includes("INVALID_STATUS"));
});

test("pacs.002 parses the original message id and proprietary reason", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Document>
  <FIToFIPmtStsRpt>
    <GrpHdr>
      <MsgId>STS-2026-0002</MsgId>
      <CreDtTm>2026-12-07T10:05:00Z</CreDtTm>
    </GrpHdr>
    <OrgnlGrpInfAndSts>
      <OrgnlMsgId>MSG-0001</OrgnlMsgId>
    </OrgnlGrpInfAndSts>
    <TxInfAndSts>
      <Sts>RJCT</Sts>
      <Rsn>
        <Prtry>SETTLE22_REVERT</Prtry>
        <AddtlInf>On-chain transfer reverted</AddtlInf>
      </Rsn>
      <OrgnlEndToEndId>E2E-0001</OrgnlEndToEndId>
    </TxInfAndSts>
  </FIToFIPmtStsRpt>
</Document>`;

  const result = parseAndValidatePacs002(xml);

  assert.equal(result.ok, true);
  assert.equal(result.message!.originalMessageId, "MSG-0001");
  const tx = result.message!.transactions[0]!;
  assert.equal(tx.status, "RJCT");
  assert.equal(tx.reasonCode, undefined);
  assert.equal(tx.reasonProprietary, "SETTLE22_REVERT");
  assert.equal(tx.reasonNarrative, "On-chain transfer reverted");
});
