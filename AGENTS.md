# Instructions for AI assistants

Consent Keeper: a mobile consent app, a consent service, an SDK and a demo shop. Read `README.md`, then `docs/protocol.md` and `docs/design.md`.

## Rules that must not break

- When in doubt, deny. An error, a timeout or an unknown state never allows processing.
- A withdrawal takes effect within 60 seconds in every app, even if alerts are lost. Do not raise the 30-second answer life.
- A consent changes only through `saveConsent` in `server/src/consents.ts`, which writes the history in the same transaction.
- Never put names, emails or secrets in the history or the logs.
- Every organization query is limited to that organization. A record of another one returns the same 404 as a missing one.
- Withdrawing takes no more steps than allowing. Nothing is selected in advance.
- No custom cryptography. Use `jose` and `node:crypto`.
- Keep consent rules in `server/src/domain.ts` as plain functions, with tests for the denied cases.

## Working here

- TypeScript runs directly in Node 22, so use only syntax that can be erased (no enums or parameter properties) and `.ts` in imports.
- Every sentence for individuals goes in `apps/keeper/src/lib/words.ts`, in every language, in plain words.
- Before finishing: `npm run typecheck`, `npm test`, and for screen changes `npm run build:web && npm run e2e`.
- Update `docs/protocol.md` and `docs/openapi.yaml` in the same change as the API.
- Add an entry to `docs/ai-usage-log.md`. State only checks that really happened. Never put real personal data in a prompt, a test or the demo data.
