// Production wiring: real Neon client, global fetch and process.env (read per request).

import { getSql } from './db.js';
import { createHandlers } from './handlers.js';
import { createAdminHandlers } from './admin-handlers.js';
import { createBoardHandlers } from './board-handlers.js';
import { createBusHandlers } from './bus.js';
import { createCommunityHandlers } from './community-handlers.js';
import { createPgStore } from './community-store.js';
import { createGmailMailer, gmailConfigured } from './mailer.js';

const base = createHandlers({
  getSql: () => getSql(process.env),
  fetch: (...args) => fetch(...args),
  get env() {
    return process.env;
  },
});

let mailer = null;
let mailerKey = '';
function getMailer() {
  const env = process.env;
  if (!gmailConfigured(env)) return null;
  const key = env.GMAIL_USER + '\n' + env.GMAIL_APP_PASSWORD;
  if (key !== mailerKey) {
    mailer = createGmailMailer({ user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD });
    mailerKey = key;
  }
  return mailer;
}

const community = createCommunityHandlers({
  getStore: () => {
    const sql = getSql(process.env);
    return sql ? createPgStore(sql) : null;
  },
  getMailer,
  get env() {
    return process.env;
  },
});

// 자유게시판 (specs/005): same store object (board methods are part of createPgStore)
const board = createBoardHandlers({
  getStore: () => {
    const sql = getSql(process.env);
    return sql ? createPgStore(sql) : null;
  },
});

// 강남대역 버스 도착 정보 (경기도 API, BUS_API_KEY)
const bus = createBusHandlers({
  fetch: (...args) => fetch(...args),
  get env() {
    return process.env;
  },
});

// 관리자 (specs/007): 도우미 신청·역할·신고 목록, 직원(staff)만
const admin = createAdminHandlers({
  getStore: () => {
    const sql = getSql(process.env);
    return sql ? createPgStore(sql) : null;
  },
  get env() {
    return process.env;
  },
});

export const handlers = { ...base, ...community, ...board, ...bus, ...admin };
