# PROGILIC CRM v3 — Hardening & Release Walkthrough

This document summarizes the four security and reliability remediations applied to **PROGILIC CRM v3**, along with verification proofs covering source, Cloud Firestore rules, server/edge push APIs, build artifacts, and the release bundle.

---

# Security Summary

## 1. Public Asset & PII Hygiene
- **Removed** `public/assets/aistudio/progilic_crm_clients_since_2025-11-15_99a66b12.md` and 25 unreferenced scratch/screenshot/prototype files from `public/assets/aistudio/` and `public/`.
- **Retained** strictly required runtime assets (`public/assets/aistudio/progilic-logo-p.png`, `public/css/*`, `public/icons/*`, `public/manifest.webmanifest`, `public/sw.js`).
- **Build & Archive Hygiene**: Rebuilt `dist/` cleanly and regenerated `progilic-crm-v3-release.zip` excluding secrets, screenshots, scratch data, and exports.

## 2. Hardened Firestore Security Rules & Client-SDK Tamper Mitigation
Because all employees inside a workspace authenticate under the shared tenant Firebase Auth UID (`users/{userId}`), Cloud Firestore Security Rules (`firestore.rules`) alone cannot verify internal employee session tokens without custom Firebase claims. Therefore, a defense-in-depth architecture now isolates internal operations:
- **`pushDevices` (`users/{userId}/pushDevices/{deviceId}`)**:
  - Client-side code no longer writes or deletes `pushDevices` directly via the Firebase SDK (`notificationService.js`, `staffActions.js`). All device mutations route strictly through authenticated server/edge endpoints (`/api/push/register` and `/api/push/unregister`), which enforce `X-Staff-Session` and ownership checks.
  - Every newly registered or tombstoned `pushDevices` document carries an **HMAC-SHA256 `deviceAttestation`** (`server/staffSession.js`) over `uid | deviceId | staffId | active | removed | sha256(endpoint)`.
  - `verifyDeviceAttestation()` rejects post-cutoff unattested devices (`unattested_device`) and any device whose `staffId`, `active`, `removed`, or `endpoint` was altered directly via the SDK (`invalid_device_attestation`). Legacy pre-rollout devices created before `ATTESTATION_REQUIRED_AFTER_ISO` remain functional while new registrations immediately receive attestation.
  - `firestore.rules` enforces `deviceAttestation` 64-hex format, immutable `uid` & `createdAt`, valid push subscription maps (`https://` endpoints), and **`allow delete: if false;`** (deletions use attested tombstones `removed: true`).
- **`notifications` (`users/{userId}/notifications/{notificationId}`)**:
  - `allow create` requires a valid `activityId` anchored to an existing document in `users/{userId}/activities/{activityId}` whose `type` matches `incoming().type` and whose `userId` matches `incoming().actorStaffId`.
  - `allow update` restricts client SDK updates strictly to `['readByStaffIds', 'dismissedByStaffIds']` with monotonic set growth (`incoming().readByStaffIds.hasAll(existing().readByStaffIds)` and `incoming().dismissedByStaffIds.hasAll(existing().dismissedByStaffIds)`), blocking overwrites of notification content, actor, or permissions.
  - **`allow delete: if false;`**.
- **`employees` (`users/{userId}/employees/{employeeId}`)**:
  - Tightened `role` enum (`GERANT`, `employee`, `gerant`, `admin`, `manager`, `staff`).
  - Blocks creating non-Gérant employees with `role: 'GERANT'` / `'gerant'`, prevents non-Gérant profiles from escalating to `GERANT`, prevents disabling or demoting `gerant` / `gerant-1`, and prevents stripping `passwordHash`.
  - *(Architectural boundary)*: Because all staff share a single Firebase UID for Firestore rules evaluation, direct authenticated SDK calls carrying the tenant Firebase token can still create raw employee/client documents within tenant schema rules. Authoritative push routing, session minting, device attestation, and password verification therefore rely strictly on server-verified credentials and HMAC tokens rather than trusting client claims.

