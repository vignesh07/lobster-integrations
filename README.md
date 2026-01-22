# Lobster Integrations

This repo contains optional integrations and recipes that build on **Lobster** but are **not** considered core/Clawdbot-first.

- Gmail recipes via the `gog` CLI live here.
- Slash-command integrations for other agent CLIs live here.

Core Lobster runtime + Clawdbot-first recipes live in the main Lobster repo.

## Contents

- `src/workflows/email_triage.js` — legacy gmail triage workflow (requires `gog`)
- `src/recipes/gmail/*` — recipe form of Gmail triage
- `integrations/*` — slash-command integrations for other CLIs

## Notes

This repo is intentionally allowed to evolve quickly; it may change significantly.
