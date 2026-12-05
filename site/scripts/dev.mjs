// Local dev server: serves frontend/ and routes /api/* to the same backend handlers as Vercel.
//   node scripts/dev.mjs           → DATABASE_URL (local DB or Neon) + real OpenAI (values from site/.env)
//   node scripts/dev.mjs --fake    → in-memory DB + canned AI (no secrets, no cost), code DEV-CODE
//   node scripts/dev.mjs --memory-db → in-memory DB + real OpenAI (OPENAI_API_KEY, ACCESS_CODES from .env)
// PORT (default 3000).

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandlers } from '../backend/lib/handlers.js';
import { getSql } from '../backend/lib/db.js';
import { loadDotEnv } from '../backend/lib/env.js';

const fake = process.argv.includes('--fake');
const memoryDb = process.argv.includes('--memory-db');
if (!fake) loadDotEnv();
const root = fileURLToPath(new URL('../frontend/', import.meta.url));
const port = Number(process.env.PORT || 3000);

let handlers;
if (fake) {
  const { createFakeSql, createFakeOpenAI } = await import('../backend/test/fakes.mjs');
  const db = createFakeSql();
  // Canned AI: the uploaded photo's width picks the scenario (tests draw different sizes).
  const ai = createFakeOpenAI(() => ({ content: globalThis.__nextAi || { kind: 'not_food', candidates: [], dishNameEn: null, menuLines: [] } }));
  handlers = createHandlers({ getSql: () => db.sql, fetch: ai.fetch, env: { ACCESS_CODES: 'DEV-CODE', OPENAI_API_KEY: 'fake' } });
} else if (memoryDb) {
  const { createFakeSql } = await import('../backend/test/fakes.mjs');
  const db = createFakeSql();
  handlers = createHandlers({ getSql: () => db.sql, fetch: (...a) => fetch(...a), env: process.env });
} else {
  handlers = createHandlers({ getSql: () => getSql(process.env), fetch: (...a) => fetch(...a), env: process.env });
}

const routes = {
  'GET /api/items': () => handlers.items(),
  'GET /api/content': () => handlers.content(),
  'GET /api/health': () => handlers.health(),
  'POST /api/recognize': (r) => handlers.recognize(r),
  'POST /api/reports': (r) => handlers.reports(r),
};
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  // Test hook (fake mode only): set the next canned AI result.
  if (fake && req.method === 'POST' && url.pathname === '/__fake/ai') {
    let text = '';
    for await (const c of req) text += c;
    globalThis.__nextAi = JSON.parse(text);
    res.writeHead(204).end();
    return;
  }
  const route = routes[`${req.method} ${url.pathname}`];
  if (route) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: req.method === 'GET' ? undefined : Buffer.concat(chunks),
    });
    const response = await route(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(405, { 'Content-Type': 'application/json' }).end('{"error":{"code":"method_not_allowed"}}');
    return;
  }
  const path = normalize(join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!path.startsWith(root)) return res.writeHead(403).end();
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`dev server ${fake ? '(fake) ' : memoryDb ? '(memory db, real AI) ' : ''}http://127.0.0.1:${port}`));
