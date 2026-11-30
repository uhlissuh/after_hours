# After Hours Crafts owner setup

The public site can remain on the free Cloudflare Pages URL. The private inventory dashboard is at `/admin/` and uses Google sign-in restricted to `alissasobo@gmail.com` and `maxbrunsfeld@gmail.com`.

## 1. Create the D1 database

In Cloudflare:

1. Open **Workers & Pages → D1 SQL database → Create database**.
2. Name it `after-hours-crafts`.
3. Open the database's **Console**.
4. Run the contents of `schema.sql`.
5. Copy the database ID into `wrangler.toml`, replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.
6. In the Pages project, open **Settings → Functions → D1 database bindings**.
7. Add the binding `DB` and select the `after-hours-crafts` database.

## 2. Create Google OAuth credentials

In [Google Cloud Console](https://console.cloud.google.com/):

1. Create or select a project.
2. Configure the OAuth consent screen.
3. Create an OAuth client with application type **Web application**.
4. Add this authorized redirect URI, replacing the hostname with the deployed Pages URL:

   `https://YOUR_PROJECT.pages.dev/api/auth/callback`

5. In Pages project settings, add these encrypted environment variables:

   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`

The code only permits `alissasobo@gmail.com` and `maxbrunsfeld@gmail.com` after Google returns the profile.

## 3. Create the photo bucket

Product images are stored in Cloudflare R2 and served through the Pages Function at `/api/uploads`.

Create the bucket:

```bash
npx wrangler r2 bucket create after-hours-crafts-images
```

The `IMAGES` binding is already declared in `wrangler.toml`. If your Pages project uses dashboard bindings instead, add an R2 bucket binding named `IMAGES` and select `after-hours-crafts-images`.

## 4. Database migrations

`./scripts/start-local.sh` automatically runs:

```bash
npm run migrate:local
```

before starting the local Pages server.

To apply pending migrations to the live Cloudflare database, run:

```bash
./scripts/migrate-production.sh
```

The script uses the Cloudflare account authorized by `npx wrangler login`, shows the pending migrations, and asks for confirmation before changing the live database. No Cloudflare API token or GitHub Actions secret is needed.

## 5. Connect Stripe Checkout

Stripe Checkout collects a US shipping address and adds one shipping charge to each order. Live checkout is available to visitors. Only signed-in approved admins can opt into sandbox mode for their own session; with sandbox unchecked, their purchases are real.

1. Create a [general sandbox](https://docs.stripe.com/sandboxes) in Stripe and open it. Under API keys, copy its `sk_test_...` secret key.
2. In the Cloudflare Pages project, open **Settings → Variables and Secrets**. Add these **encrypted** secrets for Production:

   - `STRIPE_SANDBOX_SECRET_KEY`: sandbox `sk_test_...`
   - `STRIPE_LIVE_SECRET_KEY`: live `sk_live_...` or restricted `rk_live_...` (get this from the live Stripe account, not the sandbox). A restricted key needs Checkout Sessions read and write permissions for creation, retrieval, and expiration.

3. In the Stripe sandbox, open **Workbench → Webhooks**. Create a **Snapshot** webhook endpoint (our handler expects `event.data.object`) for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired` with URL:

   `https://after-hours-crafts.pages.dev/api/stripe/sandbox-webhook`

4. Copy that endpoint's `whsec_...` signing secret into the Cloudflare Production secret `STRIPE_SANDBOX_WEBHOOK_SECRET`.
5. Switch to the *live* Stripe account and create a separate Snapshot webhook for the same four events with URL:

   `https://after-hours-crafts.pages.dev/api/stripe/webhook`

6. Put its **different** `whsec_...` secret in `STRIPE_LIVE_WEBHOOK_SECRET`. Stripe API keys and webhook signing secrets are not interchangeable.
7. Redeploy after setting the secrets. Sign in at `/admin/`, select **Use Stripe sandbox in this signed-in browser**, and open the shop in the *same browser*. A banner marks sandbox checkout. With the checkbox off, approved admins see a clear live-checkout banner; public visitors always use live checkout.

For local testing, add `STRIPE_SANDBOX_SECRET_KEY=sk_test_...` to `.dev.vars` (which is ignored by Git), then run `./scripts/start-local.sh --stripe`. This starts the project-installed Stripe CLI with the same sandbox key, forwards the four sandbox events to localhost, and passes its temporary `whsec_...` signing secret to Wrangler as a local binding without writing it to a file. Press Ctrl+C to stop both processes. The Stripe CLI signing secret differs from the Dashboard webhook endpoint secret; do not put the Dashboard secret in `.dev.vars` when using `--stripe`. Plain `./scripts/start-local.sh` runs without Stripe CLI.

Apply pending migrations to production using `./scripts/migrate-production.sh` **before deploying updated Functions**. This includes `0007_product_dimensions.sql` (optional product dimensions), `0008_workshop_enrollments.sql` (four-seat workshop registration), and `0009_workshop_notes.sql` (optional parent notes). Never commit Stripe secrets or paste them into a chat. Sandbox purchases must be labeled as tests; they do not reduce real inventory.

The January 25, 2027 pajama-pants workshop uses a separate $100 Stripe Checkout Session. A registration claims one seat when payment starts and confirms it only after the signed paid webhook arrives. Failed or expired sessions release their seat; loading availability or starting another signup checks overdue live sessions against Stripe. Admins can view paid registrations, including parent contact and child details, under **Workshops** and use its email links to contact families manually. Only the enrollment ID, not the child's details, is sent in Stripe metadata. Keep those details private. Sandbox signups do not claim live seats.

For live orders, starting checkout atomically claims stock when the pending order and its items are created. Stripe sessions expire after 31 minutes; a paid webhook keeps the stock deducted, while Stripe's failed or expired webhook restores it once. Adding to a local bag never reserves stock. As a fallback for missed webhooks, loading the shop or starting a checkout checks a bounded set of overdue orders against Stripe; only a Stripe-confirmed expiration or failure restores stock, while a completed paid session is recorded as paid. This is lazy, not a timer: with no visits, stock remains held. Orders without a recorded Stripe session ID need manual reconciliation. Before any public launch, explicitly review the admin-only checkout gate and re-test the live webhook.

## 6. Deploy

Push the project to GitHub. Pages will deploy the `functions/` directory along with the site. Open `/admin/` and choose **Continue with Google**.

For local development, Pages Functions and D1 need Wrangler rather than the plain Python server:

```bash
npx wrangler pages dev .
```

The simple `python3 -m http.server 8000` command still works for previewing the public, static storefront, but it cannot run the `/api` routes.
