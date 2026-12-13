import { readFileSync } from "node:fs";

import { runSettlementDemo } from "./demo.js";
import type { ChainConfirmation } from "./settlement.js";

export interface CliArgs {
  inputPath?: string;
  recipientAddress: string;
  txHash: string;
  confirmation: ChainConfirmation;
  help: boolean;
}

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

export const DEFAULT_RECIPIENT = "0x000000000000000000000000000000000000dEaD";
export const DEFAULT_TX_HASH = "0xdemo";
export const DEFAULT_CONFIRMATION: ChainConfirmation = "FINALIZED";

const CONFIRMATIONS: ReadonlySet<string> = new Set(["PENDING", "FINALIZED", "REVERTED"]);

export const USAGE = `settle22 demo — settle a pacs.008 and emit a pacs.002 status report.

Usage:
  npm run demo -- <pacs008.xml> [options]

Options:
  --recipient <address>   Beneficiary wallet address (A2: resolved externally).
  --tx-hash <hash>        Deterministic chain tx hash for the demo (no network).
  --confirm <status>      PENDING | FINALIZED | REVERTED (default: FINALIZED).
  --help                  Show this help.

Output: the emitted pacs.002 as JSON. Exit code 1 when any transaction is RJCT.`;

/** Parse CLI arguments. Throws on unknown options or missing flag values. */
export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    recipientAddress: DEFAULT_RECIPIENT,
    txHash: DEFAULT_TX_HASH,
    confirmation: DEFAULT_CONFIRMATION,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    switch (arg) {
      case "--help":
      case "-h":
        args.help = true;
        break;
      case "--recipient": {
        const value = argv[++index];
        if (value === undefined) throw new Error("--recipient requires a value");
        args.recipientAddress = value;
        break;
      }
      case "--tx-hash": {
        const value = argv[++index];
        if (value === undefined) throw new Error("--tx-hash requires a value");
        args.txHash = value;
        break;
      }
      case "--confirm": {
        const value = argv[++index];
        if (value === undefined || !CONFIRMATIONS.has(value)) {
          throw new Error("--confirm must be one of PENDING, FINALIZED, REVERTED");
        }
        args.confirmation = value as ChainConfirmation;
        break;
      }
      default:
        if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
        if (args.inputPath !== undefined) throw new Error(`Unexpected argument: ${arg}`);
        args.inputPath = arg;
    }
  }

  return args;
}

/**
 * CLI entry point. Returns the process exit code:
 * `0` success/pending, `1` any rejected transaction, `2` usage or I/O error.
 */
export async function main(
  argv: string[],
  io: CliIo = { out: (line) => console.log(line), err: (line) => console.error(line) },
): Promise<number> {
  let args: CliArgs;
  try {
    args = parseArgs(argv);
  } catch (error) {
    io.err((error as Error).message);
    io.err(USAGE);
    return 2;
  }

  if (args.help) {
    io.out(USAGE);
    return 0;
  }
  if (!args.inputPath) {
    io.err("Missing pacs.008 input file.");
    io.err(USAGE);
    return 2;
  }

  let xml: string;
  try {
    xml = readFileSync(args.inputPath, "utf8");
  } catch (error) {
    io.err(`Cannot read ${args.inputPath}: ${(error as Error).message}`);
    return 2;
  }

  const result = await runSettlementDemo(xml, {
    recipientAddress: args.recipientAddress,
    txHash: args.txHash,
    confirmation: args.confirmation,
  });

  io.out(
    JSON.stringify(
      {
        valid: result.ok,
        duplicate: result.duplicate,
        errors: result.errors,
        pacs002: result.pacs002,
      },
      null,
      2,
    ),
  );

  return result.pacs002.transactions.some((tx) => tx.status === "RJCT") ? 1 : 0;
}
