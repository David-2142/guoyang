// Local dev server: serves frontend/ and routes /api/* to the same backend handlers as Vercel.
//   node scripts/dev.mjs           → DATABASE_URL (local DB or Neon) + real OpenAI (values from site/.env)
//   node scripts/dev.mjs --fake    → in-memory DB + canned AI (no secrets, no cost), code DEV-CODE;
//                                    Q&A sign-up/reset codes are printed here (admin*@/staff*@/helper*@kangnam.ac.kr get those roles)
//   node scripts/dev.mjs --memory-db → in-memory DB + real OpenAI (OPENAI_API_KEY, ACCESS_CODES from .env)
// PORT (default 3000).

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandlers } from '../backend/lib/handlers.js';
import { getSql } from '../backend/lib/db.js';
import { loadDotEnv } from '../backend/lib/env.js';
import { createAdminHandlers } from '../backend/lib/admin-handlers.js';
import { createBoardHandlers } from '../backend/lib/board-handlers.js';
import { createCommunityHandlers } from '../backend/lib/community-handlers.js';
import { createPgStore } from '../backend/lib/community-store.js';
import { createConsoleMailer, createGmailMailer, gmailConfigured } from '../backend/lib/mailer.js';
import { emailHash } from '../backend/lib/auth.js';
import { createBusHandlers } from '../backend/lib/bus.js';

const fake = process.argv.includes('--fake');
const memoryDb = process.argv.includes('--memory-db');
if (!fake) loadDotEnv();
const root = fileURLToPath(new URL('../frontend/', import.meta.url));
const port = Number(process.env.PORT || 3000);

let handlers;
let community;
let admin; // 관리자 (specs/007): same store as Q&A
let board; // 자유게시판 (specs/005): same store as Q&A
const realMailer = () => (gmailConfigured(process.env)
  ? createGmailMailer({ user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD })
  : null);
if (fake) {
  const { createFakeSql, createFakeOpenAI, createMemoryStore } = await import('../backend/test/fakes.mjs');
  // 관리자 가이드 편집이 학생 화면(GET /api/content)에도 보이도록 같은 메모리 저장소를 읽는다
  let store;
  const db = createFakeSql({ guideEdits: () => store.db.guideEdits });
  // Canned AI: the uploaded photo's width picks the scenario (tests draw different sizes).
  const ai = createFakeOpenAI(() => ({ content: globalThis.__nextAi || { kind: 'not_food', candidates: [], dishNameEn: null, menuLines: [] } }));
  handlers = createHandlers({ getSql: () => db.sql, fetch: ai.fetch, env: { ACCESS_CODES: 'DEV-CODE', OPENAI_API_KEY: 'fake' } });
  // Q&A: codes are printed to this console; staff*@ / helper*@ addresses get that role on first login.
  const env = { AUTH_SECRET: 'fake-mode-secret-not-for-production-use' };
  const roles = new Map();
  const consoleMailer = createConsoleMailer();
  const mailer = {
    async sendCode(m) {
      const role = /^admin/.test(m.to) ? 'admin' : /^staff/.test(m.to) ? 'staff' : /^helper/.test(m.to) ? 'helper' : null;
      if (role) roles.set(emailHash(env.AUTH_SECRET, m.to), role);
      return consoleMailer.sendCode(m);
    },
  };
  store = createMemoryStore({ roleFor: (h) => roles.get(h) || 'student' });
  community = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env, secureCookie: false });
  board = createBoardHandlers({ getStore: () => store });
  admin = createAdminHandlers({ getStore: () => store, env });
} else if (memoryDb) {
  const { createFakeSql, createMemoryStore } = await import('../backend/test/fakes.mjs');
  const store = createMemoryStore();
  const db = createFakeSql({ guideEdits: () => store.db.guideEdits });
  handlers = createHandlers({ getSql: () => db.sql, fetch: (...a) => fetch(...a), env: process.env });
  const mailer = realMailer();
  community = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env: process.env, secureCookie: false });
  board = createBoardHandlers({ getStore: () => store });
  admin = createAdminHandlers({ getStore: () => store, env: process.env });
} else {
  handlers = createHandlers({ getSql: () => getSql(process.env), fetch: (...a) => fetch(...a), env: process.env });
  const mailer = realMailer();
  community = createCommunityHandlers({
    getStore: () => { const sql = getSql(process.env); return sql ? createPgStore(sql) : null; },
    getMailer: () => mailer,
    env: process.env,
    secureCookie: false,
  });
  board = createBoardHandlers({ getStore: () => { const sql = getSql(process.env); return sql ? createPgStore(sql) : null; } });
  admin = createAdminHandlers({ getStore: () => { const sql = getSql(process.env); return sql ? createPgStore(sql) : null; }, env: process.env });
}

// 버스 도착 정보: --fake 에서는 BUS_API_KEY 가 없어 "준비 중" 응답, 그 밖에는 .env 의 키로 실제 API 호출
const bus = createBusHandlers({ fetch: (...a) => fetch(...a), env: fake ? {} : process.env });

const routes = {
  'GET /api/bus': (r) => bus.busArrivals(r),
  'GET /api/items': () => handlers.items(),
  'GET /api/content': () => handlers.content(),
  'GET /api/health': () => handlers.health(),
  'POST /api/recognize': (r) => handlers.recognize(r),
  'POST /api/reports': (r) => handlers.reports(r),
  'POST /api/auth-code': (r) => community.authCode(r),
  'POST /api/auth-verify': (r) => community.authVerify(r),
  'POST /api/login': (r) => community.login(r),
  'POST /api/logout': (r) => community.logout(r),
  'GET /api/me': (r) => community.me(r),
  'DELETE /api/me': (r) => community.me(r),
  'GET /api/questions': (r) => community.questions(r),
  'POST /api/questions': (r) => community.questions(r),
  'PATCH /api/questions': (r) => community.questions(r),
  'DELETE /api/questions': (r) => community.questions(r),
  'POST /api/answers': (r) => community.answers(r),
  'PATCH /api/answers': (r) => community.answers(r),
  'PUT /api/helpful': (r) => community.helpful(r),
  'DELETE /api/helpful': (r) => community.helpful(r),
  'GET /api/board': (r) => board.board(r),
  'POST /api/board': (r) => board.board(r),
  'PATCH /api/board': (r) => board.board(r),
  'PUT /api/board': (r) => board.board(r),
  'DELETE /api/board': (r) => board.board(r),
  'GET /api/admin': (r) => admin.admin(r),
  'POST /api/admin': (r) => admin.admin(r),
  'GET /api/helper-apply': (r) => admin.helperApply(r),
  'POST /api/helper-apply': (r) => admin.helperApply(r),
  'DELETE /api/helper-apply': (r) => admin.helperApply(r),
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
  // Use the browser's Host so the same-origin check in the Q&A handlers sees matching hosts.
  const url = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${port}`}`);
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
