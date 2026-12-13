# Security Specification — Pharmacology Cloud Sync

## 1. Data Invariants
1. **Strict Single-Owner Workspace Isolation**: Every document across `/users/{userId}` and all 22 subcollections (including `drugs`, `drugBarcodes`, `emergencySales`, `emergencySaleItems`, `emergencySaleAudits`, and `emergencyCatalogItems`) belongs exclusively to `userId`. Only an authenticated user with `request.auth.uid == userId` and `request.auth.token.email_verified == true` may read, list, create, update, or delete records inside their workspace.
2. **Master Gate Relational Anchor**: Every subcollection write/get verifies via `get()` that `/users/{userId}` exists and `data.ownerId == request.auth.uid`.
3. **Immutable Ownership & Creation Time**: `ownerId` and `serverCreatedAt` can never change after creation; `serverCreatedAt == request.time` on create and `serverUpdatedAt == request.time` on every create/update. Device-local timestamps (`saleDateLocal`, `saleTimeLocal`, `saleTimestampLocal` on sales/items and `addedDateLocal`, `addedTimeLocal`, `addedTimestampLocal` + `barcode` on `emergencyCatalogItems`) are also immutable across updates.
4. **No Cross-Owner Poisoning / Shadow Keys**: Every entity validates exact key allowlists (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update) and enforces `.size()` limits on all strings and lists plus `^[a-zA-Z0-9_\-]+$` regex on all document IDs.
5. **No `get()` Inside `allow list`**: Every `allow list` validates `isVerifiedOwner(userId) && resource.data.ownerId == request.auth.uid` directly without relational `get()` lookups.
6. **App-Owned Change History & Emergency Sale Audits**: `changeHistory` and `emergencySaleAudits` entries are immutable audit logs (`allow update: if false`); once created they cannot be modified or spoofed by another UID.

## 2. "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Creating `/users/u1/drugs/d1` when `request.auth == null` -> `PERMISSION_DENIED`.
2. **Cross-User Read (`get` & `list`)**: User `u2` reading `/users/u1/drugs/d1` or listing `/users/u1/drugs` -> `PERMISSION_DENIED`.
3. **Unverified Email Bypass**: User `u1` with `email_verified: false` creating `/users/u1` or `/users/u1/categories/c1` -> `PERMISSION_DENIED`.
4. **Identity Spoofing on Create**: User `u1` sending `ownerId: "u2"` inside `/users/u1/drugs/d1` -> `PERMISSION_DENIED`.
5. **Owner Hijack on Update**: User `u1` updating `ownerId` from `"u1"` to `"u2"` -> `PERMISSION_DENIED`.
6. **Shadow / Ghost Field Injection**: User `u1` adding unexpected `isAdmin: true` or `shadowRole: "super"` on `create` or `update` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Document ID containing slashes, spaces, or >128 chars (e.g., `"../admin"` or `"a".repeat(200)`) -> `PERMISSION_DENIED`.
8. **Denial of Wallet Payload**: Drug string field exceeding `maxLength` (e.g., `brandName` 5000 chars or `mediaChunks.data` > 650KB) -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Providing a backdated Date object instead of `serverTimestamp()` (`request.time`) for `serverCreatedAt` / `serverUpdatedAt` -> `PERMISSION_DENIED`.
10. **Immutable Creation Time Tampering**: Modifying `serverCreatedAt` during `update` -> `PERMISSION_DENIED`.
11. **List Without Owner Constraint**: Attempting `list` on `/users` root collection -> `PERMISSION_DENIED` (PII isolation).
12. **Terminal Audit Log Mutation**: Attempting to `update` an existing `changeHistory` document -> `PERMISSION_DENIED`.
