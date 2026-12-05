// Server-built OpenAI recognition request and result cleanup (FR-004, FR-005, research R3).
// Same rules as the Flutter app's recognition_parser.dart (feature 001).

export const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
export const MODEL = 'gpt-4.1-mini';
export const TIMEOUT_MS = 15000;
const MAX_CANDIDATES = 3;

export class UpstreamError extends Error {
  /** kind: 'timeout' | 'error' */
  constructor(kind, detail) {
    super(`upstream ${kind}${detail ? `: ${detail}` : ''}`);
    this.kind = kind;
  }
}

export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'brand', 'candidates', 'dishNameEn', 'menuLines'],
  properties: {
    kind: { type: 'string', enum: ['single', 'menu', 'unsupported_food', 'not_food', 'unreadable'] },
    brand: { type: ['string', 'null'] },
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['itemId', 'confidence'],
        properties: { itemId: { type: 'string' }, confidence: { type: 'number' } },
      },
    },
    dishNameEn: { type: ['string', 'null'] },
    menuLines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['textKo', 'nameEn', 'itemId', 'priceKrw', 'unitMatches'],
        properties: {
          textKo: { type: 'string' },
          nameEn: { type: 'string' },
          itemId: { type: ['string', 'null'] },
          priceKrw: { type: ['integer', 'null'] },
          unitMatches: { type: 'boolean' },
        },
      },
    },
  },
};

export function buildSystemPrompt(items, brands = []) {
  const list = items.map((i) => `- ${i.id}: ${i.nameEn} / ${i.nameKo} (price unit: ${i.unitEn})`).join('\n');
  const brandList = brands.length
    ? brands.map((b) => `- ${b.id}: ${b.nameEn} / ${b.nameKo} (${b.kind})`).join('\n')
    : '(none)';
  return `You identify Korean food in photos for a price-check app used by visitors to Korea.
Supported items (use these ids only):
${list}

Franchise brands (use these ids only):
${brandList}
Set "brand" to one of these ids only when that brand's name or logo is clearly visible in the photo (cup, packaging, receipt, menu board header, store sign). Otherwise set "brand" to null. Never guess a brand from how the food or drink looks.

Decide the kind:
- "single": the photo shows one main dish or drink. Put up to 3 likely supported items in "candidates" with confidence 0-1. If it is food but none of the supported items, use "unsupported_food" instead.
- "menu": the photo is a menu board or price list with several dishes. Fill "menuLines" with every dish you can read: "textKo" as written, "nameEn" an English name, "itemId" the matching supported id or null, "priceKrw" the price in won as an integer or null if unreadable, and "unitMatches" false when the listed portion clearly differs from the supported price unit (e.g. 2 servings, a set, half chicken), otherwise true.
- "unsupported_food": food that is not in the supported list. Put its English name in "dishNameEn".
- "not_food": the main subject is not food or drink.
- "unreadable": too dark, blurry, or nothing recognizable.
Use empty arrays and null for fields that do not apply. Never guess prices that are not visible.`;
}

export function buildRequestBody(items, imageBase64, brands = []) {
  return {
    model: MODEL,
    temperature: 0,
    messages: [
      { role: 'system', content: buildSystemPrompt(items, brands) },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Identify the food or read the menu in this photo.' },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
        ],
      },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'recognition', strict: true, schema: RESPONSE_SCHEMA },
    },
  };
}

const nonEmpty = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Cleans the model's JSON (001 contracts "app-side checks"). Throws on bad shape.
 * Returns { kind: 'single'|'menu'|'unsupported'|'not_food'|'unreadable', ... }.
 */
export function normalizeResult(raw, supportedIds, brandIds = []) {
  const ids = supportedIds instanceof Set ? supportedIds : new Set(supportedIds);
  const brands = brandIds instanceof Set ? brandIds : new Set(brandIds);
  if (!raw || typeof raw !== 'object') throw new Error('not an object');
  const dishNameEn = nonEmpty(raw.dishNameEn);
  // Unknown or missing brand ids become null: the app then shows brand price ranges without judging.
  const brand = typeof raw.brand === 'string' && brands.has(raw.brand) ? raw.brand : null;
  switch (raw.kind) {
    case 'single': {
      if (!Array.isArray(raw.candidates)) throw new Error('candidates missing');
      const best = new Map();
      for (const c of raw.candidates) {
        const conf = Number(c?.confidence);
        if (!ids.has(c?.itemId) || Number.isNaN(conf)) continue;
        const v = Math.min(1, Math.max(0, conf));
        if (!best.has(c.itemId) || v > best.get(c.itemId)) best.set(c.itemId, v);
      }
      const candidates = [...best.entries()]
        .map(([itemId, confidence]) => ({ itemId, confidence }))
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, MAX_CANDIDATES);
      return candidates.length ? { kind: 'single', candidates, brand } : { kind: 'unsupported', dishNameEn };
    }
    case 'menu': {
      if (!Array.isArray(raw.menuLines)) throw new Error('menuLines missing');
      const lines = raw.menuLines.map((l) => {
        if (typeof l?.textKo !== 'string' || typeof l?.nameEn !== 'string' || typeof l?.unitMatches !== 'boolean') {
          throw new Error('bad menu line');
        }
        const price = typeof l.priceKrw === 'number' && l.priceKrw > 0 ? Math.round(l.priceKrw) : null;
        return {
          textKo: l.textKo,
          nameEn: l.nameEn,
          itemId: ids.has(l.itemId) ? l.itemId : null,
          priceKrw: price,
          unitMatches: l.unitMatches,
        };
      });
      return { kind: 'menu', lines, brand };
    }
    case 'unsupported_food':
      return { kind: 'unsupported', dishNameEn };
    case 'not_food':
      return { kind: 'not_food' };
    case 'unreadable':
      return { kind: 'unreadable' };
    default:
      throw new Error(`unknown kind: ${raw.kind}`);
  }
}

/** Calls OpenAI and returns a normalized result. Throws UpstreamError. */
export async function recognizeImage({ fetch, apiKey, items, brands = [], imageBase64, timeoutMs = TIMEOUT_MS }) {
  const signal = AbortSignal.timeout(timeoutMs);
  let content;
  try {
    const res = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildRequestBody(items, imageBase64, brands)),
      signal,
    });
    if (!res.ok) throw new UpstreamError('error', `HTTP ${res.status}`);
    const data = await res.json();
    content = data?.choices?.[0]?.message?.content;
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    if (signal.aborted || e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new UpstreamError('timeout');
    throw new UpstreamError('error', e?.name);
  }
  if (typeof content !== 'string') throw new UpstreamError('error', 'no content');
  try {
    return normalizeResult(JSON.parse(content), items.map((i) => i.id), brands.map((b) => b.id));
  } catch (e) {
    throw new UpstreamError('error', `bad result: ${e.message}`);
  }
}
