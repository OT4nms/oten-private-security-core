# OTen Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every path not explicitly matched is denied for both reads and writes.
2. **Owner-Only PII Isolation**: `/users/{userId}/private/profile` contains `email` and `username`; only the authenticated owner (`request.auth.uid == userId`) can read or write it.
3. **Verified Email Writes**: Standard write operations require `request.auth.token.email_verified == true`.
4. **Identity Binding**: `uid` (on profile) and `ownerId` (on projects) must strictly equal `request.auth.uid` on create and remain immutable on update.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on create and update.
6. **Strict Keys & Bounds**: Every string enforces `.size()` limits, every ID matches `^[a-zA-Z0-9_\-]+$`, numeric counts must be non-negative bounded integers/numbers, and no shadow fields are allowed.
7. **Scoped Queries**: `allow list` on `/users/{userId}/projects` explicitly checks `resource.data.ownerId == request.auth.uid && request.auth.uid == userId`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated profile read**: GET `/users/alice/private/profile` with `auth: null`.
2. **Cross-user PII read**: GET `/users/alice/private/profile` as `bob` (`email_verified: true`).
3. **Unverified email write**: CREATE `/users/alice/private/profile` with `email_verified: false`.
4. **UID spoofing on profile create**: CREATE `/users/alice/private/profile` with `uid: "bob"`.
5. **Shadow field injection on profile create**: CREATE `/users/alice/private/profile` with extra field `role: "admin"`.
6. **Client timestamp forgery**: CREATE `/users/alice/projects/proj1` with `createdAt: "2020-01-01T00:00:00Z"`.
7. **Cross-user project create**: CREATE `/users/alice/projects/proj1` as `bob`.
8. **Project ID poisoning**: CREATE `/users/alice/projects/invalid$id/../hack` (fails `isValidId`).
9. **Owner reassignment on update**: UPDATE `/users/alice/projects/proj1` changing `ownerId` to `"bob"`.
10. **Immutable createdAt mutation**: UPDATE `/users/alice/projects/proj1` changing `createdAt`.
11. **Value poisoning (negative/huge fileCount or oversized name)**: UPDATE `/users/alice/projects/proj1` with `fileCount: -5` or 500-char `name`.
12. **Cross-user project list query**: LIST `/users/alice/projects` as `bob`.
