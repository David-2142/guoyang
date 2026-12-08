// Production wiring: real Neon client, global fetch and process.env (read per request).

import { getSql } from './db.js';
import { createHandlers } from './handlers.js';
import { createBoardHandlers } from './board-handlers.js';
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

export const handlers = { ...base, ...community, ...board };
