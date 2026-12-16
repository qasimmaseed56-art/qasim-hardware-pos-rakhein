<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project specifications (read before changing features)

* The software follows **both** specifications in [`docs/`](docs/README.md): the original blueprint and the new SRS.
  Where they differ, follow the decisions listed in `docs/README.md`.
* The AI assistant (Phase 3) must do exactly what [`docs/AI-ACTIONS-SPEC.md`](docs/AI-ACTIONS-SPEC.md) lists, and nothing outside it:
  answer at once for read-only questions, show a full draft and wait for "Haan" before changing money or stock,
  ask when names/sizes are similar, never show Total Mall to a Cashier (profit and purchase price may be shown: final role
  decision, 16 Dec 2026, see `docs/README.md`), and log every action.
* Business rules live in `src/lib/services/` and permissions in `src/lib/permissions.ts`; screens and the AI must both go through them.
