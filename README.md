# Nellai PowerCalc

Static India-wide electricity **estimator** with Tamil Nadu illustrative slabs, user-entered rates for other states/UTs, browser history, optional Supabase email/password accounts, Cloudflare Workers AI suggestions, CSV export, and downloadable estimates.

## Run locally

Serve the repository directory (for example `python3 -m http.server 8080`) and open `http://localhost:8080`. Local calculator and browser history work without cloud configuration. There is no app-level 10,000-unit ceiling or calculation-count quota; input is validated against JavaScript's safe integer range. Hosting, AI inference, and database providers can still enforce their own quotas, pricing, and availability limits. This project cannot guarantee literally unlimited hosted usage.

## Supabase setup (optional)

1. Create a Supabase project and run [`supabase/schema.sql`](supabase/schema.sql) in its SQL Editor.
2. In Authentication settings, enable email/password and configure allowed redirect URLs for localhost and your production domain.
3. Set `supabaseUrl` and the **publishable/anon** key in `config.js`. These are browser-visible values. Never put a service-role secret in this file.
4. Row Level Security policies ensure each signed-in user can only read, insert, or delete their own calculation rows. Unsigned users' history remains in browser local storage.

The history screen fetches the latest 200 cloud rows for display. This is pagination/display behavior, not a calculator usage cap; older records remain in Supabase. Adjust the query if you want a paginated history UI.

## Cloudflare deployment and AI

1. Install Wrangler and authenticate with Cloudflare.
2. From the repository directory run `npx wrangler deploy` using `wrangler.toml`. The Worker serves the static app and routes `/api/advice` to Workers AI. Enable Workers AI for the account if prompted.
3. Configure Supabase values in `config.js` before deployment. For a production workflow, inject a generated config at build/deploy time rather than committing project-specific keys.
4. Workers AI/provider quotas and charges depend on the Cloudflare account and plan. The UI provides non-AI fallback tips if the endpoint is unavailable. The endpoint accepts only validated estimate fields and does not receive names, email addresses, or meter identifiers.

Alternatively, the static files can be published with Cloudflare Pages, but the AI endpoint then needs a Pages Function or a separately deployed Worker and `aiEndpoint` updated in `config.js`.

## India-wide tariff approach and limitations

The location selector covers all Indian states and union territories. No unverified rates are invented for states: outside Tamil Nadu, enter the average per-kWh rate and applicable duty from the relevant DISCOM tariff/bill. Tamil Nadu's legacy slab calculation is explicitly illustrative and may not reflect current tariff orders, billing category, subsidies, fixed charges, FAC, taxes, or other adjustments. The app does not fetch official tariffs. Verify every input and result with the local electricity provider before making payment or financial decisions.

This is an estimate tool, not an official utility product or a guaranteed bill calculator.
