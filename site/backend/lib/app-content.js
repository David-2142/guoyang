// Life-guide content (guides, contacts, sources, slang …) from db/app_data.json and db/slang_words.json.
// appContentFromSeed() validates the seed and turns it into table rows; syncAppContent() makes each
// table match those rows exactly (upsert, then delete what the seed no longer has).

// 빈칸 이름 표(한국어 → 중국어). 프런트엔드의 DOM 없는 모듈을 그대로 쓴다 (site/frontend/js/i18n-zh.js).
import { PH_ZH } from '../../frontend/js/i18n-zh.js';
import { applyGuideEdits } from './guide-edits.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Optional guide lists (what to bring, steps), kept in guides.details. Each comes as a _ko/_en pair of equal length.
const GUIDE_LISTS = ['prep', 'steps'];
// Keys stored in their own contacts columns; every other key goes to contacts.details as is.
const CONTACT_COLUMNS = new Set(['id', 'name_ko', 'name_en', 'phone', 'foreign_language_support', 'source_ids', 'reviewed_on']);
// app_data.json keys that become tables; the rest go to app_meta.
const TABLE_KEYS = new Set(['category_labels_en', 'guides', 'directory', 'sources', 'price_samples', 'fieldwork', 'search_terms']);
// Category order shown in the app (index.html CAT_ORDER).
export const CATEGORY_ORDER = ['입국', '체류', '학업', '캠퍼스', '주거', '일상', '식사', '가격차이', '건강', '안전', '교류', '진로', '귀국'];

// Sync order: parents before children. Pruning runs in reverse so children go first.
export const TABLES = [
  { name: 'info_sources', key: 'id', columns: { id: 'text', title: 'text', title_en: 'text', url: 'text', source_type: 'text', researched_on: 'date' } },
  { name: 'guide_categories', key: 'name_ko', columns: { name_ko: 'text', name_en: 'text', name_zh: 'text', sort_order: 'integer' } },
  {
    name: 'guides',
    key: 'id',
    columns: {
      id: 'text', category: 'text', title_ko: 'text', title_en: 'text', action_ko: 'text', action_en: 'text',
      show_phrase_ko: 'text', show_phrase_en: 'text', source_ids: 'text[]', scope: 'text', reviewed_on: 'date', details: 'jsonb',
      sort_order: 'integer',
    },
  },
  {
    name: 'contacts',
    key: 'id',
    columns: {
      id: 'text', name_ko: 'text', name_en: 'text', phone: 'text', foreign_language_support: 'text',
      source_ids: 'text[]', reviewed_on: 'date', details: 'jsonb', sort_order: 'integer',
    },
  },
  {
    name: 'price_samples',
    key: 'id',
    columns: {
      id: 'text', business_ko: 'text', address_ko: 'text', menu_ko: 'text', menu_en: 'text', amount_krw: 'integer',
      source_ids: 'text[]', source_data_as_of: 'date', status: 'text',
    },
  },
  { name: 'search_terms', key: 'group_no', columns: { group_no: 'integer', terms: 'text[]' } },
  { name: 'fieldwork', key: 'id', columns: { id: 'integer', target: 'text', fields_ko: 'text', collection_method_ko: 'text', status: 'text' } },
  {
    name: 'slang_words',
    key: 'word',
    columns: {
      word: 'text', full_form: 'text', meaning_ko: 'text', meaning_en: 'text',
      example_ko: 'text', example_en: 'text', tip_ko: 'text', tip_en: 'text',
      meaning_zh: 'text', example_zh: 'text', tip_zh: 'text', zh_reviewed: 'boolean', sort_order: 'integer',
    },
  },
  { name: 'app_meta', key: 'key', columns: { key: 'text', value: 'jsonb' } },
];

function fail(msg) {
  throw new Error(`app_data: ${msg}`);
}
function need(obj, keys, what) {
  for (const k of keys) {
    if (typeof obj[k] !== 'string' || !obj[k].trim()) fail(`${what}: missing ${k}`);
  }
}
function uniqueIds(rows, key, what) {
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r[key])) fail(`duplicate ${what} ${r[key]}`);
    seen.add(r[key]);
  }
}

