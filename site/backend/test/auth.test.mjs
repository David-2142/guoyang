// School-email login helpers. specs/004-qna-community (SC-005, FR-001–FR-004)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCode, clearCookie, emailHash, hashCode, newCode, newSessionToken, normalizeSchoolEmail,
  parseCookies, sessionCookie, tokenHash, validSecret,
} from '../lib/auth.js';

const SECRET = 'x'.repeat(40);

test('normalizeSchoolEmail accepts only exact @kangnam.ac.kr addresses (SC-005)', () => {
  assert.equal(normalizeSchoolEmail('s1234@kangnam.ac.kr'), 's1234@kangnam.ac.kr');
  assert.equal(normalizeSchoolEmail('  S1234@Kangnam.AC.KR '), 's1234@kangnam.ac.kr');
  assert.equal(normalizeSchoolEmail('first.last+qna@kangnam.ac.kr'), 'first.last+qna@kangnam.ac.kr');
  for (const bad of [
    'a@gmail.com', 'a@kangnam.ac.kr.evil.com', 'a@kangnam-ac.kr', 'a@sub.kangnam.ac.kr', 'a@b@kangnam.ac.kr',
    '@kangnam.ac.kr', 'a b@kangnam.ac.kr', 'a@kangnam.ac.kr\nb@kangnam.ac.kr', 'a@kangnamXac.kr', '', null, 42, `${'a'.repeat(65)}@kangnam.ac.kr`,
  ]) {
    assert.equal(normalizeSchoolEmail(bad), null, String(bad));
  }
});

test('emailHash depends on the secret and never contains the address', () => {
  const h = emailHash(SECRET, 's1@kangnam.ac.kr');
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(h, emailHash(SECRET, 's1@kangnam.ac.kr'));
  assert.notEqual(h, emailHash('y'.repeat(40), 's1@kangnam.ac.kr'));
  assert.notEqual(h, emailHash(SECRET, 's2@kangnam.ac.kr'));
});

test('codes are six digits and check only against their own hash', () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), /^\d{6}$/);
  const eh = emailHash(SECRET, 's1@kangnam.ac.kr');
  const stored = hashCode(SECRET, eh, '012345');
  assert.ok(checkCode(SECRET, eh, '012345', stored));
  assert.ok(!checkCode(SECRET, eh, '012346', stored));
  assert.ok(!checkCode(SECRET, emailHash(SECRET, 's2@kangnam.ac.kr'), '012345', stored));
  assert.ok(!checkCode(SECRET, eh, '12345', stored));
  assert.ok(!checkCode(SECRET, eh, 12345, stored));
  assert.ok(!checkCode(SECRET, eh, '012345', null));
});

test('session tokens are long, unique and stored only as a hash', () => {
  const a = newSessionToken();
  const b = newSessionToken();
  assert.ok(a.length >= 40);
  assert.notEqual(a, b);
  assert.match(tokenHash(a), /^[0-9a-f]{64}$/);
  assert.notEqual(tokenHash(a), a);
});

test('cookies are HttpOnly, SameSite=Lax, scoped to /api and last 30 days', () => {
  const c = sessionCookie('tok');
  assert.match(c, /^sid=tok;/);
  for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api', 'Max-Age=2592000']) assert.ok(c.includes(part), part);
  assert.ok(!sessionCookie('tok', { secure: false }).includes('Secure'));
  assert.match(clearCookie(), /^sid=;.*Max-Age=0$/);
  assert.deepEqual(parseCookies('a=1; sid=abc%3D; b'), { a: '1', sid: 'abc=' });
  assert.deepEqual(parseCookies(null), {});
});

test('validSecret requires at least 32 characters', () => {
  assert.ok(validSecret(SECRET));
  assert.ok(!validSecret('short'));
  assert.ok(!validSecret(undefined));
});

test('passwords: rules, salted scrypt hash, constant-time verify', async () => {
  const { passwordProblem, hashPassword, verifyPassword } = await import('../lib/auth.js');
  assert.equal(passwordProblem('pass1234'), null);
  assert.equal(passwordProblem('pass123'), 'short');
  assert.equal(passwordProblem('password'), 'weak');
  assert.equal(passwordProblem('12345678'), 'weak');
  assert.equal(passwordProblem('a1'.repeat(51)), 'long');
  assert.equal(passwordProblem(null), 'short');
  const h1 = await hashPassword('pass1234');
  const h2 = await hashPassword('pass1234');
  assert.match(h1, /^scrypt\$[\w-]+\$[\w-]+$/);
  assert.notEqual(h1, h2, 'salted');
  assert.ok(!h1.includes('pass1234'));
  assert.equal(await verifyPassword('pass1234', h1), true);
  assert.equal(await verifyPassword('pass1235', h1), false);
  assert.equal(await verifyPassword('pass1234', null), false);
  assert.equal(await verifyPassword('pass1234', 'garbage'), false);
});
