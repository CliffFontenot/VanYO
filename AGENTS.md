# VanYO

VanYO is a Romanian intercity bus app. The friendly greeting is Drum bun! Follow these rules on every change.

## Corridor

Serve only Bucharest, Ploiești, and Sinaia. Do not add other cities.

UI names: București, Ploiești, Sinaia.
Code ids: `bucharest`, `ploiesti`, `sinaia`.

## Stack

- Next.js App Router
- TypeScript
- Tailwind CSS

Write the interface in Romanian. Write code in English: identifiers, comments, and commit messages.

## Money

Show prices in RON only.

## Out of scope

Do not add real (live) payments, maps, or parcels.

Exceptions:

- Local TEST payments. Label every payment TEST in the data and in the UI. Keep this local TEST path as the fallback whenever Stripe is not configured.
- Stripe Checkout in test mode only. Read the key only from the `STRIPE_SECRET_KEY` environment variable (for example in `.env.local`), and never hardcode or commit a key. Accept only keys that start with `sk_test_`. Refuse to use any other key, and never use a live key (`sk_live_`, `rk_live_`). The server sets the amount, never the browser. Label the Stripe path TEST MODE in the UI. No Stripe Connect, no payouts, and no other payment providers.
- A Stripe webhook in TEST MODE only: one `checkout.session.completed` handler at `/api/stripe/webhook`. Verify every event's signature with `STRIPE_WEBHOOK_SECRET` (read from the environment, must start with `whsec_`, never hardcoded or committed). Ignore other event types, reject live-mode events, and never use live keys. No Connect or payout events. Keep the `/pay/return` verification working without the webhook.
- The OpenStreetMap embed on /trips/[id] (iframe, no API key) that shows the bus position. Add no other maps or map libraries.

## Seed data

Label every seeded record SAMPLE, in the data and in the UI.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
