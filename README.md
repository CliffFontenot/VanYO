# VanYO

Romanian intercity bus search for the Bucharest–Ploiești–Sinaia corridor. The greeting is Drum bun!

The interface is in Romanian. Prices are in RON. Schedules are sample data and are labeled SAMPLE.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Stripe test webhook

Checkout stays in TEST MODE. `STRIPE_SECRET_KEY` must start with `sk_test_`. A missing key keeps the local TEST payment button. Any other key refuses to run.

When a rider pays and never opens `/pay/return`, Stripe can still mark the saved payment Achitat. The return page keeps verifying the session on its own if the webhook is not configured.

Put `STRIPE_WEBHOOK_SECRET` in `.env.local`. It must start with `whsec_`. Forward test events with the Stripe CLI:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

The CLI prints a signing secret. Store that value as `STRIPE_WEBHOOK_SECRET`. The route accepts only `checkout.session.completed` in test mode. Live mode, Connect, and payouts are refused.

## Localities

Rider search uses `seed/ro-localities.json`, a one-off OpenStreetMap export (ODbL). Localități © OpenStreetMap contributors. The app does not call OpenStreetMap for this list.

## Web push

Driver and rider notifications use Web Push. If any of these is missing, the buttons stay hidden and nothing is sent. Do not commit the values.

- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT` (a `mailto:` address or the https site URL)
