// Life-guide content (guides, contacts, sources, slang …) from db/app_data.json and db/slang_words.json.
// appContentFromSeed() validates the seed and turns it into table rows; syncAppContent() makes each
// table match those rows exactly (upsert, then delete what the seed no longer has).

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Keys stored in their own contacts columns; every other key goes to contacts.details as is.
const CONTACT_COLUMNS = new Set(['id', 'name_ko', 'name_en', 'phone', 'foreign_language_support', 'source_ids', 'reviewed_on']);
// app_data.json keys that become tables; the rest go to app_meta.
const TABLE_KEYS = new Set(['category_labels_en', 'guides', 'directory', 'sources', 'price_samples', 'fieldwork', 'search_terms']);
// Category order shown in the app (index.html CAT_ORDER).
export const CATEGORY_ORDER = ['입국', '체류', '학업', '캠퍼스', '주거', '일상', '식사', '가격차이', '건강', '안전', '교류', '진로', '귀국'];

// Sync order: parents before children. Pruning runs in reverse so children go first.
export const TABLES = [
  { name: 'info_sources', key: 'id', columns: { id: 'text', title: 'text', title_en: 'text', url: 'text', source_type: 'text', researched_on: 'date' } },
  { name: 'guide_categories', key: 'name_ko', columns: { name_ko: 'text', name_en: 'text', sort_order: 'integer' } },
  {
    name: 'guides',
    key: 'id',
    columns: {
      id: 'text', category: 'text', title_ko: 'text', title_en: 'text', action_ko: 'text', action_en: 'text',
      show_phrase_ko: 'text', show_phrase_en: 'text', source_ids: 'text[]', scope: 'text', reviewed_on: 'date', sort_order: 'integer',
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
      example_ko: 'text', example_en: 'text', tip_ko: 'text', tip_en: 'text', sort_order: 'integer',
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

/** Validates the seed files and returns { tableName: rows } in TABLES order. */
export function appContentFromSeed(app, slang = []) {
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
    .map((name_ko, i) => ({ name_ko, name_en: labels[name_ko], sort_order: i }));

  const guides = (app.guides || []).map((g, i) => {
    need(g, ['id', 'category', 'title_ko', 'title_en', 'action_ko', 'action_en', 'show_phrase_ko', 'show_phrase_en', 'scope', 'reviewed_on'], `guide ${g.id}`);
    if (!DATE_RE.test(g.reviewed_on)) fail(`guide ${g.id}: bad reviewed_on`);
    return {
      id: g.id, category: g.category, title_ko: g.title_ko, title_en: g.title_en, action_ko: g.action_ko, action_en: g.action_en,
      show_phrase_ko: g.show_phrase_ko, show_phrase_en: g.show_phrase_en, source_ids: checkRefs(g, `guide ${g.id}`),
      scope: g.scope, reviewed_on: g.reviewed_on, sort_order: i,
    };
  });
  uniqueIds(guides, 'id', 'guide');

  const contacts = (app.directory || []).map((c, i) => {
    need(c, ['id', 'name_ko', 'name_en', 'reviewed_on'], `contact ${c.id}`);
    if (!DATE_RE.test(c.reviewed_on)) fail(`contact ${c.id}: bad reviewed_on`);
    const details = Object.fromEntries(Object.entries(c).filter(([k]) => !CONTACT_COLUMNS.has(k)));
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
      example_ko: w.ex ?? null, example_en: w.exEn ?? null, tip_ko: w.tip ?? null, tip_en: w.tipEn ?? null, sort_order: i,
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
 * Contacts get their details keys back at the top level, as in the seed.
 */
export async function loadAppContent(sql) {
  const [categories, guides, contacts, sources, terms, slang] = await Promise.all([
    sql`SELECT name_ko, name_en FROM guide_categories ORDER BY sort_order`,
    sql`SELECT id, category, title_ko, title_en, action_ko, action_en, show_phrase_ko, show_phrase_en, source_ids, scope,
               to_char(reviewed_on, 'YYYY-MM-DD') AS reviewed_on
        FROM guides ORDER BY sort_order`,
    sql`SELECT id, name_ko, name_en, phone, foreign_language_support, source_ids,
               to_char(reviewed_on, 'YYYY-MM-DD') AS reviewed_on, details
        FROM contacts ORDER BY sort_order`,
    sql`SELECT id, title, title_en, url, source_type, to_char(researched_on, 'YYYY-MM-DD') AS researched_on
        FROM info_sources ORDER BY id`,
    sql`SELECT terms FROM search_terms ORDER BY group_no`,
    sql`SELECT word, full_form, meaning_ko, meaning_en, example_ko, example_en, tip_ko, tip_en FROM slang_words ORDER BY sort_order`,
  ]);
  return {
    categories,
    guides,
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
