# settle22

**Open-source ISO 20022 ↔ stablecoin settlement adapter.**

`settle22` lets payment companies settle ISO 20022 payment messages in stablecoins
(USDC) and receive standards-compliant status back — without rebuilding the
integration glue for every rail.

> **Status:** **M1 complete** — ISO 20022 `pacs.008` and `pacs.002` parsing and
> validation. **M2 complete** — settlement engine with state machine,
> idempotency, and finality-aware confirmation. **M3 complete** — settlement →
> `pacs.002` status mapper with reason codes and a runnable no-network CLI demo.
> Everything is covered by tests.
> - Message mapping: [`docs/SPEC.md`](docs/SPEC.md)
> - Stage 1 plan: [`docs/grant-proposal.md`](docs/grant-proposal.md)

## The problem

Stablecoin payment companies and fintechs that bridge to the banking world speak
two languages:

- **Banks and payment schemes** speak **ISO 20022** (`pacs.008`, `pacs.002`,
  `camt.053`, …).
- **Settlement rails** speak **on-chain transfers** (USDC, finality, reorgs,
  idempotency).

Today every company re-implements the translation by hand: parsing messages,
mapping status, handling retries, reconciling statements. It is bespoke, fragile,
and duplicated across the industry. There is no clean, open, standards-compliant
implementation of this bridge.

## What settle22 does (Stage 1)

1. **Parse and validate** ISO 20022 `pacs.008` (credit transfer) and `pacs.002`
   (payment status report). ✅
2. **Settle** a validated `pacs.008` as a USDC transfer on an EVM chain (Base
   first).
3. **Report** the on-chain outcome as a standards-compliant `pacs.002` status.
4. **Guarantee** idempotency, retries, and finality-aware confirmation.

Later stages: `camt.053` reconciliation, additional chains, additional message
types.

## Architecture (Stage 1)

```
ISO 20022 pacs.008
        │
        ▼
┌───────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│  Parser/Validator │ ──▶ │ Settlement Engine│ ──▶ │  Chain (USDC)    │
│  (pacs.008)       │     │  idempotency,    │     │  Base / EVM      │
└───────────────────┘     │  retries,        │     └──────────────────┘
                          │  finality        │              │
                          └──────────────────┘              ▼
                                  │              ┌──────────────────┐
                                  └────────────▶ │ Status Mapper    │ ──▶ pacs.002
                                                 │ (ACSC/RJCT/PDNG) │
                                                 └──────────────────┘
```

## Quickstart

```bash
npm install
npm run build   # type-check + compile to dist/
npm test        # run the test suite
npm run demo -- test/fixtures/pacs008.valid.xml   # end-to-end demo, no network
```

## Demo (no network)

`npm run demo -- <pacs008.xml>` feeds a `pacs.008` through the settlement
engine (in-memory store + a fake chain executor) and prints the resulting
`pacs.002` as JSON:

```bash
npm run demo -- test/fixtures/pacs008.valid.xml
npm run demo -- test/fixtures/pacs008.valid.xml --confirm PENDING   # -> PDNG
npm run demo -- test/fixtures/pacs008.valid.xml --confirm REVERTED  # -> RJCT
```

Options: `--recipient <address>` (beneficiary address, A2), `--tx-hash <hash>`
(deterministic chain hash), `--confirm PENDING|FINALIZED|REVERTED`. Exit code is
`1` when any transaction is `RJCT`, `2` on usage/I/O errors.

## Usage (M1)

```ts
import { parseAndValidatePacs008, parseAndValidatePacs002 } from "settle22";

const result = parseAndValidatePacs008(xmlString);
if (!result.ok) {
  for (const e of result.errors) console.error(e.code, e.path, e.message);
} else {
  const tx = result.message.transactions[0];
  console.log(tx.endToEndId, tx.amount, tx.currency);
}
```

## Roadmap

See [`docs/grant-proposal.md`](docs/grant-proposal.md). Milestones:

- **M1** — ISO 20022 parser + validator (`pacs.008`, `pacs.002`) — ✅ done
- **M2** — Settlement engine (USDC on Base, idempotency, finality) — ✅ done
  (engine + ports; real EVM adapter is a later stage)
- **M3** — Status mapper + CLI demo + docs — ✅ done

## Design principles

- **Standards first.** The ISO 20022 message is the source of truth; on-chain is
  an execution detail.
- **Idempotent by design.** Payment retries are inevitable; double-settlement is
  not.
- **Finality-aware.** A confirmed transfer is not a settled payment until
  finality is reached.
- **Enterprise-grade.** Schema validation, observability, and clear failure modes
  from day one.

## License

Apache 2.0 — see [`LICENSE`](LICENSE). Chosen for enterprise adoption (explicit
patent grant, clear terms).

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md).
