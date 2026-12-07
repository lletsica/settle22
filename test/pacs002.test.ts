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
