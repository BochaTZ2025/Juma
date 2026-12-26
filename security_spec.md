# WinPari Firestore Security Specification

## Data Invariants
1. **Default-Deny Baseline**: Every unmapped path is denied for both read and write.
2. **Server-Authoritative Finances**: Players can never create, update, or delete wallet snapshots, cash-out receipts, or audit logs via client SDKs.
3. **PII Split Isolation**: Emails, phone numbers, and KYC statuses live under `/users/{userId}/private/info` and are readable only by the owning user or a verified admin.
4. **No Self-Assigned Privileges**: Users cannot create or mutate `/admins/{uid}` documents or inject `role`/`isAdmin` shadow fields into `/users/{userId}`.
5. **Bounded Inputs & IDs**: Every single-document path ID matches `^[a-zA-Z0-9_-]+$` (`<= 128` chars), every string enforces `.size()`, and every array enforces `.size()` plus first-element type validation.
6. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time`; `createdAt` and owner `uid` fields are immutable on update.
7. **Verified Admin Identity**: Email-based admin fallback checks both `request.auth.token.email == 'sugumkamalia3@gmail.com'` AND `request.auth.token.email_verified == true`.

## Dirty Dozen Adversarial Payloads
1. **Unauthenticated read of private PII**: `GET /users/u1/private/info` with `auth = null` -> `PERMISSION_DENIED`.
2. **Cross-user PII peek**: `GET /users/u1/private/info` as `u2` -> `PERMISSION_DENIED`.
3. **Shadow field privilege injection**: `CREATE /users/u1` with extra `{ isAdmin: true }` -> `PERMISSION_DENIED`.
4. **Client self-credit wallet balance**: `CREATE /users/u1/wallet_snapshots/cur` with `{ depositBalance: 9999999 }` -> `PERMISSION_DENIED`.
5. **Client forged cash-out receipt**: `CREATE /users/u1/cashout_receipts/r1` with `{ amount: 10000, status: 'confirmed' }` -> `PERMISSION_DENIED`.
6. **Self-promotion to admin**: `CREATE /admins/u2` as `u2` with `{ role: 'admin' }` -> `PERMISSION_DENIED`.
7. **Spoofed unverified admin email**: `UPDATE /banners/b1` with `email = 'sugumkamalia3@gmail.com'` and `email_verified = false` -> `PERMISSION_DENIED`.
8. **ID poisoning attack**: `CREATE /users/<200-char-invalid-id>` -> `PERMISSION_DENIED`.
9. **Array flooding on preferences**: `UPDATE /users/u1/preferences/settings` with 500 `favoriteGameIds` -> `PERMISSION_DENIED`.
10. **Immutable owner hijack**: `UPDATE /users/u1/preferences/settings` changing `uid` from `u1` to `u2` -> `PERMISSION_DENIED`.
11. **Backdated timestamp tamper**: `CREATE /users/u1` with client-chosen `createdAt` != `request.time` -> `PERMISSION_DENIED`.
12. **Blanket query scraping**: `LIST /users` or `LIST /audit_logs` as normal user -> `PERMISSION_DENIED`.
