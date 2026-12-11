// 관리자 화면에서 고친 가이드 (specs/007-admin).
// 원본 가이드는 db/app_data.json → db:setup 이 guides 테이블을 파일과 똑같이 맞춘다 (배포마다).
// 그래서 화면에서 고친 내용은 guide_edits 테이블에 따로 두고, 보여줄 때 원본 위에 덮어쓴다:
//   - 원본 id 의 편집  = 그 가이드를 바꾼 내용으로 (중국어 번역은 내용과 맞지 않게 되므로 뺀다 → 中文 화면은 한국어 원문)
//   - 원본 id 의 삭제  = 목록에서 뺀다 (deleted = true). "원래대로"는 편집 행을 지운다
//   - 새 id (custom.*) = 원본 뒤에 추가
// db:setup 은 guide_edits 를 건드리지 않는다.

export const GUIDE_SCOPES = ['south_korea', 'kangnam_yongin'];
export const GUIDE_LIMITS = { title: 150, action: 3000, phrase: 600, item: 600, items: 20, sources: 20 };
export const LISTS = ['prep', 'steps'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ZH_KEY = /_zh$|^zh_/;

const text = (v, max) => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length >= 1 && s.length <= max ? s : null;
};
const validDate = (s) => typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))
  && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/** A list given as an array of strings (empty lines dropped). null = not a list. */
function list(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const x of v) {
    if (typeof x !== 'string') return null;
    const s = x.trim();
    if (s) out.push(s);
  }
  return out;
}

/**
 * Checks a guide from the admin form. ctx = { categories: [name_ko], sourceIds: Set }.
 * Returns { ok, value } (only the stored fields) or { ok: false, field }.
 */
export function validateGuide(body, ctx) {
  const b = body && typeof body === 'object' ? body : {};
  const v = {};
  if (!ctx.categories.includes(b.category)) return { ok: false, field: 'category' };
  v.category = b.category;
  for (const [k, max] of [['title_ko', GUIDE_LIMITS.title], ['title_en', GUIDE_LIMITS.title], ['action_ko', GUIDE_LIMITS.action], ['action_en', GUIDE_LIMITS.action]]) {
    v[k] = text(b[k], max);
    if (!v[k]) return { ok: false, field: k };
  }
  // 보여주기 문장: 둘 다 쓰거나 둘 다 비운다
  const pko = typeof b.show_phrase_ko === 'string' ? b.show_phrase_ko.trim() : '';
  const pen = typeof b.show_phrase_en === 'string' ? b.show_phrase_en.trim() : '';
  if (pko || pen) {
    if (!pko || pko.length > GUIDE_LIMITS.phrase) return { ok: false, field: 'show_phrase_ko' };
    if (!pen || pen.length > GUIDE_LIMITS.phrase) return { ok: false, field: 'show_phrase_en' };
    v.show_phrase_ko = pko;
    v.show_phrase_en = pen;
  }
  if (!GUIDE_SCOPES.includes(b.scope)) return { ok: false, field: 'scope' };
  v.scope = b.scope;
  if (!validDate(b.reviewed_on)) return { ok: false, field: 'reviewed_on' };
  v.reviewed_on = b.reviewed_on;
  const src = list(b.source_ids);
  if (!src || src.length > GUIDE_LIMITS.sources || new Set(src).size !== src.length || src.some((id) => !ctx.sourceIds.has(id))) {
    return { ok: false, field: 'source_ids' };
  }
  v.source_ids = src;
  for (const name of LISTS) {
    const ko = list(b[name + '_ko']);
    const en = list(b[name + '_en']);
    if (!ko || ko.length > GUIDE_LIMITS.items || ko.some((s) => s.length > GUIDE_LIMITS.item)) return { ok: false, field: name + '_ko' };
    if (!en || en.length > GUIDE_LIMITS.items || en.some((s) => s.length > GUIDE_LIMITS.item)) return { ok: false, field: name + '_en' };
    if (ko.length !== en.length) return { ok: false, field: name + '_en' }; // 한 줄씩 짝을 맞춘다
    if (ko.length) { v[name + '_ko'] = ko; v[name + '_en'] = en; }
  }
  return { ok: true, value: v };
}

/** New guide id: custom.<time><random>, never the same as a seed id (those have no "custom." prefix). */
export function newGuideId(now = new Date(), rand = Math.random) {
  return 'custom.' + now.getTime().toString(36) + Math.floor(rand() * 36 ** 4).toString(36).padStart(4, '0');
}
export const isCustomId = (id) => typeof id === 'string' && /^custom\.[a-z0-9]{4,24}$/.test(id);

/** The guide as the app gets it: no Chinese fields (they described the old text). */
function edited(id, guide) {
  const g = { id };
  for (const [k, v] of Object.entries(guide)) if (!ZH_KEY.test(k) && k !== 'id') g[k] = v;
  return g;
}

/**
 * base: guides as /api/content returns them (flat, display order). edits: rows { id, deleted, guide }.
 * Returns the guides the app shows.
 */
export function applyGuideEdits(base, edits) {
  const byId = new Map(edits.map((e) => [e.id, e]));
  const out = [];
  for (const g of base) {
    const e = byId.get(g.id);
    if (!e) out.push(g);
    else if (!e.deleted && e.guide) out.push(edited(g.id, e.guide));
  }
  const seedIds = new Set(base.map((g) => g.id));
  for (const e of edits) if (!seedIds.has(e.id) && !e.deleted && e.guide) out.push(edited(e.id, e.guide));
  return out;
}

/**
 * For the admin list: every guide (deleted ones too) with status
 * seed | edited | added | deleted, and when it was changed.
 */
export function adminGuideList(base, edits) {
  const byId = new Map(edits.map((e) => [e.id, e]));
  const at = (e) => (e?.updated_at ? new Date(e.updated_at).toISOString() : null);
  const out = base.map((g) => {
    const e = byId.get(g.id);
    if (!e) return { ...g, status: 'seed', updatedAt: null };
    if (e.deleted) return { ...g, status: 'deleted', updatedAt: at(e) };
    return { ...edited(g.id, e.guide), status: 'edited', updatedAt: at(e) };
  });
  const seedIds = new Set(base.map((g) => g.id));
  for (const e of edits) {
    if (seedIds.has(e.id) || e.deleted || !e.guide) continue;
    out.push({ ...edited(e.id, e.guide), status: 'added', updatedAt: at(e) });
  }
  return out;
}