// ===== Chinese overlay (db/translations_zh.json, specs/003 contracts/translations-zh-file.md) =====
// zh field → the Korean source field it translates.
const ZH_GUIDE_FIELDS = { title: 'title_ko', action: 'action_ko', show_phrase: 'show_phrase_ko' };
const ZH_CONTACT_FIELDS = {
  name: 'name_ko', service: 'service_ko', hours: 'hours', hours_as_listed: 'hours_as_listed',
  location_detail: 'location_detail', detail: 'detail_ko', foreign_language_support: 'foreign_language_support',
};
const ZH_SLANG_FIELDS = { meaning: 'ko', example: 'ex', tip: 'tip' };
// Never translated: numbers, addresses, links and ids must stay exactly as in the source (FR-007).
const ZH_FIXED = new Set(['id', 'phone', 'alternate_phone', 'alternate_extension', 'phone_range_display', 'email', 'postal_code', 'address', 'address_ko', 'url', 'source_ids']);
const NUM_RE = /\d[\d-]{2,}/g;
const URL_RE = /https?:\/\/[^\s)）]+/g;
const ZH_FROM_PH = Object.fromEntries(Object.entries(PH_ZH).map(([ko, zh]) => [zh, ko]));

function zhFail(where, why) {
  fail(`zh ${where}: ${why}`);
}
const numSet = (s) => [...new Set(s.match(NUM_RE) || [])].sort();
const blanks = (s) => [...String(s).matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);

/** One translated string against its Korean source: not empty, same numbers, no new links. */
function checkZhText(where, ko, zh) {
  if (typeof zh !== 'string' || !zh.trim()) zhFail(where, 'must be a non-empty string');
  if (numSet(ko).join(',') !== numSet(zh).join(',')) {
    zhFail(where, `numbers differ from the Korean source (${numSet(ko).join(' ') || 'none'} vs ${numSet(zh).join(' ') || 'none'})`);
  }
  const koUrls = new Set(ko.match(URL_RE) || []);
  for (const u of zh.match(URL_RE) || []) if (!koUrls.has(u)) zhFail(where, `url not in the Korean source: ${u}`);
}

/** Show-to-staff sentence: the Chinese blanks, mapped back with PH_ZH, must equal the Korean blanks. */
function checkZhPhrase(where, ko, zh) {
  checkZhText(where, ko, zh);
  const back = blanks(zh).map((b) => ZH_FROM_PH[b] ?? `?${b}`);
  if ([...back].sort().join('|') !== blanks(ko).sort().join('|')) {
    zhFail(where, `blanks [${blanks(zh).join('][')}] do not match the Korean blanks [${blanks(ko).join('][')}]`);
  }
}

function checkZhReviewed(where, t) {
  if (t.reviewed !== undefined && typeof t.reviewed !== 'boolean') zhFail(where, 'reviewed must be true or false');
  return t.reviewed === true;
}

/** Checks one entry's keys and texts; returns { field: text } for the fields it translates. */
function zhEntry(where, t, src, fields, lists = []) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) zhFail(where, 'must be an object');
  const out = {};
  for (const [k, v] of Object.entries(t)) {
    if (k === 'reviewed') continue;
    const w = `${where}.${k}`;
    if (ZH_FIXED.has(k)) zhFail(w, `${k} is never translated`);
    if (lists.includes(k)) {
      const ko = src[`${k}_ko`];
      if (!Array.isArray(ko)) zhFail(w, 'the Korean source has no such list');
      if (!Array.isArray(v) || v.length !== ko.length) zhFail(w, `${k} must be a list of ${ko.length} items like the Korean source`);
      v.forEach((s, i) => checkZhText(`${w}[${i}]`, ko[i], s));
      out[k] = v;
      continue;
    }
    if (!(k in fields)) zhFail(w, `unknown field ${k}`);
    const ko = src[fields[k]];
    if (typeof ko !== 'string' || !ko.trim()) zhFail(w, 'the Korean source has no such field');
    if (k === 'show_phrase') checkZhPhrase(w, ko, v);
    else checkZhText(w, ko, v);
    out[k] = v;
  }
  return out;
}

