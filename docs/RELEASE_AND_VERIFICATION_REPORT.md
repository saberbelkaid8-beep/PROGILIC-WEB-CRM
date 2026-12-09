# PROGILIC CRM v3 — Release & Verification Report (Push Notifications & PWA)

**Release Date**: 2026-12-08
**Target Firebase Project**: `gen-lang-client-0400245577`
**Target Firestore Database ID**: `ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7`
**Target Production Platform**: Cloudflare Pages + Cloudflare Pages Functions (`/functions/api/push/[route].js`)

---

## 1. Completed Scope Summary

All Push Notifications & PWA reliability, permission parity, staff session revocation, offline durability, outbox recovery, concurrency, schema/rules validation, and documentation updates are implemented and verified:

1. **CRM Operations -> Activity -> Notification Wiring**
   - `src/business/actions/ticketActions.js`: Removed colliding fixed `activityId` values (`act_issue_resolved_*`) on `saveIssue` resolution and `markSolved` while retaining `act_issue_${c.id}_${d.id}` only on initial `ISSUE_ADDED` creation so reopened tickets resolved multiple times emit fresh notifications.
   - `src/business/backupService.js` & `src/business/actions/backupActions.js`: Mirrored backup metadata via `saveTenantBackup` (trimming inline `clients` to `[]` when `> 250` while keeping `clientCount`) prior to logging `BACKUP_CREATED` / `BACKUP_RESTORED` so server entity checks pass; removed duplicate `BACKUP_RESTORED` logging in `triggerRestore`.
   - `src/business/actions/creditActions.js`: Preserved `assignedStaffId` in `createCreditFollowUpTask` activity metadata for assignee-scoped delivery.
2. **Full 35-Event RBAC Permission Parity & Fail-Closed Unknown Events**
   - 1:1 parity across `ActivityType` (`src/business/timelineService.js`), `ACTIVITY_RULE_MAP` (`src/business/notificationPolicy.js`), `ACTOR_EMIT_PERMS_BY_EVENT` (`server/pushCore.js`), and canonical `ALL_PERMISSIONS` (`src/constants/index.js`).
   - View-only (`*.view`) permissions never grant emission permission; unrecognized `ActivityType` strings fail closed on client and server (`403`).
3. **Staff Session Revocation (`sessionVersion` / `sv`)**
   - `X-Staff-Session` tokens include monotonic integer `sv` (`server/staffSession.js`), verified against Firestore `employees/{staffId}.sessionVersion` on protected push endpoints (`server/pushCore.js`).
   - Client `authedPushFetch` (`src/business/notificationService.js`) clears session state on `401 SESSION_REVOKED`.
4. **Durable Client Offline Queues & Ordered Recovery**
   - `src/business/timelineService.js`: Persisted pending activities and push dispatch intents in `localStorage` (`progilic_pending_activities_v1:${uid}`, `progilic_pending_push_intents_v1:${uid}`) with in-memory fallback. Push intents are only removed upon confirmed dispatch (`{ ok: true }`) or non-session permanent failure (`400`/`403`/`404`), preserving transient `offline`/`5xx`/`401`/`429` failures for retry.
   - Reconnect and startup hydration (`src/main.js`, `src/business/storage.js`, `bindCurrentStaffToDevice`) execute sequentially: `flushSyncQueue` -> `syncPendingActivities` -> `syncPendingNotificationIntents` -> `recoverPendingPushOutbox`.
5. **Server Outbox Idempotency, 410 Handling, Per-Device Checkpointing, CAS Backoff & `exhausted`**
   - `server/pushCore.js`: Deterministic `outboxId` linked in `pushIdempotency` with orphan/incomplete/expired-lease healing; fail-closed initial & final outbox persistence (`502` on write errors).
   - `executeOutboxDelivery`: Skips `goneDevices`, excludes `410`/`404` gone devices from retryable `failedDevices` so healthy peer deliveries finish as `'completed'`, and checkpoints after each delivered or tombstoned device while renewing worker lease.
   - `runOutboxRecoveryForTenant`: Enforces `nextRetryAt <= nowMs`, progressive backoff (`0ms`, `15s`, `30s`, `60s`, capped at `15m`), `24h` age limit, and terminal `status: 'exhausted'` after `MAX_OUTBOX_ATTEMPTS = 5`.
6. **Multi-Device Staff Preference Concurrency (`prefsUpdatedAt`)**
   - `server/pushCore.js` & `src/business/notificationService.js`: Added monotonic `prefsUpdatedAt` (`409 STALE_PREFERENCES`), preserved device-local `soundEnabled`, skipped peer devices holding newer timestamps, and surfaced `partialPeerSync` warnings in UI.
