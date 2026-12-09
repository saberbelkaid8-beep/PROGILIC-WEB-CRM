# PROGILIC CRM v3 — Security & Authorization Model

This document specifies the zero-trust security architecture governing staff authentication, server/edge push APIs, sensitive data redaction, and Cloud Firestore access rules.

---

## 1. Dual-Layer Authentication (`Firebase ID Token` + `X-Staff-Session`)

PROGILIC CRM operates a multi-employee workspace inside each tenant Firebase Authentication account (`users/{uid}`). Consequently, Firebase Authentication alone only proves **tenant** ownership (`uid`), not **which staff member** is currently operating the terminal.

Every protected `/api/push/*` endpoint (`staff-session` for privileged `switch`/`revoke`, `sync-policies`, `notifications`, `notifications-state`, `devices`, `register`, `unregister`, `dispatch`, `recover-outbox`, `test`) enforces two cryptographic tokens:

1. **Tenant Proof (`Authorization: Bearer <Firebase ID Token>`)**
   - Verified with RS256 signature validation against Google's public keys (`x509` certs in Node; Google JWKs in Cloudflare Pages Functions).
   - Strictly checks `aud === projectId`, `iss === https://securetoken.google.com/${projectId}`, non-empty `sub` (`uid`), and valid `iat` / `exp` timestamps.
2. **Authoritative Staff Session (`X-Staff-Session: <payload>.<hmac>`)**
   - Issued exclusively by `POST /api/push/staff-session` after verifying credentials against Cloud Firestore `users/{uid}/employees`.
   - Signed with Web Crypto **HMAC-SHA256** (`server/staffSession.js`) binding `{ v: 1, uid, staffId, role, sv, iat, exp, jti }` to the tenant `uid` and monotonic `sessionVersion` (`sv`) counter (12-hour TTL).
   - Held **only in JavaScript memory** on the client (`notificationService.js`), never persisted in `localStorage` or `sessionStorage`, and cleared immediately on staff switch, staff logout, `401 SESSION_REVOKED`, or Firebase tenant sign-out.

### Signing Key Resolution & Fail-Closed Production Guarantee

- **Priority 1**: `STAFF_SESSION_SECRET` (minimum 16 characters, recommended dedicated random secret).
- **Priority 2**: Domain-separated SHA-256 KDF derived from `VAPID_PRIVATE_KEY` (`progilic-staff-vapid-kdf-v1:<key>`).
- **Development only**: Per-process CSPRNG ephemeral key generated at runtime (zero hardcoded fallback strings anywhere in the codebase).
- **Production (`NODE_ENV=production` or Cloudflare Edge)**: If neither `STAFF_SESSION_SECRET` nor `VAPID_PRIVATE_KEY` is configured, the server **fails closed (`503`)** rather than minting weak or predictable tokens/subscriptions.

---

## 2. Server-Side Source of Truth (Anti-Spoofing & Revocation Guarantees)

`server/pushCore.js` treats Cloud Firestore as the **only authoritative source of truth**:

- **Ignored Client Claims**: Any `staffList`, `devices`, `permissions`, `requiredPerm`, `sensitivityPerm`, or forged `actorStaffId` included in client POST bodies is completely discarded.
- **Authoritative Actor Identity**: `actorStaffId` is always overwritten from the verified `X-Staff-Session` (`callerStaff.id`).
- **Mutation-Bound Actor Emit Permissions**: Before dispatching any activity notification, `canStaffEmitActivityType(callerStaff, type)` checks `ACTOR_EMIT_PERMS_BY_EVENT` across all 35 `ActivityType`s so concrete write/execution permissions are required—read-only `.view` permissions never authorize emitting notifications (`403 Forbidden`), and unrecognized event types fail closed.
- **Cloud Activity Verification (`verifyActivityForDispatch`)**: Every `/api/push/dispatch` request verifies that the referenced `activityId` actually exists in `users/{uid}/activities/{activityId}` with matching `type`, `actorUid`, and `userId === callerStaff.id` (rejecting synthetic, replayed, or bulk-sync events; allowing up to `24h` window for `source: 'local'` offline queue recovery and `60m` for `online-crm`).
- **HMAC-Signed Device Attestation (`deviceAttestation`)**: Devices written via `/api/push/register` or `/api/push/unregister` receive an HMAC-SHA256 attestation over `uid | deviceId | staffId | active | removed | sha256(endpoint)`. Any post-cutoff device lacking valid attestation or tampered directly via client SDK is rejected (`unattested_device` / `invalid_device_attestation`) by both `dispatch` and `test`.
- **Immediate Revocation (`sessionVersion`) & Account Disablement**: Every protected request reads fresh `employees` records from Firestore and validates `claims.sv === doc.sessionVersion`. Password changes, role changes, account disablement (`status: 'معطل'`), permission toggles/revocations, or `POST /api/push/staff-session` (`action: 'revoke'`) increment `sessionVersion`, invalidating all active tokens immediately with `401 SESSION_REVOKED`. Client `authedPushFetch` responds to `SESSION_REVOKED` by clearing in-memory staff session state and returning the terminal to the staff login portal.
- **Server-Mediated Notifications & Devices Feeds**: The frontend retrieves notification feeds (`GET /api/push/notifications`), updates read/dismiss states (`POST /api/push/notifications-state`), and lists scoped devices (`GET /api/push/devices`, omitting cryptographic subscription keys and `deviceAttestation`) via verified `X-Staff-Session` backend routes rather than exposing peer employees' records through UI filtering alone.
- **Cross-Employee Device Ownership Protection**:
  - Non-Gérant employees can only `register`, `unregister`, or `test` devices linked to their own `staffId`. Attempting to hijack or remove a peer employee's `deviceId` returns `403 Forbidden`.
  - Direct switching (`POST /api/push/staff-session` with `action: 'switch'`) requires the caller to be an active `GERANT` or hold `account.manage_sessions`, verified server-side against Firestore before minting the target employee's `X-Staff-Session`.
