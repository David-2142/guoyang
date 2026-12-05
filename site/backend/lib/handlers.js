// HTTP handlers with injected dependencies, so tests can use a fake DB and a fake OpenAI.
// api/*.js wires them to the real Neon client, fetch and process.env (contracts/api.md).

import { loadAppContent } from './app-content.js';
import { LIMITS, codeScope, decrementUsage, findCode, incrementUsage, kstDay, nextKstMidnight, parseCodes } from './access.js';
import { HttpError, fail, json, readJson } from './http.js';
import { itemExists, loadBrandIndex, loadItemIndex, loadItems } from './items.js';
import { UpstreamError, recognizeImage } from './recognition.js';
import { insertReport, loadReportSummary, validateReport } from './reports.js';

export const MAX_IMAGE_CHARS = 2_800_000;
const MAX_RECOGNIZE_BODY = MAX_IMAGE_CHARS + 1_000;
const MAX_REPORT_BODY = 2_000;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const misconfigured = () => fail(503, 'server_misconfigured', 'The server is not configured yet.');
const dbDown = () => fail(503, 'db_unavailable', 'The database is not reachable right now. Please try again.');
const invalidCode = () => fail(401, 'invalid_code', 'The access code is missing or invalid.');

function accessContext(request, codes, now) {
  const code = findCode(codes, request.headers.get('x-access-code'));
  if (!code) return null;
  const t = now();
  return { scope: codeScope(code), day: kstDay(t), resetsAt: nextKstMidnight(t) };
}

/** deps: { getSql(), fetch, env, now() } */
export function createHandlers({ getSql, fetch, env, now = () => new Date() }) {
  async function items() {
    const sql = getSql();
    if (!sql) return misconfigured();
    try {
      return json(200, await loadItems(sql), { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' });
    } catch {
      return dbDown();
    }
  }

  // Guides, contacts, sources, search synonyms and slang cards for the web app.
  async function content() {
    const sql = getSql();
    if (!sql) return misconfigured();
    try {
      return json(200, await loadAppContent(sql), { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' });
    } catch {
      return dbDown();
    }
  }

  async function health() {
    const sql = getSql();
    let db = false;
    if (sql) {
      try {
        await sql`SELECT 1 AS ok`;
        db = true;
      } catch {
        db = false;
      }
    }
    // Public endpoint: one yes/no for "photo check is set up", not which secret is missing or how many codes exist.
    const configured = Boolean(env.OPENAI_API_KEY) && parseCodes(env.ACCESS_CODES).length > 0;
    return json(200, { ok: true, db, configured });
  }

  async function recognize(request) {
    const codes = parseCodes(env.ACCESS_CODES);
    const apiKey = env.OPENAI_API_KEY;
    const sql = getSql();
    if (!codes.length || !apiKey || !sql) return misconfigured();

    const ctx = accessContext(request, codes, now);
    if (!ctx) return invalidCode();

    let body;
    try {
      body = await readJson(request, MAX_RECOGNIZE_BODY);
    } catch (e) {
      if (e instanceof HttpError) return e.response;
      throw e;
    }
    const image = body.image;
    if (typeof image !== 'string' || !image) return fail(400, 'bad_request', 'image (base64 JPEG) is required.');
    if (image.length > MAX_IMAGE_CHARS) return fail(413, 'too_large', 'The photo is too large.');
    if (!BASE64_RE.test(image)) return fail(400, 'bad_request', 'image must be base64 without a data: prefix.');

    const limit = LIMITS.recognize.code;
    let used;
    let menu;
    let brands;
    try {
      used = await incrementUsage(sql, { day: ctx.day, scope: ctx.scope, kind: 'recognize', limit });
      if (used === null) {
        return fail(429, 'limit_code', 'Daily limit for this access code reached.', { resetsAt: ctx.resetsAt, limit });
      }
      const all = await incrementUsage(sql, { day: ctx.day, scope: 'all', kind: 'recognize', limit: LIMITS.recognize.all });
      if (all === null) {
        await decrementUsage(sql, { day: ctx.day, scope: ctx.scope, kind: 'recognize' });
        return fail(429, 'limit_global', 'The service reached its daily limit.', { resetsAt: ctx.resetsAt });
      }
      menu = await loadItemIndex(sql);
      brands = await loadBrandIndex(sql);
    } catch {
      return dbDown();
    }

    try {
      const result = await recognizeImage({ fetch, apiKey, items: menu, brands, imageBase64: image });
      return json(200, { result, usage: { used, limit, resetsAt: ctx.resetsAt } });
    } catch (e) {
      if (e instanceof UpstreamError && e.kind === 'timeout') {
        return fail(504, 'upstream_timeout', 'The recognition service took too long.');
      }
      return fail(502, 'upstream_error', 'The recognition service had a problem.');
    }
  }

  async function reports(request) {
    const codes = parseCodes(env.ACCESS_CODES);
    const sql = getSql();
    if (!codes.length || !sql) return misconfigured();

    const ctx = accessContext(request, codes, now);
    if (!ctx) return invalidCode();

    let body;
    try {
      body = await readJson(request, MAX_REPORT_BODY);
    } catch (e) {
      if (e instanceof HttpError) return e.response;
      throw e;
    }
    const v = validateReport(body);
    if (!v.ok) return fail(400, 'bad_request', v.message);

    const limit = LIMITS.report.code;
    try {
      if (!(await itemExists(sql, v.value.itemId))) return fail(400, 'bad_request', 'Unknown itemId.');
      const used = await incrementUsage(sql, { day: ctx.day, scope: ctx.scope, kind: 'report', limit });
      if (used === null) {
        return fail(429, 'limit_code', 'Daily report limit for this access code reached.', { resetsAt: ctx.resetsAt, limit });
      }
      await insertReport(sql, v.value, ctx.scope);
      const summary = await loadReportSummary(sql, v.value.itemId);
      return json(201, { ok: true, reports: summary, usage: { used, limit, resetsAt: ctx.resetsAt } });
    } catch {
      return dbDown();
    }
  }

  return { items, content, health, recognize, reports };
}
