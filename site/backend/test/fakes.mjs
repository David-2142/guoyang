// In-memory stand-ins for the Neon SQL tag and OpenAI, matched on the queries lib/ sends.

import { readFileSync } from 'node:fs';
import { brandRowsFromSeed, itemRowsFromSeed, sourceRowsFromSeed } from '../lib/items.js';
import { appContentFromSeed } from '../lib/app-content.js';

const readSeed = (name) => JSON.parse(readFileSync(new URL(`../db/${name}`, import.meta.url), 'utf8'));
export const seed = readSeed('items.json');
export const content = appContentFromSeed(readSeed('app_data.json'), readSeed('slang_words.json'), readSeed('translations_zh.json'));

const pickCols = (rows, cols) => rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
// Rows the content queries in lib/app-content.js get back (already in display order).
const CONTENT_QUERIES = [
  ['FROM guide_categories', () => pickCols(content.guide_categories, ['name_ko', 'name_en', 'name_zh'])],
  ['FROM guides', () => content.guides.map(({ sort_order, ...g }) => g)],
  ['FROM contacts', () => content.contacts.map(({ sort_order, ...c }) => c)],
  ['FROM info_sources', () => [...content.info_sources].sort((a, b) => a.id.localeCompare(b.id))],
  ['FROM search_terms', () => pickCols(content.search_terms, ['terms'])],
  ['FROM slang_words', () => content.slang_words.map(({ sort_order, ...w }) => w)],
];

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length / 2;
  return Math.round(s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2);
}

function summaryRow(reports, itemId) {
  const prices = reports.filter((r) => r.item_id === itemId).map((r) => r.price_krw);
  if (!prices.length) return { count: 0, median: null, min: null, max: null };
  return { count: prices.length, median: median(prices), min: Math.min(...prices), max: Math.max(...prices) };
}

export function createFakeSql({ failing = false } = {}) {
  const items = itemRowsFromSeed(seed);
  const usage = new Map();
  const reports = [];
  const queries = [];

  const sql = async (strings, ...values) => {
    const text = strings.join('$').replace(/\s+/g, ' ');
    queries.push(text);
    if (failing) throw new Error('db down');

    if (text.includes('INSERT INTO usage')) {
      const [day, scope, kind, limit] = values;
      const key = `${day}|${scope}|${kind}`;
      const current = usage.get(key);
      if (current === undefined) {
        usage.set(key, 1);
        return [{ count: 1 }];
      }
      if (current < limit) {
        usage.set(key, current + 1);
        return [{ count: current + 1 }];
      }
      return [];
    }
    if (text.includes('UPDATE usage SET count')) {
      const [day, scope, kind] = values;
      const key = `${day}|${scope}|${kind}`;
      usage.set(key, Math.max((usage.get(key) || 0) - 1, 0));
      return [];
    }
    if (text.includes('INSERT INTO price_reports')) {
      const [item_id, price_krw, shop_name, area, code_hash] = values;
      reports.push({ item_id, price_krw, shop_name, area, code_hash });
      return [];
    }
    if (text.includes('FROM price_reports WHERE item_id')) {
      return [summaryRow(reports, values[0])];
    }
    if (text.includes('FROM items i')) {
      // Neon returns jsonb as parsed objects; date as text via to_char.
      return items.map((i) => ({ ...i, ...summaryRow(reports, i.id) }));
    }
    if (text.includes('FROM price_sources')) return sourceRowsFromSeed(seed);
    if (text.includes('FROM brands')) return brandRowsFromSeed(seed);
    if (text.includes('SELECT id, name_en, name_ko, unit_en FROM items')) {
      return items.map(({ id, name_en, name_ko, unit_en }) => ({ id, name_en, name_ko, unit_en }));
    }
    if (text.includes('FROM items WHERE id')) {
      return items.some((i) => i.id === values[0]) ? [{ ok: 1 }] : [];
    }
    if (text.includes('SELECT 1 AS ok')) return [{ ok: 1 }];
    for (const [needle, rows] of CONTENT_QUERIES) if (text.includes(needle)) return rows();
    throw new Error(`fake sql: unhandled query: ${text}`);
  };

  return { sql, usage, reports, queries, items };
}

/** Fake OpenAI: returns `content` (object → JSON) or a scripted failure. */
export function createFakeOpenAI(behavior) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const b = typeof behavior === 'function' ? behavior(calls.length) : behavior;
    if (b.hang) {
      return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
    }
    if (b.throws) throw b.throws;
    if (b.status && b.status !== 200) return new Response('{"error":{}}', { status: b.status });
    const content = typeof b.content === 'string' ? b.content : JSON.stringify(b.content);
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return { fetch, calls };
}

export const gimbapSingle = {
  kind: 'single',
  candidates: [{ itemId: 'gimbap', confidence: 0.92 }],
  dishNameEn: 'Gimbap',
  menuLines: [],
};

export function post(path, body, code) {
  const headers = { 'Content-Type': 'application/json' };
  if (code !== undefined) headers['X-Access-Code'] = code;
  return new Request(`https://example.test${path}`, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** 1x1 JPEG-ish base64 payload (content is not decoded by the server). */
export const TINY_IMAGE = Buffer.from('fake-jpeg-bytes').toString('base64');