- **Credential Hygiene**:
  - Salted SHA-256 verification uses constant-time string comparison (`constantTimeEqualStrings`).
  - No hardcoded `'admin'` password bypass exists on Gérant accounts once a `passwordHash` & `passwordSalt` are stored.
  - `sanitizeStaffForPublicResponse` strips `passwordHash`, `passwordSalt`, `password`, and `pwd` before returning any employee object from `/api/push/staff-session`.

---

## 3. Cloud Firestore Security Rules & Starter Tier Architectural Boundary

All database reads and writes target the project's configured named Firestore database:

- Firebase Project ID: `gen-lang-client-0400245577`
- Firestore Database ID: `ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7`

Key safeguards in `firestore.rules` & `firebase-blueprint.json`:

- Strict tenant ownership (`isOwner(userId)`) across all subcollections under `/users/{userId}`.
- **Starter Tier IAM Limitation (External Blocker)**: Because `gen-lang-client-0400245577` is a Google-hosted Starter Tier project without Service Account IAM credentials (`firebase-admin`), server APIs read/write Firestore using the caller's Firebase ID Token rather than privileged Admin SDK credentials. Closing direct Firestore SDK reads (`allow read: if false` on `pushDevices`, `notifications`, `pushOutbox`, `pushIdempotency`) or switching to per-employee Firebase Auth identities requires migrating to an owned GCP/Firebase project with Service Account IAM or independent Firebase Auth accounts.
- Hardened `employees` rules enforcing schema allowlists including `sessionVersion`, blocking plaintext password fields, and protecting `gerant` / `gerant-1` from deletion.
- Hardened `pushDevices` rules requiring 64-hex `deviceAttestation`, invariant `uid` / `createdAt`, optional monotonic `prefsUpdatedAt`, valid push subscriptions, and **`allow delete: if false`**.
- Hardened `notifications` rules requiring `activityId` anchored to an existing matching `activities/{activityId}` doc, restricting `update` exclusively to monotonic growth of `readByStaffIds` and `dismissedByStaffIds`, and **`allow delete: if false`**.
- Durable append/update-only `pushOutbox` (allowing `'exhausted'` terminal status alongside `maxAttempts`, `nextRetryAt`, `lastError`, `leaseOwner`, `leaseUntil`, and monotonic `deliveredDeviceIds`) and `pushIdempotency` (with optional `outboxId`) ledgers (`allow delete: if false`).
- `firestore.rules` and ESLint configuration pass `@firebase/eslint-plugin-security-rules`.

---

## 4. Sensitive Data Redaction & Lock-Screen Privacy

When notifications involve financial credits (`CREDIT_*`) or text containing phone numbers, emails, monetary figures (`دج` / `DA` / `DZD`), or CCP/RIB sequences:

- Peer devices without `clients.view_sensitive` **or** with `muteSensitiveOnLockScreen !== false` receive the redacted `safeBody` in both OS Web Push payloads and notification center cards.
- Outbox telemetry (`pushOutbox`) stores operational counts only (`sentCount`, `failedCount`, `skippedCount`) without leaking raw push subscription keys or plaintext employee credentials.

---

## 5. Rate Limiting & Denial-of-Service Guards

- Sliding per-tenant + route rate limiting (`server/staffSession.js`, configured in `server/pushCore.js`):
  - `/api/push/staff-session`: max 20 requests / 60s per tenant+IP
  - `/api/push/dispatch`: max 120 requests / 60s per tenant+IP
  - All other protected routes (`register`, `unregister`, `sync-policies`, `notifications`, `notifications-state`, `devices`, `recover-outbox`, `test`): max 80 requests / 60s per tenant+IP
- Exceeding limits returns `429 Too Many Requests` with a `Retry-After` header.
- JSON body parsers enforce hard byte limits (`256 KB` on `/api/push/*`).
