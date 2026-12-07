# Nellai PowerCalc

Static India-wide electricity **estimator** with Tamil Nadu illustrative slabs, user-entered rates for other states/UTs, browser history, optional Firebase Email/Password Authentication, and Cloudflare Workers AI advice.

## Run locally

Serve the repository directory (for example `python3 -m http.server 8080`) and open `http://localhost:8080`. Calculator and local history/collections work in the browser. `config.js` contains the public Firebase web-app configuration used only for Email/Password authentication.

## Authentication and saved data

Firebase is used only for Email/Password Authentication. The app does not initialize or call Cloud Firestore. History and saved collections are stored in browser `localStorage` and are device/browser-specific; they do not sync across devices and can be lost when browser data is cleared.

Storage keys:

- Guest history: `eb_guest_history`
- Guest collections: `eb_guest_collections`
- Signed-in history: `eb_user_{uid}_history`
- Signed-in collections: `eb_user_{uid}_collections`

Each Firebase UID gets separate local keys. Signing out displays guest data; signing into another account selects that account's namespace. No private collection/history data is sent to Firebase. Older guest history and collection keys are imported locally into guest storage.

Firebase web configuration is public by design. Never place service-account credentials or Firebase Admin keys in frontend files.

## Cloudflare deployment

This repository includes a Cloudflare Worker deployment (`wrangler.toml` and `worker.js`), not a checked-in Cloudflare Pages build configuration. The site has no build step. Deploy the existing Worker with `npx wrangler deploy` after authenticating Wrangler and configuring Workers AI if needed. If deploying through Cloudflare Pages, configure the project to publish the repository root with no build command and verify the Pages project settings separately.

## India-wide tariff approach and limitations

The location selector covers Indian states and union territories. No unverified rates are invented for states: outside Tamil Nadu, enter the average per-kWh rate and applicable duty from your provider. Tamil Nadu figures are illustrative and are not an authoritative or complete TANGEDCO/TNPDCL tariff.

This is an estimate tool, not an official utility product or a guaranteed bill calculator.
