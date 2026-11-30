# QueueR Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any path not explicitly matched is denied (`allow read, write: if false`).
2. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates document IDs via `isValidId()` (`<= 128` chars, `^[a-zA-Z0-9_\-]+$`) or `isValidJoinCode()` (`^[0-9]{4}$`).
3. **No Station/Secret Enumeration**: `/joinCodes`, `/stations/{stationId}/access`, and `/users` strictly forbid `list` queries (`allow list: if false`). `/stations` only permits `list` when signed in and querying one's own `ownerUid == request.auth.uid` (or verified bootstrap admin).
4. **Master Gate Parent Integrity**: Creating a ticket (`/stations/{stationId}/tickets/{ticketId}`), verification note (`/stations/{stationId}/ticketNotes/{ticketId}`), or access capability (`/stations/{stationId}/access/{accessKey}`) requires `exists(/databases/$(database)/documents/stations/$(stationId))`.
5. **PII Split Collection Isolation**:
   - Waiting Room TV Displays only read `/stations/{stationId}` and `/stations/{stationId}/tickets` — neither contains customer verification notes (`info`), emails, or raw secrets.
   - Customer verification details live exclusively in `/stations/{stationId}/ticketNotes/{ticketId}` (<= 140 chars) and are permanently deleted on End Session.
   - Host profiles (`/users/{userId}`) with Google email are strictly readable/writable only by `request.auth.uid == userId` (verified email) or bootstrap admin.
6. **Validation Blueprints & Temporal Integrity**:
   - Every `create` enforces `hasAll` + `hasOnly` (blocking shadow/ghost fields), strict type + `.size()` limits on every string and array, bounded `counters` (<= 20) and `serveSamples` (<= 30), and `createdAt == request.time && updatedAt == request.time`.
   - Every `update` starts with `isValid[Entity](incoming())`, verifies immutable fields (`id`, `stationId`, `createdAt`, `ownerUid`), requires `updatedAt == request.time`, and restricts mutations via action-based `affectedKeys().hasOnly(...)`.
7. **Terminal State Locking**: Once a ticket reaches a terminal status (`completed`, `skipped`, `left`), subsequent updates are blocked (only deletion during session wipe is permitted).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow/Ghost Field Injection on Station Create**: Adding `isVerified: true` or `role: "superadmin"` to `/stations/st-1`. -> **DENIED** by `hasOnly(...)`.
2. **Oversized ID Poisoning**: Creating `/stations/<200-char-junk-id>` or special chars `../admin`. -> **DENIED** by `isValidId(stationId)`.
3. **Client Timestamp Forgery**: Setting `createdAt` to a backdated timestamp instead of `request.time`. -> **DENIED** by `incoming().createdAt == request.time`.
4. **Orphaned Ticket Creation**: Creating `/stations/nonexistent/tickets/tk_1` when parent station does not exist. -> **DENIED** by Master Gate `exists(...)`.
5. **Closed Station Ticket Injection**: Creating a ticket while parent station `status == 'closed'`. -> **DENIED** by parent status check (`status == 'active'`).
6. **Terminal Ticket Mutation**: Updating a `completed` ticket back to `waiting`. -> **DENIED** by terminal state lock (`existing().status in ['waiting', 'serving']`).
7. **Ticket Number / Immutable Field Tampering**: Updating a ticket's `number` or `stationId` or `createdAt`. -> **DENIED** by `affectedKeys().hasOnly(...)` + immutability checks.
8. **Oversized Verification Note (DoW Attack)**: Writing a 5,000-character string to `/stations/city-care/ticketNotes/tk_1`. -> **DENIED** by `data.info.size() <= 140`.
9. **Unbounded Counters Array (DoW Attack)**: Setting `counters` to 50 elements on `/stations/city-care`. -> **DENIED** by `data.counters.size() <= 20`.
10. **PII Cross-User Read on `/users/{otherUid}`**: Authenticated User A trying to `get` `/users/userB`. -> **DENIED** by `request.auth.uid == userId`.
11. **Admin Email Spoofing (`email_verified: false`)**: Forged token with admin email but `email_verified == false`. -> **DENIED** by `request.auth.token.email_verified == true`.
12. **Secret Capability Enumeration (`list` on `/access` or `/joinCodes`)**: Attempting to `list` `/stations/city-care/access` or `/joinCodes`. -> **DENIED** by `allow list: if false`.
