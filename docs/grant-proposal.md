# Grant Proposal — settle22

**Open-source ISO 20022 ↔ stablecoin settlement adapter for payment companies.**

## One-liner

Settle ISO 20022 payments in USDC and get standards-compliant status back —
without rebuilding the integration glue.

## Problem

Stablecoin payment companies sit between two worlds: banks and schemes that speak
ISO 20022, and on-chain rails that speak transfers, finality, and reorgs. Every
company re-implements the translation in-house — message parsing, status mapping,
retries, reconciliation — bespoke, fragile, and duplicated across the industry.
There is no clean, open, standards-compliant implementation of this bridge.

## Solution

An Apache-2.0 library and reference implementation that:

1. Parses and validates ISO 20022 `pacs.008` and `pacs.002`.
2. Settles a validated `pacs.008` as a USDC transfer on Base.
3. Returns an on-chain outcome as a standards-compliant `pacs.002` status.
4. Guarantees idempotency, retries, and finality-aware confirmation.

Specification: [`SPEC.md`](SPEC.md).

## Why me

Years of enterprise payments and ISO 20022 integration between banks and telecom
operators. The hard part of this project — message semantics, status workflows,
idempotency, reconciliation — is integration engineering, which is the author's
core discipline. The on-chain surface is intentionally thin.

## Milestones

| ID | Deliverable | Done when |
| --- | --- | --- |
| M1 | ISO 20022 parser + validator (`pacs.008`, `pacs.002`) | Valid/invalid message fixtures pass; schema-driven types published |
| M2 | Settlement engine (USDC on Base) | A validated `pacs.008` settles on Base testnet with idempotency + finality handling |
| M3 | Status mapper + demo + docs | `pacs.002` status is correct for ACSC/PDNG/RJCT; `docker-compose` demo runs; docs published |

## Timeline

Approximately 4 weeks for a single developer for M1–M3.

## Budget (range)

Low-four to low-five figures (see current program terms). Indicative split:

- ~65% development (parser, engine, status mapper, tests).
- ~15% documentation, demo, and landing page.
- ~15% a light independent security review of the settlement path.
- remainder: testnet infrastructure.

## Success metrics

- Number of payment companies integrating the library.
- Messages processed and settled.
- Chains supported.
- Time-to-first-settlement for a new integrator.

## Openness

Apache 2.0 (explicit patent grant, enterprise-friendly). Public repo, public
specification, public issue tracker.

## Sustainability

Grants fund the open core. Sustainability comes from a hosted/managed service and
support contracts — grants are fuel, not oxygen.

## Risks and limitations

- **Regulation.** Payments are regulated; the project targets the *integration
  layer*, not custody or settlement licensing.
- **Bank sales cycles.** Direct bank adoption is slow; Stage 1 targets
  dev-first stablecoin payment companies.
- **Chain dependency.** Stage 1 assumes USDC availability and EVM finality
  semantics on the chosen chain.

## Current status

Repository scaffolded with this specification and plan. Implementation next.

---

> Note: grant amounts and programs change year to year. Verify the current
> terms and deadlines of each target program before applying. Likely targets:
> payments-focused chains (e.g. Stellar SCF), institutional tokenization
> programs (e.g. Avalanche Evergreen), and stablecoin/USDC ecosystem funds
> (e.g. Base, Circle).
