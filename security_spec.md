# CABINETORA Firestore Security Specification (Phase 0)

## 1. Data Invariants

1. **Identity & Email Verification Gate**: Every authenticated read/write operation requires `request.auth != null && request.auth.token.email_verified == true`. Unverified emails (including spoofed admin email claims) are always denied.
2. **PII Isolation**: User email, phone, billing details, and company contact details live under `/users/{userId}/private/info`, never in publicly readable collections. Reads and writes are strictly scoped to `isOwner(userId) || isAdmin()`.
3. **Self-Assigned Privilege Escalation Blocked**: On `/users/{userId}` creation, non-admins can only set `role: 'client'` and `status: 'active'`. On updates, non-admins cannot mutate `role`, `status`, `uid`, or `createdAt`.
4. **Master Gate & Atomicity**: Subcollections under `/users/{userId}/...` require the parent `/users/{userId}` document to exist (`exists(...)` or `existsAfter(...)` inside atomic registration batches). Messages under `/supportTickets/{ticketId}/messages/{messageId}` require parent ticket ownership (`get(.../supportTickets/$(ticketId)).data.ownerId == request.auth.uid`) or `isAdmin()`.
5. **Terminal State Locking**: Revoked devices (`status == 'revoked'`) and closed support tickets (`status == 'closed'`) cannot be reopened or modified by non-admins.
6. **Temporal Integrity & Path Hardening**: Every `createdAt` and `updatedAt` must match `request.time`. All document IDs must pass `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, `1..128` chars).

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Expected Result |
| :--- | :--- | :--- | :--- |
| 1 | `/users/{uid}` | Create profile with `role: "admin"` as standard client | `PERMISSION_DENIED` |
| 2 | `/users/{uid}` | Shadow Update adding `"isAdmin": true` ghost field | `PERMISSION_DENIED` |
| 3 | `/users/{otherUid}/private/info` | Read PII (`email`, `phone`) of another user | `PERMISSION_DENIED` |
| 4 | `/users/{uid}/private/info` | Escalate `subscriptionPlan: "annual"` without admin role | `PERMISSION_DENIED` |
| 5 | `/users/{uid}/projects/{badId}` | Path ID poisoning (`badId` > 128 chars or containing `$`) | `PERMISSION_DENIED` |
| 6 | `/users/{uid}/projects/{id}` | Identity spoofing (`ownerId: "victim_uid"`) | `PERMISSION_DENIED` |
| 7 | `/users/{uid}/projects/{id}` | Unbounded array DoW (`runs` containing > 50 elements or non-map element `[0] = "evil"`) | `PERMISSION_DENIED` |
| 8 | `/users/{uid}/projects/{id}` | Forged timestamp (`createdAt` / `updatedAt` != `request.time`) | `PERMISSION_DENIED` |
| 9 | `/admins/{uid}` | Unverified email claiming bootstrapped admin email | `PERMISSION_DENIED` |
| 10 | `/supportTickets` | Unscoped `list` query attempting to dump all customer tickets | `PERMISSION_DENIED` |
| 11 | `/supportTickets/{id}` | Non-admin modifying a ticket after terminal `status == "closed"` | `PERMISSION_DENIED` |
| 12 | `/users/{uid}/devices/{id}` | Client attempting to reactivate a `revoked` device | `PERMISSION_DENIED` |
