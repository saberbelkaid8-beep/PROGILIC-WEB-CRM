# PROGILIC CRM v3 — Cloudflare Pages Deployment Guide

This guide details how to deploy PROGILIC CRM v3 (Vite SPA + Cloudflare Pages Functions `/api/push/[route]`) to production on **Cloudflare Pages** with Firebase Authentication and Cloud Firestore.

---

## 1. Build Configuration (Cloudflare Pages)

In your Cloudflare Pages project dashboard (**Settings -> Builds & deployments**):

| Setting | Value |
| --- | --- |
| **Framework preset** | Vite (or None) |
| **Build command** | `npm run build` |
| **Build output directory** | `dist` |
| **Functions directory** | `functions` (auto-detected at `/functions/api/push/[route].js`) |
| **Node.js compatibility / version** | Node `20` or `22` (Pages Functions Web Push runs purely on Web Crypto `crypto.subtle` with zero Node dependencies) |

---

## 2. Required Production Secrets & Environment Variables

Set these variables under **Settings -> Environment variables** in Cloudflare Pages (**Production** and **Preview** if using preview deployments):

| Variable | Type | Purpose & Format |
| --- | --- | --- |
| `VAPID_PUBLIC_KEY` | Plain / Secret | URL-safe base64 uncompressed P-256 VAPID public key (65 bytes). Must match `VAPID_PRIVATE_KEY`. |
| `VAPID_PRIVATE_KEY` | **Encrypted Secret** | URL-safe base64 P-256 VAPID private scalar (32 bytes). |
| `VAPID_SUBJECT` | Plaintext | Contact URI, e.g. `mailto:progilicservice@gmail.com`. |
| `STAFF_SESSION_SECRET` | **Encrypted Secret** | Dedicated CSPRNG random secret (`>= 32` characters, e.g. `openssl rand -base64 48`) used to HMAC-sign `X-Staff-Session` tokens. |
| `CRON_SECRET` | **Encrypted Secret** | Optional secret (`>= 16` chars) authorizing scheduled/headless `POST /api/push/recover-outbox` calls via the `X-Cron-Key` header. |
| `GEMINI_API_KEY` | **Encrypted Secret** | Optional server-side Gemini AI assistant key (only needed if AI quick-action features are enabled on Node server). |

> **Important**:
> - Generate a fresh VAPID keypair once (`npx web-push generate-vapid-keys`) and store the same pair consistently. If you rotate `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` later, users must click **"تفعيل الإشعارات"** on their devices to re-subscribe against the new public key.
> - Production fails closed (`HTTP 503`) if `VAPID_PUBLIC_KEY` or `VAPID_PRIVATE_KEY` is missing—ensuring browsers never register against ephemeral keys.

---

## 3. Firebase Console Configuration Required for Production Domain

1. **Authorized Domains**:
   - Open Firebase Console -> **Authentication -> Settings -> Authorized domains**.
   - Add your Cloudflare Pages production domain (e.g. `progilic-web-crm.pages.dev` and any custom domain like `crm.progilic.com`) so Google/Email Auth and ID token issuance work cleanly.
2. **Named Firestore Database & Rules**:
   - Database ID in `firebase-applet-config.json`: `ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7`
   - Ensure `firestore.rules` is deployed to that named database (`firebase deploy --only firestore:rules` or via project deploy tooling).
3. **Starter Tier GCP IAM Constraints (External Blockers)**:
   - On Google-hosted Starter Tier project `gen-lang-client-0400245577`, GCP Service Account credentials (`firebase-admin` / Firestore Privileged IAM) are not available to external servers.
   - As a result, `/api/push/recover-outbox` executes authenticated recovery cleanly via the active client's Firebase ID Token (and supports `CRON_SECRET` / `X-Cron-Key` validation), while an **autonomous multi-tenant Cloudflare Cron Worker** running with zero active browser sessions requires migrating to an owned Blaze/Standard Firebase project with a Service Account JSON stored in Cloudflare Secrets.
   - Likewise, switching Firestore SDK rules on `pushDevices` / `notifications` / `pushOutbox` to `allow read: if false` requires Service Account IAM on the backend.

---

## 4. Pre-Deployment Verification Checklist

Run these commands locally before pushing/uploading to Cloudflare Pages:

```bash
npm run check:integrity
npm run lint
npm run build
npx vitest run tests/unit/push-permission-parity.test.js tests/unit/notifications.test.js tests/unit/notifications-deep.test.js tests/unit/webpush-edge.test.js tests/unit/push-security-hardening.test.js tests/unit/push-reliability-regression.test.js tests/unit/timeline.test.js tests/unit/employee-sync.test.js
```

---

## 5. External Post-Deployment Smoke Checks (Live Production Only)

After deploying to Cloudflare Pages, perform these live checks in an actual HTTPS browser & mobile device (these require live Cloudflare secrets, live Firebase Auth, and real APNs/FCM push endpoints):

1. `GET https://<your-domain>/api/push/vapid-public-key`
   - Must return `HTTP 200` with `{ "publicKey": "...", "configuredFromEnv": true }` (confirming secrets are active and `503` fail-closed is cleared).
2. `GET https://<your-domain>/manifest.webmanifest` and `/sw.js`
   - Must return `HTTP 200` cleanly without SPA fallback HTML.
   - Install as PWA on Desktop Chrome/Edge and Android Chrome (or iOS 16.4+ Safari **"Add to Home Screen"**).
3. **Multi-Device Push, Preferences Sync & Actor Exclusion Test**:
   - Log in as Tenant + Employee A (`GERANT`) on Desktop Chrome, enable Push Notifications.
   - Log in as Employee B (with e.g. `credits.view`) on Mobile PWA and Tablet/Second Browser, enable Push Notifications on both.
   - Update category notification preferences on Employee B's desktop -> verify peer device reflects the updated category/privacy preferences on reload.
   - Have Employee B record a credit/payment -> Desktop Chrome (Employee A) receives the OS push notification even with the CRM tab closed; neither of Employee B's own devices receives an OS notification about Employee B's own action.
4. **Revocation (`sessionVersion`) & Shared-Device Switch Test**:
   - Revoke Employee B's `credits.view` permission, change Employee B's password, or invoke `POST /api/push/staff-session` (`action: 'revoke'`) -> active `X-Staff-Session` tokens immediately fail with `401 SESSION_REVOKED`, forcing clean re-authentication.
   - Log out / switch staff on a shared terminal -> verify `X-Staff-Session` is cleared and the previous employee no longer receives notifications on that device.
