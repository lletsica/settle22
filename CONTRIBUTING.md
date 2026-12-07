# Contributing to settle22

Thanks for considering a contribution. This project targets enterprise payment
integration, so correctness and clarity matter more than speed.

## Ground rules

- **Standards first.** The ISO 20022 message is the source of truth. Do not bend
  the standard to fit the chain.
- **Never break idempotency.** Settlement must never execute twice for the same
  key.
- **Tests with every behavior change.** Message-mapping and status-mapping changes
  require fixtures proving the previous behavior still holds.
- **English** for code, comments, docs, and commit messages.

## Workflow

1. Open an issue describing the change before large work.
2. Fork and branch (Conventional Commits, e.g. `feat: add pacs.002 ACSC mapping`).
3. Keep the spec (`docs/SPEC.md`) in sync with behavior.
4. Open a pull request with tests and a clear description.

## Development

```bash
npm install
npm run build
npm test
```

## Security

For security-sensitive issues (settlement path, idempotency, key handling), do
not open a public issue first — contact the maintainer privately.
