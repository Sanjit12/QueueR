import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

/**
 * Static & Policy Verification Suite for QueueR Firestore Security Rules.
 * Verifies all Eight Pillars & Dirty Dozen defenses exist in the deployed rules file.
 */
const RULES_PATH = fs.existsSync(path.resolve(process.cwd(), 'firestore.rules'))
  ? path.resolve(process.cwd(), 'firestore.rules')
  : path.resolve(process.cwd(), 'DRAFT_firestore.rules');

const rulesText = fs.readFileSync(RULES_PATH, 'utf8');

test('Dirty Dozen #1 & #12: Default deny safety net and non-listable vaults/joinCodes/users', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match\s+\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
  assert.match(rulesText, /match\s+\/joinCodes\/\{joinCode\}[\s\S]*allow list:\s*if false;/);
  assert.match(rulesText, /match\s+\/access\/\{accessKey\}[\s\S]*allow list:\s*if false;/);
  assert.match(rulesText, /match\s+\/users\/\{userId\}[\s\S]*allow list:\s*if false;/);
});

test('Dirty Dozen #2 & #3: Path variable ID hardening and server request.time enforcement', () => {
  assert.match(rulesText, /function isValidId\(id\)/);
  assert.match(rulesText, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
});

test('Dirty Dozen #4, #5, #6 & #7: Master Gate parent check, terminal ticket lock, and immutable fields', () => {
  assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/stations\/\$\(stationId\)\)/);
  assert.match(rulesText, /existing\(\)\.status in \['waiting', 'serving'\]/);
  assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
});

test('Dirty Dozen #8 & #9: Strict size bounds on notes (<=140) and counters (<=20) and serveSamples (<=30)', () => {
  assert.match(rulesText, /data\.info\.size\(\) <= 140/);
  assert.match(rulesText, /data\.counters\.size\(\) <= 20/);
  assert.match(rulesText, /data\.serveSamples\.size\(\) <= 30/);
});

test('Dirty Dozen #10 & #11: Strict user PII isolation and verified email enforcement for bootstrap admin', () => {
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /request\.auth\.uid == userId/);
  assert.match(rulesText, /function isValidStation\(data\)/);
  assert.match(rulesText, /function isValidTicket\(data\)/);
  assert.match(rulesText, /function isValidTicketNote\(data\)/);
  assert.match(rulesText, /function isValidUserProfile\(data, userId\)/);
});