/** Validates the overlay against the seed. Returns per-table lookups of Chinese fields. */
function zhOverlay(zh, app, slang) {
  const res = { categories: {}, guides: {}, contacts: {}, slang: {} };
  if (zh == null) return res;
  if (zh.version !== 1) zhFail('version', 'must be 1');
  const labels = app.category_labels_en || {};
  for (const [ko, v] of Object.entries(zh.categories || {})) {
    if (!(ko in labels)) zhFail(`categories.${ko}`, 'unknown category');
    checkZhText(`categories.${ko}`, ko, v);
    res.categories[ko] = v;
  }
  const guides = new Map((app.guides || []).map((g) => [g.id, g]));
  for (const [id, t] of Object.entries(zh.guides || {})) {
    const where = `guides.${id}`;
    if (!guides.has(id)) zhFail(where, 'unknown guide id');
    const reviewed = checkZhReviewed(where, t);
    const f = zhEntry(where, t, guides.get(id), ZH_GUIDE_FIELDS, ['prep', 'steps']);
    if (reviewed && (!f.title || !f.action)) zhFail(where, 'reviewed: true needs title and action');
    const d = {};
    for (const [k, v] of Object.entries(f)) d[`${k}_zh`] = v;
    if (Object.keys(d).length) d.zh_reviewed = reviewed;
    res.guides[id] = d;
  }
  const contacts = new Map((app.directory || []).map((c) => [c.id, c]));
  for (const [id, t] of Object.entries(zh.contacts || {})) {
    const where = `contacts.${id}`;
    if (!contacts.has(id)) zhFail(where, 'unknown contact id');
    const reviewed = checkZhReviewed(where, t);
    const d = {};
    for (const [k, v] of Object.entries(zhEntry(where, t, contacts.get(id), ZH_CONTACT_FIELDS))) d[`${k}_zh`] = v;
    if (Object.keys(d).length) d.zh_reviewed = reviewed;
    res.contacts[id] = d;
  }
  const words = new Map(slang.map((w) => [w.w, w]));
  for (const [word, t] of Object.entries(zh.slang || {})) {
    const where = `slang.${word}`;
    if (!words.has(word)) zhFail(where, 'unknown slang word');
    const reviewed = checkZhReviewed(where, t);
    const f = zhEntry(where, t, words.get(word), ZH_SLANG_FIELDS);
    res.slang[word] = { meaning_zh: f.meaning ?? null, example_zh: f.example ?? null, tip_zh: f.tip ?? null, zh_reviewed: reviewed };
  }
  return res;
}

/**
 * Validates the seed files and returns { tableName: rows } in TABLES order.
 * zh: optional Chinese overlay (db/translations_zh.json); null or missing means no Chinese.
 */
