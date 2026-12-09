# PROGILIC CRM v3 — Notification Architecture

This document describes the production architecture of the permission-synchronized Web Push, real-time notification center, and PWA delivery pipeline in PROGILIC CRM v3.

---

## 1. End-to-End Delivery Lifecycle

```text
CRM Action (logActivity in src/business/timelineService.js)
   │
   ▼
Client Dispatcher (src/business/notificationService.js)
   ├─ Skips bulk imports / migrations (source: crm-sync, migration) and offline un-synced queues
   ├─ Builds canonical notification metadata linked to immutable `activityId`
   ├─ Persists in-app notification document in Firestore: users/{uid}/notifications/{notifId} (verified against activities/{activityId})
   └─ POST /api/push/dispatch (Authorization: Bearer <Firebase ID Token>, X-Staff-Session: <HMAC Token>)
          │
          ▼
Shared Zero-Trust Core (server/pushCore.js)
   ├── Executed identically by:
   │      • Node Express/Connect: server/pushEngine.js (dev/local preview)
   │      • Cloudflare Pages Functions: functions/api/push/[route].js (edge production)
   ├─ 1. Verifies Firebase ID Token (RS256) & extracts tenant `uid`
   ├─ 2. Verifies HMAC-SHA256 `X-Staff-Session` token bound to `uid`
   ├─ 3. Verifies concrete mutation/execute emit permission via `canStaffEmitActivityType` (never `.view` only)
   ├─ 4. Verifies referenced `users/{uid}/activities/{activityId}` exists with matching `type` and `userId === callerStaff.id`
   ├─ 5. Loads authoritative `employees` & `pushDevices` from Cloud Firestore REST API
   ├─ 6. Acquires atomic durable idempotency lock (`pushIdempotency`) and linked resumable outbox (`pushOutbox`)
   ├─ 7. Verifies HMAC `deviceAttestation` on every device and evaluates recipient RBAC via `evaluateStaffNotificationEligibility`
   ├─ 8. Redacts phones, amounts, emails, and CCP/RIB strings unless recipient holds `clients.view_sensitive`
   ├─ 9. Sends encrypted Web Push payload (RFC 8291 aes128gcm + RFC 8292 ES256 VAPID) with bounded retry & `deliveredDeviceIds` tracking
   ├─ 10. Tombstones stale `404` / `410` subscriptions (`removed: true`, `active: false`, HMAC-attested) without hard SDK deletes
   └─ 11. Incomplete (`partial` / `failed` / stale `processing`) outbox entries resume cleanly via `POST /api/push/recover-outbox` or dispatch retry without duplicate delivery to already-succeeded devices
          │
          ▼
Browser / OS Service Worker (public/sw.js)
   ├─ `push` event: calls `registration.showNotification(...)` even when CRM tabs are closed
   ├─ Posts `PROGILIC_PUSH_RECEIVED` to open tabs for immediate state sync
   └─ `notificationclick` event: focuses window or opens `/?notifView=...&notifClientId=...&notifTab=...&notifId=...`
```

---

## 2. Core Components

