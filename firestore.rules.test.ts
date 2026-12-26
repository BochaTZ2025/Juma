import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Static security-invariant verification suite for firestore.rules.
 * Note: Full emulator execution requires a local Java runtime and Firebase
 * Emulator Suite; these tests verify the hardened rule structure alongside
 * ESLint (@firebase/eslint-plugin-security-rules).
 */
describe('firestore.rules security invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  it('uses rules_version = 2 and enforces global default-deny catch-all', () => {
    expect(rules).toMatch(/rules_version\s*=\s*'2'/);
    expect(rules).toMatch(/match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
  });

  it('denies all client writes to server-authoritative financial mirrors and audit logs', () => {
    const walletBlock = rules.slice(rules.indexOf('match /wallet_snapshots/{snapshotId}'));
    expect(walletBlock.slice(0, 320)).toContain('allow write: if false;');

    const receiptsBlock = rules.slice(rules.indexOf('match /cashout_receipts/{receiptId}'));
    expect(receiptsBlock.slice(0, 320)).toContain('allow write: if false;');

    const auditBlock = rules.slice(rules.indexOf('match /audit_logs/{logId}'));
    expect(auditBlock.slice(0, 260)).toContain('allow write: if false;');
    expect(auditBlock.slice(0, 260)).toContain('isAdmin()');
  });

  it('requires email_verified == true for admin email and privileged user mutations', () => {
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toContain("request.auth.token.email == 'sugumkamalia3@gmail.com'");
    expect(rules).toContain('exists(/databases/$(database)/documents/admins/$(request.auth.uid))');
    expect(rules).toContain("data.role == 'admin'");
  });

  it('validates document IDs and blocks unauthorized deletes on profiles, PII, and preferences', () => {
    expect(rules).toMatch(/function isValidId\(id\)[\s\S]*\^\[a-zA-Z0-9_\\\\-\]\+\$/);
    const usersSection = rules.slice(
      rules.indexOf('match /users/{userId}'),
      rules.indexOf('// ---- Staff Roles')
    );
    const deleteRules = usersSection.match(/allow delete:\s*if\s*[^;]+;/g) || [];
    expect(deleteRules.length).toBeGreaterThanOrEqual(3);
    for (const rule of deleteRules) {
      expect(rule).toBe('allow delete: if false;');
    }
  });

  it('splits private PII into a non-listable subcollection with KYC lock', () => {
    const privateIdx = rules.indexOf('match /private/{docId}');
    expect(privateIdx).toBeGreaterThan(-1);
    const privateBlock = rules.slice(privateIdx, rules.indexOf('match /preferences/{docId}'));
    expect(privateBlock).toContain('allow list: if false;');
    expect(privateBlock).toContain("incoming().kycStatus == 'unverified'");
    expect(privateBlock).toContain("existing().kycStatus != 'verified'");
    expect(privateBlock).toContain('incoming().kycStatus == existing().kycStatus');
  });

  it('enforces exact field allowlists, immutable uid/createdAt, and server request.time', () => {
    expect(rules).toContain('incoming().diff(existing()).affectedKeys().hasOnly(');
    expect(rules).toContain('incoming().uid == existing().uid');
    expect(rules).toContain('incoming().createdAt == existing().createdAt');
    expect(rules).toContain('incoming().updatedAt == request.time');
    expect(rules).toContain('incoming().createdAt == request.time');
  });

  it('enforces safe URL schemes and bounded preference arrays', () => {
    expect(rules).toContain('isSafeHttpsOrRelativeUrl(data.imageUrl)');
    expect(rules).toContain("url.matches('^https://.+')");
    expect(rules).toContain('isBoundedStringArray(data.favoriteGameIds, 30)');
    expect(rules).toContain('isBoundedStringArray(data.recentGameIds, 20)');
    expect(rules).toContain('isBoundedStringArray(data.favoriteLeagueIds, 30)');
  });
});
