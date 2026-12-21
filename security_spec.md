# Meowscles Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: A user's profile (`/users/{userId}`), including email and display name, is readable and writable **only** by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **Master Gate**: Every document in `/users/{userId}/workouts/{dateISO}` and `/users/{userId}/dayFlags/{dateISO}` can only be created or updated if the parent `/users/{userId}` profile document exists and belongs to `request.auth.uid`.
3. **Path & Field Integrity**: Document IDs for `workouts` and `dayFlags` must be valid `YYYY-MM-DD` date strings and must match the document's `date` field. `ownerId` must match `request.auth.uid` and `userId`, and is immutable after creation.
4. **Strict Schema & Bounds**: No shadow fields are allowed on `create` or `update`. All strings have `.size()` bounds, enums are restricted to allowed values, numeric values are bounded (`weeklyGoal` 2–7, `duration` 5–300, `mood` 1–5, `loggedHour` 0–23), and `createdAt`/`updatedAt` must equal `request.time`.
5. **Query Security**: `allow list` on subcollections explicitly checks `isOwner(userId) && resource.data.ownerId == request.auth.uid`. No listing of `/users` is permitted.
6. **Default Deny**: Any unmatched path (including `/test/connection` and legacy paths) is denied read and write access.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with `PERMISSION_DENIED`)
1. **Cross-User Profile Read**: User B attempts `get(/users/{userA})`.
2. **User Enumeration**: Any user attempts `list(/users)`.
3. **Unverified Email Write**: User A with `email_verified: false` attempts `create(/users/{userA})`.
4. **Owner Spoofing**: User A attempts `create(/users/{userA}/workouts/2026-12-21)` with `ownerId: "userB"`.
5. **Shadow Field Injection (Create)**: User A creates a profile with an extra field `{ isAdmin: true }`.
6. **Shadow Field Injection (Update)**: User A updates a workout adding `{ verified: true }`.
7. **Orphaned Subcollection Write**: User A creates `/users/{userA}/workouts/2026-12-21` before `/users/{userA}` exists.
8. **ID Poisoning**: User A attempts `create(/users/{userA}/workouts/invalid-id-with-1000-chars)`.
9. **Date Mismatch**: User A creates `/users/{userA}/workouts/2026-12-21` with `date: "2026-12-20"`.
10. **Value Poisoning**: User A updates a workout with `duration: 99999` or `note: "<600 char string>"`.
11. **Client Timestamp Forgery**: User A creates a workout with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
12. **Immutable Field Tampering**: User A updates a workout modifying `createdAt` or `ownerId`.
