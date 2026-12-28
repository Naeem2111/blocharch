# Demo database (isolated from production)

Production (`blocharch.vercel.app`) and demo (`demo.blocharch.com`) must **not** share a Postgres database.

## Layout

| Surface | Vercel project | Neon | Notes |
| --- | --- | --- | --- |
| Production | `blocharch` | Project `blocharch` → branch **`production`** → DB `neondb` | Live clients only |
| Demo | `blocharch-demo` | Same Neon project → branch **`demo`** → DB `neondb` | Sample data only |

Env flags on the demo Vercel project (already set):

- `BLOCHARCH_DEMO_MODE=1`
- `NEXT_PUBLIC_BLOCHARCH_DEMO_MODE=1`

When either flag is on, the app:

- shows the “Demo environment” banner
- turns off Google Calendar, Google Drive, Google OAuth, and the recruitment Google Sheet
- never calls the n8n webhook and ignores `N8N_API_KEY` and `RECRUITMENT_SYNC_SECRET`
- signs sessions with a demo-only key, so a demo login is not valid on production

## Load sample data onto the demo branch

Sign in to Neon once, then run the reset. The reset looks up the `demo` branch through the Neon CLI and refuses to touch the default or production branch.

```bash
npx neonctl@9 login

# Show which database would be reset. Changes nothing.
npm run db:reset:demo

# Replace everything on the demo branch with sample data.
npm run db:reset:demo -- --confirm
```

The reset creates one admin account, `demo-admin`, plus two sample athlete logins, `athlete01` and `athlete02`. Passwords are generated and printed once. To choose them yourself, set `DEMO_ADMIN_USERNAME`, `DEMO_ADMIN_PASSWORD`, and `DEMO_ATHLETE_PASSWORD` before running.

If Neon has several organizations, pass `--org-id <id>` or `--project-id <id>`.

Sample dates are relative to the day the reset runs, so rerun it whenever the demo data looks out of date.

To try the reset on a local database:

```bash
npm run db:reset:demo -- --local-url postgresql://user:pass@localhost:5432/blocharch_demo --confirm
```

## Other commands

```bash
# Add any missing sample rows without wiping. Local databases, or the verified Neon demo branch only.
npm run db:seed:demo

# Remove demo tour rows from whichever DATABASE_URL is active
node scripts/unseed-demo.mjs --confirm
```

## After changing the demo DATABASE_URL on Vercel

Redeploy `blocharch-demo` so serverless functions pick up the new secret:

```bash
npx vercel link --yes --project blocharch-demo
npx vercel --prod
```

## Do not

- Reset the Neon `demo` branch from its parent. That copies production data back into the demo.
- Point `blocharch` (prod) `DATABASE_URL` at the Neon `demo` branch
- Rely on the unused `blocharch_demo` database name on the production branch for the live demo site (the site uses the **`demo` branch** instead)