| Layer | File(s) | Responsibility |
| --- | --- | --- |
| **Shared RBAC & Redaction Policy** | `src/business/notificationPolicy.js` | Single source of truth for all 35 `ActivityType`s (`ACTIVITY_RULE_MAP`), `isKnownActivityType` fail-closed guard, `evaluateStaffNotificationEligibility`, `redactSensitiveNotificationText`, and Firestore schema sanitization. |
| **Client Runtime** | `src/business/notificationService.js`, `src/business/timelineService.js`, `src/business/actions/staffActions.js` | Memory-only `X-Staff-Session` lifecycle (`SESSION_REVOKED` auto-logout handling), device registration & cross-device pref sync (`syncAllStaffDevices: true`), offline-to-online activity queue flushing (`flushSyncQueue` -> `syncPendingActivities`), real-time notification listener, `recoverPendingPushOutbox`, and permission-checked deep linking. |
| **Isomorphic Firestore REST Client** | `server/firestoreRest.js` | Reads/writes Firestore documents (`employees`, `activities`, `pushDevices`, `pushIdempotency`, `pushOutbox`) over HTTPS using the caller's Firebase ID token against `ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7`, including `getDocumentWithMeta` and `currentDocument.updateTime` CAS preconditions. |
| **Authoritative Session, Attestation & Rate Limiter** | `server/staffSession.js` | Web Crypto HMAC-SHA256 `X-Staff-Session` signing/verification with monotonic `sv` (`sessionVersion`), HMAC `deviceAttestation` signing/verification, constant-time salted password verification, and sliding-window rate limits. |
| **Zero-Trust Push Engine** | `server/pushCore.js` | Route handler for `vapid-public-key`, `staff-session` (`login`/`switch`/`revoke`), `sync-policies`, `notifications`, `notifications-state`, `devices`, `register`, `unregister`, `dispatch`, `recover-outbox`, and `test`, plus 35-event `ACTOR_EMIT_PERMS_BY_EVENT` enforcement. |
| **Node Adapter** | `server/pushEngine.js`, `server.ts` | Verifies Firebase X.509 certificates, loads environment/VAPID config (fail closed `503` in `NODE_ENV=production`), and adapts `handlePushApiRequest` to Express/Connect. |
| **Cloudflare Edge Adapter** | `functions/api/push/[route].js`, `server/webpushEdge.js` | Verifies Firebase Google JWKs and executes RFC 8291 (`aes128gcm`) + RFC 8292 (`ES256` VAPID) push delivery purely on Web Crypto without Node dependencies. |
| **PWA & Background Worker** | `public/manifest.webmanifest`, `public/sw.js` | Installable RTL Arabic PWA manifest (`id: "/"`) and Service Worker handling offline static shell caching, background `push`, `notificationclick` deep linking, and `pushsubscriptionchange` re-registration. |

---

## 3. Recipient Selection, Actor Exclusion & Multi-Device Prefs Sync

When an employee triggers an action inside the CRM:

1. **Actor Exclusion Across All Devices**:
   Every device registered in `users/{uid}/pushDevices` whose `staffId` matches `callerStaff.id` (`actorStaffId`) receives evaluation reason `actor_excluded` and is never sent an OS push or in-app alert for that action—covering desktop, laptop, tablet, and mobile sessions of the same employee simultaneously.
2. **Permission-First Colleague Filtering (35-Event Parity)**:
   Every one of the 35 `ActivityType` constants maps 1:1 across `ACTIVITY_RULE_MAP` (`src/business/notificationPolicy.js`) and `ACTOR_EMIT_PERMS_BY_EVENT` (`server/pushCore.js`), referencing only canonical keys in `ALL_PERMISSIONS` (`src/constants/index.js`). Unknown event types fail closed.
   Every registered peer device must pass HMAC `deviceAttestation` verification and link via `staffId` to its authoritative employee record in `users/{uid}/employees`:
   - Deleted/unknown `staffId` (`missing_staff_policy`) -> blocked.
   - Disabled account (`status === 'معطل'` or `'inactive'`) -> blocked.
   - Missing section permission (`requiredPerm` / `secondaryPerm`) -> blocked.
   - Targeted tasks (`TASK_*` with `targetStaffIds`) -> restricted to assigned employees, supervisors (`tasks.assign`), or `GERANT`.
   - Personal opt-out in `device.prefs` (`[category]: false`) -> muted for that device.
3. **Cross-Device Preference Synchronization & Concurrency Guard**:
   Saving preferences via `saveNotificationPreferencesForDevice` attaches a strictly monotonic `prefsUpdatedAt` timestamp and calls `POST /api/push/register` with `syncAllStaffDevices: true`. The backend rejects stale overwrites (`409 STALE_PREFERENCES`), synchronizes category toggles and `muteSensitiveOnLockScreen` across peer devices belonging to the same `staffId` (skipping peers with a newer `prefsUpdatedAt`), preserves `soundEnabled` locally per device, and reports any partial peer write failures (`partialPeerSync: true` + `failedPeerDeviceIds`).

---

## 4. Offline-to-Online Recovery, Checkpointing & Outbox Lifecycle

