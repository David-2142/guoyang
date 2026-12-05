import test from 'node:test';
import assert from 'node:assert/strict';
import { codeScope, findCode, incrementUsage, decrementUsage, kstDay, nextKstMidnight, parseCodes } from '../lib/access.js';
import { createFakeSql } from './fakes.mjs';

test('parseCodes trims and drops empties', () => {
  assert.deepEqual(parseCodes(' a1, ,b2 ,'), ['a1', 'b2']);
  assert.deepEqual(parseCodes(undefined), []);
});

test('findCode matches exact codes only', () => {
  const codes = ['EVAL-2026', 'demo'];
  assert.equal(findCode(codes, 'EVAL-2026'), 'EVAL-2026');
  assert.equal(findCode(codes, ' demo '), 'demo');
  assert.equal(findCode(codes, 'eval-2026'), null);
  assert.equal(findCode(codes, ''), null);
  assert.equal(findCode(codes, null), null);
  assert.equal(findCode([], 'demo'), null);
});

test('codeScope never contains the raw code', () => {
  const s = codeScope('EVAL-2026');
  assert.match(s, /^code:[0-9a-f]{16}$/);
  assert.ok(!s.includes('EVAL'));
});

test('KST day boundary is midnight in Korea (UTC+9)', () => {
  assert.equal(kstDay(new Date('2026-12-03T14:59:59Z')), '2026-12-03');
  assert.equal(kstDay(new Date('2026-12-03T15:00:00Z')), '2026-12-04');
  assert.equal(nextKstMidnight(new Date('2026-12-03T05:00:00Z')), '2026-12-03T15:00:00.000Z');
  assert.equal(nextKstMidnight(new Date('2026-12-03T15:00:00Z')), '2026-12-04T15:00:00.000Z');
});

test('incrementUsage stops at the limit and decrement gives one back', async () => {
  const { sql } = createFakeSql();
  const k = { day: '2026-12-03', scope: 'code:x', kind: 'recognize', limit: 2 };
  assert.equal(await incrementUsage(sql, k), 1);
  assert.equal(await incrementUsage(sql, k), 2);
  assert.equal(await incrementUsage(sql, k), null);
  await decrementUsage(sql, k);
  assert.equal(await incrementUsage(sql, k), 2);
});
