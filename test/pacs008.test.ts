import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  parsePacs008,
  parseAndValidatePacs008,
  XmlParseError,
} from "../src/index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string): string => readFileSync(join(fixturesDir, name), "utf8");
const codes = (errors: { code: string }[]): string[] => errors.map((e) => e.code);

test("valid pacs.008 parses with expected fields and no validation errors", () => {
  const result = parseAndValidatePacs008(fixture("pacs008.valid.xml"));
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  const msg = result.message!;
  assert.equal(msg.groupHeader.messageId, "MSG-2026-0001");
  assert.equal(msg.groupHeader.numberOfTransactions, "1");
  assert.equal(msg.transactions.length, 1);
  const tx = msg.transactions[0]!;
  assert.equal(tx.endToEndId, "E2E-0001");
  assert.equal(tx.amount, "1000.00");
  assert.equal(tx.currency, "USD");
  assert.equal(tx.uetr, "8d3e6c1a-2b4f-4c9d-9e7a-1f2b3c4d5e6f");
});

test("missing amount yields MISSING_AMOUNT", () => {
  const result = parseAndValidatePacs008(fixture("pacs008.missing-amount.xml"));
  assert.equal(result.ok, false);
  assert.ok(codes(result.errors).includes("MISSING_AMOUNT"));
});

test("invalid currency yields INVALID_CURRENCY", () => {
  const result = parseAndValidatePacs008(fixture("pacs008.invalid-currency.xml"));
  assert.equal(result.ok, false);
  assert.ok(codes(result.errors).includes("INVALID_CURRENCY"));
});

test("non-positive amount yields INVALID_AMOUNT", () => {
  const result = parseAndValidatePacs008(fixture("pacs008.invalid-amount.xml"));
  assert.equal(result.ok, false);
  assert.ok(codes(result.errors).includes("INVALID_AMOUNT"));
});

test("malformed UETR yields INVALID_UETR", () => {
  const result = parseAndValidatePacs008(fixture("pacs008.invalid-uetr.xml"));
  assert.equal(result.ok, false);
  assert.ok(codes(result.errors).includes("INVALID_UETR"));
});

test("malformed XML yields XML_MALFORMED from parseAndValidate", () => {
  const result = parseAndValidatePacs008(fixture("pacs008.malformed.xml"));
  assert.equal(result.ok, false);
  assert.ok(codes(result.errors).includes("XML_MALFORMED"));
});

test("parsePacs008 throws XmlParseError on malformed XML", () => {
  assert.throws(() => parsePacs008(fixture("pacs008.malformed.xml")), XmlParseError);
});
