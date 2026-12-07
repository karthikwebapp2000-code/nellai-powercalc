# Nellai PowerCalc

Static India-wide electricity **estimator** with Tamil Nadu illustrative slabs, user-entered rates for other states/UTs, browser history, optional Firebase email/password authentication and Cloud Firestore, and Cloudflare Workers AI advice.

## Run locally

Serve the repository directory (for example `python3 -m http.server 8080`) and open `http://localhost:8080`. The calculator and guest history work without Firebase. The Firebase web configuration in `config.js` enables authentication and cloud synchronization.

## Firebase setup

1. In the existing Firebase project, enable **Authentication → Email/Password** and create/enable **Cloud Firestore**.
2. Verify `config.js` contains the public Web App configuration for that project. Do not place service-account credentials in this repository.
3. Deploy the repository's rules and indexes from the repository root using the Firebase CLI: `firebase deploy --only firestore:rules,firestore:indexes`.
4. Add local and production hostnames under **Authentication → Settings → Authorized domains**.
5. User records are stored at `users/{uid}/history/{recordId}` and `users/{uid}/collections/{collectionId}`. Rules restrict access to the authenticated UID. Existing top-level `calculations` are retained and read for migration; do not delete them until migration is verified.

The app uses Firebase modular browser SDK 10.12.2 imported from Google's CDN, while retaining a narrow compatibility adapter for the existing vanilla JavaScript app. Guest calculation history is in `nellaiPowerCalcHistory`; guest collection metadata uses `nellaiPowerCalcCollections`. A guest migration is retried on sign-in and local guest keys are removed only after the user documents are persisted and verified. Existing account records with matching IDs are retained rather than replaced.

## Cloudflare deployment

This repository currently contains a Cloudflare Worker deployment (`wrangler.toml` and `worker.js`), not a checked-in Cloudflare Pages build configuration. To preserve the Worker deployment, use `npx wrangler deploy` after authenticating Wrangler and enabling the Workers AI binding as needed. The site is static and has no build step. If using Cloudflare Pages instead, configure the Pages project to deploy the repository root with no build command; confirm the production project settings and routes in Cloudflare before switching targets. Set Firebase Auth authorized domains for the deployed hostname.

## India-wide tariff approach and limitations

The location selector covers Indian states and union territories. No unverified rates are invented for states: outside Tamil Nadu, enter the average per-kWh rate and applicable duty from your provider. Tamil Nadu figures are illustrative and are not an authoritative or complete TANGEDCO/TNPDCL tariff.

This is an estimate tool, not an official utility product or a guaranteed bill calculator.
