# Deploy on Vercel

Push this repository to GitHub, then import the project on Vercel. Serverless functions run in Frankfurt (`fra1`). Do not deploy live keys.

Set these environment variables in the Vercel project. Do not commit them.

- `DATABASE_URL`: the Supabase transaction pooler URI, port 6543.
- `STRIPE_SECRET_KEY`: a Stripe test secret key only (`sk_test_…`). Any other key is refused.
- `STRIPE_WEBHOOK_SECRET`: the test webhook signing secret (`whsec_…`).
- `DRIVE_PIN`: the operator PIN.
- A publishable test key (`pk_test_…`) only if the app reads one. It does not today. Never set `pk_live_`, `sk_live_`, or `rk_live_`.

After the first deploy, create a Stripe test webhook for `https://THE_VERCEL_URL/api/stripe/webhook` and the event `checkout.session.completed`. Copy that endpoint's signing secret into `STRIPE_WEBHOOK_SECRET`.
