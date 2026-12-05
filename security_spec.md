# Security Specification: MaruCare (마루케어)

## 1. Data Invariants

1. **Admin Authority Invariant**: Only authorized administrators — either a verified Google account (`email_verified == true` matching bootstrapped admin `wlsgus93@gmail.com` or existing `/admins/{uid}`) or a Firebase Auth password account whose UID is explicitly registered in `/admins/{uid}` by an existing admin — may create, update, or delete `/teams/{teamId}`, `/sites/{siteId}`, and `/notices/{noticeId}`, list `/workers` or `/attendance`, or manage `/admins/{uid}`.
2. **Referential Integrity Invariant**: A `/workers/{workerId}` document cannot be created unless its `teamId` references an existing, active `/teams/{teamId}` document (`get(/databases/$(database)/documents/teams/$(incoming().teamId)).data.isActive == true`).
3. **Worker PII Isolation Invariant**: `/workers` collection listing is strictly forbidden for non-admins. Single-document `get` requires knowing the exact 64-character SHA-256 credential hash (`workerId`) derived from both the worker's exact name and phone digits.
4. **Immutable Audit & Temporal Invariant**: `createdAt` and `createdBy` fields are immutable after creation; `createdAt` on create and `updatedAt` on create/update must strictly equal `request.time`.
5. **Terminal State Locking Invariant**: Once a `/sites/{siteId}` reaches terminal status `completed`, non-admin writes are completely blocked (and all site writes require `isAdmin()`). Once an `/attendance/{recordId}` reaches `checked_out`, workers cannot modify it again.
6. **Zero Shadow-Field & Size-Bounded Invariant**: Every document create strictly enforces `keys().hasAll(...) && keys().hasOnly(...)`, every update enforces `affectedKeys().hasOnly(...)`, and every string enforces explicit `.size()` bounds matching `firebase-blueprint.json`.
7. **GPS Geofence & Attendance Integrity Invariant**: A `/attendance/{recordId}` check-in or check-out requires an active worker, an existing site with valid `(latitude, longitude)`, distance <= site's `allowedRadiusMeters` (default 300m), coordinate bounding-box verification against site coordinates, and server timestamps. Listing `/attendance` is strictly Admin-only.
8. **Daily Roster Atomicity Invariant**: A `/siteDailyRosters/{rosterId}` entry (non-PII worker name roster for auto-filling completion reports) may only be created atomically alongside a verified `/attendance/{rosterId}` check-in via `existsAfter(...)`.
9. **Work Report & Dropdown Integrity Invariant**: `/settings/workDropdowns` is writable only by verified admins. `/workReports/{reportId}` requires an active worker and existing site on create, bounds items (1..20), resident/manager names (<= 40 chars), and signature payloads (<= 200KB), and locks reports once `status == 'manager_signed'` for non-admins.
10. **Work Order & Bounded Photo Subcollection Invariant**: `/workOrders/{orderId}` requires an active worker and existing site on create, bounds items (0..20), remarks (<= 600 chars), photoCount (0..6), and per-order site manager signature fields (`managerName` <= 40 chars, `managerSignature` <= 200KB PNG data URL, `status` in `['pending_manager', 'manager_signed']`). Child `/workOrders/{orderId}/photos/{photoId}` documents enforce Master Gate parent existence (`exists` or `existsAfter`), sequence 1..6, and compressed image payload <= 300KB.
11. **Notice Management & Visibility Invariant**: Only verified administrators may create, update, or delete `/notices/{noticeId}` documents, enforcing strict string bounds (`title` 1..100, `content` 1..2000), boolean flags (`isActive`, `showPopup`, `isPinned`), and immutable `createdBy`/`createdAt`. Workers may only read/list notices where `isActive == true`.

## 2. The "Dirty Dozen" Attack Payloads

1. **Ghost Field Injection on Team Create**: Admin creates `/teams/team_1` with an extra shadow key `isSuperTeam: true`. Expected: `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: Caller claims `email: 'wlsgus93@gmail.com'` with `email_verified: false` and tries to create `/sites/site_1`. Expected: `PERMISSION_DENIED`.
3. **Orphaned Worker Registration**: Worker attempts to sign up with a non-existent `teamId: 'non_existent_team'`. Expected: `PERMISSION_DENIED`.
4. **Inactive Team Registration**: Worker attempts to sign up under a deactivated team where `isActive == false`. Expected: `PERMISSION_DENIED`.
5. **PII Scraping via Worker List**: Non-admin executes `list` query on `/workers` to harvest phone numbers. Expected: `PERMISSION_DENIED`.
6. **Oversized Document ID Poisoning**: Caller attempts to create `/sites/<200-char-id>` or invalid characters `site$bad!`. Expected: `PERMISSION_DENIED`.
7. **Timestamp Forgery on Create**: Caller passes a backdated client timestamp for `createdAt` instead of `request.time`. Expected: `PERMISSION_DENIED`.
8. **Immutable Field Tampering**: Admin attempts to modify `createdAt` or `createdBy` during a `/sites/{siteId}` update. Expected: `PERMISSION_DENIED`.
9. **Value Poisoning on Site Status**: Admin attempts to update `/sites/{siteId}` with invalid `status: 'hacked'` or boolean `status: true`. Expected: `PERMISSION_DENIED`.
10. **Role Self-Escalation**: Non-admin attempts to create `/admins/{theirUid}` to grant themselves admin privileges. Expected: `PERMISSION_DENIED`.
11. **Worker Account Hijack / Overwrite**: Non-admin attempts to `update` or `delete` an existing `/workers/{workerId}` document. Expected: `PERMISSION_DENIED`.
12. **Inactive Team / Completed Site Scraping**: Non-admin attempts to `list` `/teams` without filtering `isActive == true`, or `list` `/sites` including `completed` sites. Expected: `PERMISSION_DENIED`.