- **Deterministic Reconnect Ordering**: On reconnect (`online` event in `src/main.js`), boot (`loadDataFromFirestore` in `src/business/storage.js`), and staff login (`bindCurrentStaffToDevice`), the client runs `flushSyncQueue(uid)` -> `syncPendingActivities(uid)` -> `syncPendingNotificationIntents(uid)` -> `recoverPendingPushOutbox()` in sequence.
- **Persistent Client Queues (`localStorage`)**: Offline activities (`progilic_pending_activities_v1:{uid}`) and pending dispatch intents (`progilic_pending_push_intents_v1:{uid}`) survive page reloads without mutating Firestore activity schemas. Dispatch intents are removed **only** upon confirmed `/api/push/dispatch` success or permanent `400`/`403`/`404` rejection (never on transient `5xx` or offline errors).
- **Orphan Lock Healing & Fail-Closed Outbox**: `/api/push/dispatch` links each `pushIdempotency` lock deterministically to `out_{sha256}`, failing closed if outbox initialization fails before any Web Push is sent and resuming cleanly if a worker crashes between lock acquisition, notification save, and delivery completion.
- **410/404 Gone Completion Semantics**: Permanently expired (`410`/`404`) endpoints are tombstoned via `tombstonePushDevice` and excluded from retryable `failedDevices`, allowing healthy peer deliveries to mark the outbox `'completed'`.
- **Per-Device Checkpointing, CAS Leasing & Backoff / Exhausted**: Both `/api/push/dispatch` and `runOutboxRecoveryForTenant` invoke `onCheckpoint` after each delivered/410 device to persist `deliveredDeviceIds`/`goneDeviceIds` and renew `leaseUntil` (`now + 60s`). Concurrent workers coordinate via `getDocumentWithMeta` + `setDocument(..., { updateTime })` (`409 PRECONDITION_FAILED`). Failed/partial entries follow progressive backoff (`nextRetryAt`: `15s`, `30s`, `60s`, ...) up to `maxAttempts = 5`, transitioning permanently to `status: 'exhausted'` with `lastError` (and honoring the `24h` age window).

---

## 5. Deep-Link Safety & Error Recovery

Clicking an OS notification or opening a deep link routes through `handleNotificationDeepLink` (`src/business/notificationService.js`):

- Re-checks `isGerant()` / `hasPermission(...)` before opening sensitive views (`credits`, `backup`, `staff`, `reports`, `tasks`, `issues`, `requirements`, `list`, `detail`).
- If permission was revoked after the notification arrived, blocks navigation, displays an Arabic toast explaining the restriction, and falls back safely to `dashboard` (or closes privileged modals).
- If a notification points to a client (`view: 'detail'`) that has since been deleted, displays a clear Arabic warning toast (`العميل المرتبط بهذا الإشعار لم يعد موجوداً أو تم حذفه.`) and safely navigates to `list`.

---

## 6. Firestore Collections Used by Notifications

| Collection Path | Purpose | Security & Lifecycle |
| --- | --- | --- |
| `users/{userId}/pushDevices/{deviceId}` | Registered Web Push subscriptions, platform labels, active/tombstone state, `deviceAttestation`, and `prefs`. | Written/tombstoned strictly via `/api/push/register` and `/api/push/unregister` with HMAC `deviceAttestation`; `allow delete: if false` in `firestore.rules`. |
| `users/{userId}/notifications/{notifId}` | Persistent per-tenant notification center items (`activityId`, `readByStaffIds`, `dismissedByStaffIds`, `category`, `requiredPerm`, `safeBody`). | `create` verifies matching `users/{userId}/activities/{activityId}`; `update` restricts client changes to monotonic read/dismiss arrays; `allow delete: if false`. |
| `users/{userId}/pushIdempotency/{idemId}` | Atomic dedup locks preventing duplicate push blasts across retries/tab races. | Created via `createDocument` (`POST ?documentId=...` returning `409 Already Exists` on conflict); `allow delete: if false`. |
| `users/{userId}/pushOutbox/{outboxId}` | Durable server/edge dispatch ledger (`status`, `deliveredDeviceIds`, `goneDeviceIds`, `leaseOwner`, `leaseUntil`, counts). | Schema-validated in `firestore.rules`; powers `/api/push/recover-outbox` deduplicated CAS retry recovery; `allow delete: if false`. |
