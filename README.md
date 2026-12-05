# Nellai PowerCalc

Static India-wide electricity **estimator** with Tamil Nadu illustrative slabs, user-entered rates for other states/UTs, browser history, optional Firebase email/password or Google authentication and Firestore history, and Cloudflare Workers AI advice.

## Run locally

Serve the repository directory (for example `python3 -m http.server 8080`) and open `http://localhost:8080`. The calculator and browser history work without Firebase configuration. Set the Firebase web config in `config.js` to enable accounts and synced history.

## Firebase setup (optional)

1. Create a Firebase project and register a web app. Copy its complete public web configuration into `config.js` (`apiKey`, `authDomain`, `projectId`, `appId`, and optional storage/messaging fields). These browser settings are not service-account credentials.
2. In Firebase Console, enable **Authentication → Email/Password** and **Google** sign-in providers, and create a **Cloud Firestore** database.
3. From the repository directory, install/use the Firebase CLI, select your project (`firebase use --add`), and deploy the rules and index: `firebase deploy --only firestore:rules,firestore:indexes`.
4. Add your local and production app domains under Firebase Authentication → Settings → Authorized domains.
5. The app writes estimates to `calculations` documents, each tagged with the authenticated user's UID. `firestore.rules` restricts reads and writes to that user. Never deploy permissive rules or include a Firebase Admin service-account key in browser code.

The current `app.js` calls a small compatibility interface for its Auth/history operations; `firebase-compat.js` implements that interface with Firebase Authentication and Firestore. Supabase is not contacted. Google sign-in uses a Firebase popup. The history view loads at most 200 recent records.

### Moving existing Supabase accounts/data

This application uses Supabase email/password auth and a `calculations` table. Firebase does not automatically transfer users or password credentials. If you have existing production Supabase data, export it and migrate it before switching users; map each calculation's owner to the corresponding Firebase Auth UID and preserve document IDs where useful. Do not run third-party migration scripts with service credentials unless you have audited them and understand the account/password-hash compatibility. The linked [Supabase-To-Firebase-Migration guide](https://github.com/charlotteliang/Supabase-To-Firebase-Migration/tree/main/migration_to_firestore) is a reference, not an automatic migration run by this app.

## Cloudflare deployment and AI

1. Install Wrangler and authenticate with Cloudflare.
2. Run `npx wrangler deploy` using `wrangler.toml`. The Cloudflare Worker serves the static app and routes `/api/advice` to Workers AI. Enable Workers AI for the Cloudflare account.
3. The app sends only estimate inputs to the Worker. Keep AI credentials and secrets on the server side; do not put secrets in `config.js`.
4. Cloudflare plan quotas and charges may apply. The UI provides fallback tips if AI is unavailable.

## India-wide tariff approach and limitations

The location selector covers Indian states and union territories. No unverified rates are invented for states: outside Tamil Nadu, enter the average per-kWh rate and applicable duty from your provider. Tamil Nadu figures are illustrative and are not an authoritative or complete TANGEDCO/TNPDCL tariff.

This is an estimate tool, not an official utility product or a guaranteed bill calculator.
