// DB 스키마를 만들고 출처(price_sources)와 메뉴 시세(items.json)를 upsert 한다. 여러 번 실행해도 안전하다.
// items.json 에서 빠진 메뉴는 제보가 없을 때만 지운다.
// 생활 가이드 콘텐츠(app_data.json, slang_words.json)는 테이블을 시드와 똑같이 맞춘다 (lib/app-content.js).
// 사용: site/.env 에 DATABASE_URL 을 넣고 npm run db:setup
//       로컬 DB(npm run db:local)든 Neon 이든 같은 명령으로 동작한다.

import { existsSync, readFileSync } from 'node:fs';
import { getSql, isLocalUrl } from '../lib/db.js';
import { ENV_PATH, loadDotEnv } from '../lib/env.js';
import { brandRowsFromSeed, itemRowsFromSeed, sourceRowsFromSeed } from '../lib/items.js';
import { appContentFromSeed, syncAppContent } from '../lib/app-content.js';

loadDotEnv();
const url = process.env.DATABASE_URL;
if (!url) {
  console.error(`DATABASE_URL is not set. Put it in ${ENV_PATH}.`);
  process.exit(1);
}
const sql = getSql(process.env);
console.log(`target: ${isLocalUrl(url) ? 'local PostgreSQL' : 'Neon'}`);

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')
  .replace(/--.*$/gm, '')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
for (const statement of schema) {
  await sql.query(statement);
}
console.log(`schema: ${schema.length} statements applied`);

const seed = JSON.parse(readFileSync(new URL('./items.json', import.meta.url), 'utf8'));

for (const s of sourceRowsFromSeed(seed)) {
  await sql`
    INSERT INTO price_sources (id, title, title_en, url, as_of, note)
    VALUES (${s.id}, ${s.title}, ${s.title_en}, ${s.url}, ${s.as_of}, ${s.note})
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, title_en = EXCLUDED.title_en,
      url = EXCLUDED.url, as_of = EXCLUDED.as_of, note = EXCLUDED.note`;
}

const brandRows = brandRowsFromSeed(seed);
for (const b of brandRows) {
  await sql`
    INSERT INTO brands (id, name_ko, name_en, kind, price_type, url, source_type, as_of, note)
    VALUES (${b.id}, ${b.name_ko}, ${b.name_en}, ${b.kind}, ${b.price_type}, ${b.url}, ${b.source_type}, ${b.as_of}, ${b.note})
    ON CONFLICT (id) DO UPDATE SET name_ko = EXCLUDED.name_ko, name_en = EXCLUDED.name_en, kind = EXCLUDED.kind,
      price_type = EXCLUDED.price_type,
      url = EXCLUDED.url, source_type = EXCLUDED.source_type, as_of = EXCLUDED.as_of, note = EXCLUDED.note`;
}
const removedBrands = await sql`DELETE FROM brands WHERE id <> ALL(${brandRows.map((b) => b.id)}) RETURNING id`;
console.log(`brands: ${brandRows.length} upserted, ${removedBrands.length} removed`);

const rows = itemRowsFromSeed(seed);
for (const r of rows) {
  await sql`
    INSERT INTO items (id, name_en, name_ko, category, unit_en, unit_ko, ref_min, ref_max, comparable, franchise,
                       official, local_samples, brand_prices, retrieved_on)
    VALUES (${r.id}, ${r.name_en}, ${r.name_ko}, ${r.category}, ${r.unit_en}, ${r.unit_ko},
            ${r.ref_min}, ${r.ref_max}, ${r.comparable}, ${r.franchise},
            ${r.official ? JSON.stringify(r.official) : null}::jsonb, ${JSON.stringify(r.local_samples)}::jsonb,
            ${JSON.stringify(r.brand_prices)}::jsonb, ${r.retrieved_on})
    ON CONFLICT (id) DO UPDATE SET
      name_en = EXCLUDED.name_en, name_ko = EXCLUDED.name_ko, category = EXCLUDED.category,
      unit_en = EXCLUDED.unit_en, unit_ko = EXCLUDED.unit_ko, ref_min = EXCLUDED.ref_min,
      ref_max = EXCLUDED.ref_max, comparable = EXCLUDED.comparable, franchise = EXCLUDED.franchise,
      official = EXCLUDED.official,
      local_samples = EXCLUDED.local_samples, brand_prices = EXCLUDED.brand_prices,
      retrieved_on = EXCLUDED.retrieved_on`;
}

const ids = rows.map((r) => r.id);
const removed = await sql`
  DELETE FROM items WHERE id <> ALL(${ids})
    AND NOT EXISTS (SELECT 1 FROM price_reports p WHERE p.item_id = items.id)
  RETURNING id`;
const [{ count }] = await sql`SELECT count(*)::int AS count FROM items`;
console.log(`items: ${rows.length} upserted, ${removed.length} removed, ${count} in table`);

const readJson = (name) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'));
// 중국어 번역(선택): 파일이 없으면 중국어 없이 반영한다
const zh = existsSync(new URL('./translations_zh.json', import.meta.url)) ? readJson('translations_zh.json') : null;
const content = appContentFromSeed(readJson('app_data.json'), readJson('slang_words.json'), zh);
for (const [table, c] of Object.entries(await syncAppContent(sql, content))) {
  console.log(`${table}: ${c.upserted} upserted, ${c.removed} removed`);
}

await sql.end?.();