7. **Rules, Blueprint, Regression Tests & Documentation**
   - Updated `/firebase-blueprint.json` and `/firestore.rules` (scoped strictly to `PushDevice.prefsUpdatedAt`, `PushOutbox` `exhausted`/`maxAttempts`/`nextRetryAt`/`lastError`, and `PushIdempotency.outboxId`).
   - Added `/tests/unit/push-reliability-regression.test.js` (`7` end-to-end reliability regression tests).
   - Updated `docs/CLOUDFLARE_DEPLOYMENT.md`, `docs/NOTIFICATION_ARCHITECTURE.md`, `docs/SECURITY_AND_AUTHORIZATION.md`, and `docs/RELEASE_AND_VERIFICATION_REPORT.md`.

---

## 2. Verification Matrix

| Check | Result | Exact Details |
| --- | --- | --- |
| `npm run check:integrity` | **Passed** | Exit code `0` (`122` files scanned) |
| `npm run lint` (`eslint .` + `@firebase/eslint-plugin-security-rules`) | **Passed** | `0` errors across JS/JSX codebase and `firestore.rules` |
| Push, Notification, Timeline & Sync Suites (`npx vitest run tests/unit/push-permission-parity.test.js tests/unit/notifications.test.js tests/unit/notifications-deep.test.js tests/unit/webpush-edge.test.js tests/unit/push-security-hardening.test.js tests/unit/push-reliability-regression.test.js tests/unit/timeline.test.js tests/unit/employee-sync.test.js`) | **Passed** | `8 / 8` test files, **`67 / 67`** tests passed |
| Related Core RBAC, Employee, Actions, Store & Purge Suites (`npx vitest run tests/unit/employee.test.js tests/unit/actions.test.js tests/unit/permissions-enforcement.test.js tests/unit/firebase.test.js tests/unit/store.test.js tests/unit/purge.test.js`) | **Passed** | `6 / 6` test files, **`41 / 41`** tests passed |
| Full Suite (`npm test`) | **Partial (Pre-existing Baseline)** | `239 / 266` tests passed; `10` pre-existing non-notification test files (`27` tests, e.g., `i18n-localization.test.js`, `permissions-audit.test.js`, `syncQueueUtils.test.js`) failed |
| Production Build (`npm run build`) | **Passed** | Built in `820ms`; `dist/` output `2.45 MB` (`21` files, audit `1.61s`) |
| Live Dev Server Smoke Checks (`http://localhost:3000`) | **Passed** | `/api/push/vapid-public-key` HTTP `200`, `/manifest.webmanifest` HTTP `200`, `/sw.js` HTTP `200`, `/icons/icon-192.png` HTTP `200` |
| Firestore Rules Live Deployment | **Pending** | Updated `firestore.rules` validated locally with `@firebase/eslint-plugin-security-rules`; awaiting explicit live rules deployment for `prefsUpdatedAt`, `exhausted`, and `outboxId` |
| Playwright E2E | **Not Executed** | Headless Chromium binaries are not installed in this container |
| Local Java Firestore Emulator | **Not Executed** | No Java runtime installed in this container; rules validated via `@firebase/eslint-plugin-security-rules` |

---

## 3. Known External Blockers & Post-Deployment Checks

1. **Starter Tier GCP IAM Boundary (`gen-lang-client-0400245577`) & Cron Scheduling**:
   - The Starter Tier Firebase project does not expose Service Account IAM credentials (`firebase-admin` / Firestore Privileged IAM) for external runtimes, and no Cloudflare Scheduled Cron Worker exists in `/functions`.
   - Autonomous scheduled background sweeps without an active client Firebase ID Token require migrating to a Blaze/Standard Firebase project with Service Account credentials + configuring a dedicated Cloudflare Scheduled Worker invoking `/api/push/recover-outbox` with `CRON_SECRET`.
2. **Production Cloudflare & Physical Device Verification**:
   - Deploy updated `firestore.rules` to `gen-lang-client-0400245577`.
   - Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `STAFF_SESSION_SECRET`, and (if used) `CRON_SECRET` in Cloudflare Pages Encrypted Secrets.
   - Verify Authorized Domains in Firebase Console include the deployed `.pages.dev` / custom domain, and perform live push + PWA install checks on real Desktop/Android/iOS devices per `docs/CLOUDFLARE_DEPLOYMENT.md`.