export function appContentFromSeed(app, slang = [], zh = null) {
  const zhRows = zhOverlay(zh, app, slang);
  const sources = app.sources || [];
  for (const s of sources) {
    need(s, ['id', 'title', 'title_en', 'url', 'source_type', 'researched_on'], `source ${s.id}`);
    if (!/^https?:\/\//.test(s.url)) fail(`source ${s.id}: bad url`);
    if (!DATE_RE.test(s.researched_on)) fail(`source ${s.id}: bad researched_on`);
  }
  uniqueIds(sources, 'id', 'source');
  const sourceIds = new Set(sources.map((s) => s.id));
  const checkRefs = (x, what) => {
    if (!Array.isArray(x.source_ids)) fail(`${what}: source_ids must be an array`);
    for (const id of x.source_ids) if (!sourceIds.has(id)) fail(`${what}: unknown source ${id}`);
    return x.source_ids;
  };

  const labels = app.category_labels_en || {};
  const used = [...new Set((app.guides || []).map((g) => g.category))];
  for (const c of used) if (!labels[c]) fail(`category ${c} has no English label`);
  const rank = (c) => (CATEGORY_ORDER.includes(c) ? CATEGORY_ORDER.indexOf(c) : CATEGORY_ORDER.length);
  const categories = Object.keys(labels)
    .sort((a, b) => rank(a) - rank(b))
    .map((name_ko, i) => ({ name_ko, name_en: labels[name_ko], name_zh: zhRows.categories[name_ko] ?? null, sort_order: i }));

  const guides = (app.guides || []).map((g, i) => {
    need(g, ['id', 'category', 'title_ko', 'title_en', 'action_ko', 'action_en', 'show_phrase_ko', 'show_phrase_en', 'scope', 'reviewed_on'], `guide ${g.id}`);
    if (!DATE_RE.test(g.reviewed_on)) fail(`guide ${g.id}: bad reviewed_on`);
    const details = {};
    for (const list of GUIDE_LISTS) {
      const ko = g[`${list}_ko`], en = g[`${list}_en`];
      if (ko === undefined && en === undefined) continue;
      const ok = (a) => Array.isArray(a) && a.length && a.every((s) => typeof s === 'string' && s.trim());
      if (!ok(ko) || !ok(en) || ko.length !== en.length) fail(`guide ${g.id}: ${list}_ko/${list}_en must be non-empty string lists of equal length`);
      details[`${list}_ko`] = ko;
      details[`${list}_en`] = en;
    }
    Object.assign(details, zhRows.guides[g.id]);
    return {
      id: g.id, category: g.category, title_ko: g.title_ko, title_en: g.title_en, action_ko: g.action_ko, action_en: g.action_en,
      show_phrase_ko: g.show_phrase_ko, show_phrase_en: g.show_phrase_en, source_ids: checkRefs(g, `guide ${g.id}`),
      scope: g.scope, reviewed_on: g.reviewed_on, details, sort_order: i,
    };
  });
  uniqueIds(guides, 'id', 'guide');

  const contacts = (app.directory || []).map((c, i) => {
    need(c, ['id', 'name_ko', 'name_en', 'reviewed_on'], `contact ${c.id}`);
    if (!DATE_RE.test(c.reviewed_on)) fail(`contact ${c.id}: bad reviewed_on`);
    const details = { ...Object.fromEntries(Object.entries(c).filter(([k]) => !CONTACT_COLUMNS.has(k))), ...zhRows.contacts[c.id] };
    return {
      id: c.id, name_ko: c.name_ko, name_en: c.name_en, phone: c.phone ?? null,
      foreign_language_support: c.foreign_language_support ?? null, source_ids: checkRefs(c, `contact ${c.id}`),
      reviewed_on: c.reviewed_on, details, sort_order: i,
    };
  });
  uniqueIds(contacts, 'id', 'contact');

  const priceSamples = (app.price_samples || []).map((p) => {
    need(p, ['id', 'business_ko', 'address_ko', 'menu_ko', 'menu_en', 'source_data_as_of', 'status'], `price sample ${p.id}`);
    if (!Number.isInteger(p.amount_krw) || p.amount_krw <= 0) fail(`price sample ${p.id}: bad amount_krw`);
    return {
      id: p.id, business_ko: p.business_ko, address_ko: p.address_ko, menu_ko: p.menu_ko, menu_en: p.menu_en,
      amount_krw: p.amount_krw, source_ids: checkRefs(p, `price sample ${p.id}`), source_data_as_of: p.source_data_as_of, status: p.status,
    };
  });
  uniqueIds(priceSamples, 'id', 'price sample');

  const searchTerms = (app.search_terms || []).map((terms, i) => {
    if (!Array.isArray(terms) || !terms.length || terms.some((t) => typeof t !== 'string' || !t.trim())) fail(`search_terms[${i}]`);
    return { group_no: i + 1, terms };
  });

  const fieldwork = (app.fieldwork || []).map((f, i) => {
    need(f, ['target', 'fields_ko', 'collection_method_ko', 'status'], `fieldwork[${i}]`);
    return { id: i + 1, target: f.target, fields_ko: f.fields_ko, collection_method_ko: f.collection_method_ko, status: f.status };
  });

  const slangWords = slang.map((w, i) => {
    need(w, ['w', 'ko', 'en'], `slang[${i}]`);
    return {
      word: w.w, full_form: w.full ?? null, meaning_ko: w.ko, meaning_en: w.en,
      example_ko: w.ex ?? null, example_en: w.exEn ?? null, tip_ko: w.tip ?? null, tip_en: w.tipEn ?? null,
      ...(zhRows.slang[w.w] || { meaning_zh: null, example_zh: null, tip_zh: null, zh_reviewed: false }), sort_order: i,
    };
  });
  uniqueIds(slangWords, 'word', 'slang word');

  const meta = Object.entries(app)
    .filter(([k]) => !TABLE_KEYS.has(k))
    .map(([key, value]) => ({ key, value }));

  return {
    info_sources: sources.map(({ id, title, title_en, url, source_type, researched_on }) => ({ id, title, title_en, url, source_type, researched_on })),
    guide_categories: categories,
    guides,
    contacts,
    price_samples: priceSamples,
    search_terms: searchTerms,
    fieldwork,
    slang_words: slangWords,
    app_meta: meta,
  };
}

// Table and column names below come only from TABLES (never from input), so building the text is safe.
// Rows travel as one JSON parameter and are unpacked by jsonb_to_recordset (JSON arrays → text[]).
function upsertText({ name, key, columns }) {
  const cols = Object.keys(columns);
  const def = cols.map((c) => `${c} ${columns[c]}`).join(', ');
  const set = cols.filter((c) => c !== key).map((c) => `${c} = EXCLUDED.${c}`).join(', ');
  return `INSERT INTO ${name} (${cols.join(', ')})
    SELECT ${cols.join(', ')} FROM jsonb_to_recordset($1::jsonb) AS x(${def})
    ON CONFLICT (${key}) DO UPDATE SET ${set}`;
}
function pruneText({ name, key, columns }) {
  return `DELETE FROM ${name} WHERE ${key} <> ALL($1::${columns[key]}[])`;
}

/**
 * Everything the web app shows besides menu prices (GET /api/content), in display order.
 * Bilingual fields keep their _ko/_en names so the app can pick one by language.
 * Guides and contacts get their details keys back at the top level, as in the seed.
 */
export async function loadAppContent(sql) {
  const [categories, guides, contacts, sources, terms, slang, edits] = await Promise.all([
    sql`SELECT name_ko, name_en, name_zh FROM guide_categories ORDER BY sort_order`,
    sql`SELECT id, category, title_ko, title_en, action_ko, action_en, show_phrase_ko, show_phrase_en, source_ids, scope,
               to_char(reviewed_on, 'YYYY-MM-DD') AS reviewed_on, details
        FROM guides ORDER BY sort_order`,
    sql`SELECT id, name_ko, name_en, phone, foreign_language_support, source_ids,
               to_char(reviewed_on, 'YYYY-MM-DD') AS reviewed_on, details
        FROM contacts ORDER BY sort_order`,
    sql`SELECT id, title, title_en, url, source_type, to_char(researched_on, 'YYYY-MM-DD') AS researched_on
        FROM info_sources ORDER BY id`,
    sql`SELECT terms FROM search_terms ORDER BY group_no`,
    sql`SELECT word, full_form, meaning_ko, meaning_en, example_ko, example_en, tip_ko, tip_en,
               meaning_zh, example_zh, tip_zh, zh_reviewed FROM slang_words ORDER BY sort_order`,
    // 관리자 화면에서 고친·추가한·삭제한 가이드 (guide-edits.js)
    sql`SELECT id, deleted, guide FROM guide_edits ORDER BY created_at, id`,
  ]);
  return {
    categories,
    guides: applyGuideEdits(guides.map(({ details, ...g }) => ({ ...details, ...g })), edits),
    contacts: contacts.map(({ details, ...c }) => ({ ...details, ...c })),
    sources,
    search_terms: terms.map((t) => t.terms),
    slang_words: slang,
  };
}

/** Makes every content table match `content` (from appContentFromSeed). Returns counts per table. */
export async function syncAppContent(sql, content) {
  const counts = {};
  for (const t of TABLES) {
    await sql.query(upsertText(t), [JSON.stringify(content[t.name])]);
  }
  for (const t of [...TABLES].reverse()) {
    const removed = await sql.query(`${pruneText(t)} RETURNING 1`, [content[t.name].map((r) => r[t.key])]);
    counts[t.name] = { upserted: content[t.name].length, removed: removed.length };
  }
  return counts;
}