## 3. Mutation-Bound Activity Emission & Firestore Activity Verification
- **`ACTOR_EMIT_PERMS_BY_EVENT` (`server/pushCore.js`)**: Rewrote `canStaffEmitActivityType()` so read-only `.view` permissions (such as `credits.view`, `clients.view`, `tasks.view`, `issues.view`, `backup.view`, `contacts.view_history`) can **never** authorize emitting push notifications. Only concrete mutation/execution permissions (e.g., `credits.create`, `credits.collect`, `clients.edit`, `backup.restore`, `contacts.delete_entry`) are accepted, and unknown activity types fail closed for non-Gérant staff.
- **`verifyActivityForDispatch()` (`server/pushCore.js`)**: Before sending any push on `/api/push/dispatch`, the server fetches `users/{uid}/activities/{activityId}` from Cloud Firestore and asserts:
  1. The activity document exists under the same tenant (`actorUid === uid`).
  2. `activityDoc.type` matches `notification.type`.
  3. `activityDoc.userId` matches the authenticated `X-Staff-Session` staff ID (`callerStaff.id`).
  4. Bulk sync/migration records (`crm-sync`, `migration`) and stale activities (> 48h) are rejected.

## 4. Durable Outbox Recovery & Duplicate Prevention
- Deterministically links `pushIdempotency` locks (`idem_<hash>`) and `pushOutbox` ledger entries (`out_<hash>`), recording `deliveredDeviceIds`, `goneDeviceIds`, `lastAttemptAt`, and authoritative sanitized dispatch metadata.
- Added **`POST /api/push/recover-outbox`** (`server/pushCore.js`, `server/pushEngine.js`, `functions/api/push/[route].js`) plus retry resumption inside `/api/push/dispatch`:
  - Recovers `partial`, `failed`, or stale `processing` (`>= 15s`) outbox entries within 24 hours (capped at 5 attempts).
  - Skips every device ID already present in `deliveredDeviceIds` so previously succeeded devices never receive duplicate OS push notifications.
  - Client triggers `recoverPendingPushOutbox()` cleanly (`src/business/notificationService.js`, `src/business/actions/staffActions.js`) on login/direct switch, `online` reconnection, and after partial/failed dispatches.

---

## PoC Verification

All checks were executed directly against the updated codebase and hardened modules:

1. **Automated Unit & Security Suite (`tests/unit/push-security-hardening.test.js`, `notifications-deep.test.js`, `notifications.test.js`, `webpush-edge.test.js`, `employee-sync.test.js`, `presentation.test.js`)**:
   - **50 / 50 tests passed** covering:
     - Zero client exports / phone PII / markdown exports under `public/`.
     - Rejection (`403`) of `.view`-only employees trying to emit mutation push events, and verification that `ACTOR_EMIT_PERMS_BY_EVENT` contains zero `.view` permissions.
     - Rejection (`400` / `403`) of `/api/push/dispatch` requests missing `activityId`, pointing to non-existent activities, or mismatching actor/type against Firestore `activities/{activityId}`.
     - Rejection (`unattested_device` / `invalid_device_attestation` / `403`) of forged post-cutoff SDK `pushDevices` and `staffId`-tampered devices across both `/api/push/dispatch` and `/api/push/test`.
     - Partial delivery recovery (`503` on second device -> outbox `'partial'` with `deliveredDeviceIds: ['dev_first_ok']`) followed by `POST /api/push/recover-outbox` completing delivery strictly to the missed device (`sentCount: 1`, zero duplicate sends to `'dev_first_ok'`, outbox `'completed'`).
     - Structural verification of hardened rules in `firestore.rules`.
2. **Integrity, ESLint Security Rules & Deployment**:
   - `npm run check:integrity` passed (120 files scanned, zero phantom dependencies).
   - `npm run lint` (`@firebase/eslint-plugin-security-rules`) passed with zero errors.
   - Deployed updated `firestore.rules` cleanly via `DeployRules`.
3. **Production Build & Clean Archive Check**:
   - Built production bundle cleanly via `vite build` (`dist/`) and packaged `progilic-crm-v3-release.zip` without client exports, secrets, or scratch files.
