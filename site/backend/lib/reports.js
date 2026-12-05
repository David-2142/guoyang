// Student price reports: validation and summaries (FR-010, FR-011).

export const REPORT_RULES = {
  minPrice: 100,
  maxPrice: 500000,
  maxShop: 40,
  maxArea: 20,
  windowDays: 90,
  minForStats: 3,
};

const ID_RE = /^[a-z0-9_]{1,40}$/;

function optionalText(value, max, label) {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, message: `${label} must be text.` };
  const t = value.trim();
  if (!t) return { ok: true, value: null };
  if ([...t].length > max) return { ok: false, message: `${label} must be ${max} characters or fewer.` };
  return { ok: true, value: t };
}

/** Validates a report body. Returns { ok: true, value } or { ok: false, message }. */
export function validateReport(body) {
  const { itemId, priceKrw } = body || {};
  if (typeof itemId !== 'string' || !ID_RE.test(itemId)) return { ok: false, message: 'itemId is required.' };
  if (!Number.isInteger(priceKrw) || priceKrw < REPORT_RULES.minPrice || priceKrw > REPORT_RULES.maxPrice) {
    return {
      ok: false,
      message: `priceKrw must be a whole number between ${REPORT_RULES.minPrice} and ${REPORT_RULES.maxPrice}.`,
    };
  }
  const shop = optionalText(body.shopName, REPORT_RULES.maxShop, 'shopName');
  if (!shop.ok) return shop;
  const area = optionalText(body.area, REPORT_RULES.maxArea, 'area');
  if (!area.ok) return area;
  return { ok: true, value: { itemId, priceKrw, shopName: shop.value, area: area.value } };
}

/** Public summary: counts always; median/min/max only from 3 reports (FR-011). */
export function summarizeReports(row) {
  const count = Number(row?.count || 0);
  if (count < REPORT_RULES.minForStats) return { count };
  return { count, median: Number(row.median), min: Number(row.min), max: Number(row.max) };
}

export async function insertReport(sql, report, codeHash) {
  await sql`
    INSERT INTO price_reports (item_id, price_krw, shop_name, area, code_hash)
    VALUES (${report.itemId}, ${report.priceKrw}, ${report.shopName}, ${report.area}, ${codeHash})`;
}

export async function loadReportSummary(sql, itemId) {
  const rows = await sql`
    SELECT count(*)::int AS count,
           round(percentile_cont(0.5) WITHIN GROUP (ORDER BY price_krw))::int AS median,
           min(price_krw) AS min, max(price_krw) AS max
    FROM price_reports
    WHERE item_id = ${itemId} AND created_at > now() - interval '90 days'`;
  return summarizeReports(rows[0]);
}
