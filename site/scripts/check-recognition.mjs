// Real-AI accuracy check (SC-003): sends sample photos to a running server's /api/recognize.
//   node scripts/check-recognition.mjs <base-url> <photo-dir>
// Each photo's file name starts with the expected item id, e.g. "naengmyeon-1.jpg".
// "notfood-*.jpg" expects kind not_food; "unsupported-*.jpg" expects kind unsupported.
// Uses ACCESS_CODES (first code) from site/.env. Every photo costs one recognition.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadDotEnv } from '../backend/lib/env.js';

loadDotEnv();
const [base = 'http://127.0.0.1:3000', dir] = process.argv.slice(2);
if (!dir) {
  console.error('usage: node scripts/check-recognition.mjs <base-url> <photo-dir>');
  process.exit(1);
}
const code = (process.env.ACCESS_CODES || '').split(',')[0].trim();

let ok = 0;
let total = 0;
for (const file of readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort()) {
  const expected = file.split('-')[0];
  const image = readFileSync(join(dir, file)).toString('base64');
  const started = Date.now();
  const res = await fetch(`${base}/api/recognize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Access-Code': code },
    body: JSON.stringify({ image }),
  });
  const ms = Date.now() - started;
  const body = await res.json();
  total++;
  const r = body.result;
  let got;
  let pass = false;
  if (!r) {
    got = `HTTP ${res.status} ${body.error?.code}`;
  } else if (r.kind === 'single') {
    got = r.candidates.map((c) => `${c.itemId}:${c.confidence.toFixed(2)}`).join(', ');
    pass = r.candidates.some((c) => c.itemId === expected); // SC-003: first result or within top 3
  } else {
    got = r.kind;
    pass = (expected === 'notfood' && r.kind === 'not_food') || (expected === 'unsupported' && r.kind === 'unsupported');
  }
  if (pass) ok++;
  console.log(`${pass ? 'OK  ' : 'MISS'} ${file.padEnd(28)} ${String(ms).padStart(5)}ms  ${got}`);
}
console.log(`\n${ok}/${total} correct (top 3)`);
