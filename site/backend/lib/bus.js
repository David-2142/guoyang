// 강남대역 버스 도착 정보: 경기도_버스도착정보 조회 (공공데이터포털 15080346) v2.
// GET /api/bus?stop=<key> — 서버가 BUS_API_KEY 로 호출해서 필요한 값만 돌려준다 (키는 브라우저에 보내지 않는다).
// 정해 둔 정류소만 조회한다: 아무 정류소나 대신 불러 주는 프록시가 되지 않도록.

import { readFileSync } from 'node:fs';
import { fail, json } from './http.js';

const ARRIVAL_URL = 'https://apis.data.go.kr/6410000/busarrivalservice/v2/getBusArrivalListv2';
const TIMEOUT_MS = 8_000;
// 같은 정류소는 이 시간 안에 다시 부르지 않는다 (API 하루 호출 한도 절약). 도착 예정 시간은 분 단위라 충분하다.
export const CACHE_MS = 20_000;

// 강남대역.강남대입구 정류소 두 곳 (ARS 번호로 구분). stationId 는 GBIS 정류소ID (9자리),
// 경기도_정류소 조회 API(15080666)에서 '강남대역'으로 확인 (2026-12-10).
// stationId 가 null 이면 조회하지 않고 stop_not_configured 를 돌려준다.
// 방향 이름은 그날 도착 목록의 행선지로 정했다 (29307: 서울역·수원역 등, 29306: 명지대·남동차고지 등).
// lat/lng 는 같은 정류소 조회 결과의 y/x (WGS84). 지도 핀에 쓴다.
export const BUS_STOPS = [
  { key: 'ars29307', stationId: 228000684, ars: '29307', name_ko: '강남대역.강남대입구', toward_ko: '서울·수원 방면', toward_en: 'Toward Seoul / Suwon', lat: 37.2712667, lng: 127.1255 },
  { key: 'ars29306', stationId: 228000694, ars: '29306', name_ko: '강남대역.강남대입구', toward_ko: '용인 시내·명지대 방면', toward_en: 'Toward central Yongin / Myongji Univ.', lat: 37.2706833, lng: 127.1256167 },
];

/**
 * 목적지 묶음 파일(db/bus_groups.json) 검증. 틀리면 throw.
 * 반환: { stopKey: [{ id, name_ko, name_en, name_zh, routes, guide_id }] }, source, reviewed_on
 */
export function validateBusGroups(data, stops = BUS_STOPS) {
  const bad = (msg) => { throw new Error(`bus_groups: ${msg}`); };
  const text = (v) => typeof v === 'string' && v.trim().length > 0;
  if (!data || typeof data !== 'object') bad('not an object');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.reviewed_on ?? '')) bad('reviewed_on must be YYYY-MM-DD');
  const s = data.source;
  if (!s || !text(s.title) || !text(s.title_en) || !/^https:\/\//.test(s.url ?? '')) bad('source needs title, title_en and an https url');
  const keys = new Set(stops.map((x) => x.key));
  const out = {};
  for (const [key, groups] of Object.entries(data.stops ?? {})) {
    if (!keys.has(key)) bad(`unknown stop ${key}`);
    if (!Array.isArray(groups)) bad(`${key} must be a list`);
    const ids = new Set();
    out[key] = groups.map((g, i) => {
      const where = `${key}[${i}]`;
      for (const f of ['id', 'name_ko', 'name_en', 'name_zh']) if (!text(g[f])) bad(`${where}.${f} missing`);
      if (ids.has(g.id)) bad(`${where} duplicate id ${g.id}`);
      ids.add(g.id);
      if (!Array.isArray(g.routes) || !g.routes.length || !g.routes.every(text)) bad(`${where}.routes must be route names`);
      if (g.guide_id !== undefined && !text(g.guide_id)) bad(`${where}.guide_id must be text`);
      return { id: g.id, name_ko: g.name_ko, name_en: g.name_en, name_zh: g.name_zh, routes: g.routes.map(String), guide_id: g.guide_id ?? null };
    });
  }
  return { groups: out, source: { ...s, reviewed_on: data.reviewed_on } };
}

let fileGroups = null;
function loadGroupsFile() {
  if (!fileGroups) fileGroups = validateBusGroups(JSON.parse(readFileSync(new URL('../db/bus_groups.json', import.meta.url), 'utf8')));
  return fileGroups;
}

// routeTypeCd (경기도 노선 유형)
const ROUTE_TYPES = {
  11: { ko: '직행좌석', en: 'Express seat' },
  12: { ko: '좌석', en: 'Seat' },
  13: { ko: '일반', en: 'Local' },
  14: { ko: '광역급행', en: 'Metropolitan express' },
  15: { ko: '따복', en: 'Ttabok' },
  16: { ko: '경기순환', en: 'Gyeonggi circular' },
  21: { ko: '직행좌석(농어촌)', en: 'Express seat (rural)' },
  22: { ko: '좌석(농어촌)', en: 'Seat (rural)' },
  23: { ko: '일반(농어촌)', en: 'Local (rural)' },
  30: { ko: '마을', en: 'Village' },
  41: { ko: '고속(시외)', en: 'Intercity express' },
  42: { ko: '좌석(시외)', en: 'Intercity seat' },
  43: { ko: '일반(시외)', en: 'Intercity local' },
  51: { ko: '리무진(공항)', en: 'Airport limousine' },
  52: { ko: '좌석(공항)', en: 'Airport seat' },
  53: { ko: '일반(공항)', en: 'Airport local' },
};

// API 는 값이 없을 때 빈 문자열을 준다
const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

function bus(a, n) {
  const minutes = num(a[`predictTime${n}`]);
  if (minutes === null) return null;
  const seats = num(a[`remainSeatCnt${n}`]);
  return {
    minutes,
    stopsAway: num(a[`locationNo${n}`]),
    seats: seats === null || seats < 0 ? null : seats, // -1 = 정보 없음
    lowFloor: num(a[`lowPlate${n}`]) === 1,
  };
}

/** 경기도 API 응답 → 앱에 보낼 도착 목록 (곧 오는 순서) */
export function parseArrivals(body) {
  const header = body?.response?.msgHeader;
  if (!header) throw new Error('unexpected response');
  // resultCode 4 = 결과 없음 (운행 중인 버스가 없을 때)
  if (header.resultCode === 4) return [];
  if (header.resultCode !== 0) throw new Error(`resultCode ${header.resultCode}`);
  let list = body.response.msgBody?.busArrivalList ?? [];
  if (!Array.isArray(list)) list = [list];
  return list
    .map((a) => {
      const type = ROUTE_TYPES[a.routeTypeCd];
      return {
        route: String(a.routeName),
        routeType_ko: type?.ko ?? null,
        routeType_en: type?.en ?? null,
        destination: a.routeDestName || null,
        first: bus(a, 1),
        second: bus(a, 2),
      };
    })
    .sort((x, y) => (x.first?.minutes ?? Infinity) - (y.first?.minutes ?? Infinity) || x.route.localeCompare(y.route, 'ko', { numeric: true }));
}

/** deps: { fetch, env, now(), stops, groups } — groups: validateBusGroups() 결과 (기본: db/bus_groups.json) */
export function createBusHandlers({ fetch, env, now = () => Date.now(), stops: STOPS = BUS_STOPS, groups: GROUPS }) {
  const groupData = () => GROUPS ?? loadGroupsFile();
  const cache = new Map(); // stationId → { at, arrivals }

  async function load(stationId) {
    const hit = cache.get(stationId);
    if (hit && now() - hit.at < CACHE_MS) return hit;
    const url = `${ARRIVAL_URL}?serviceKey=${encodeURIComponent(env.BUS_API_KEY)}&stationId=${stationId}&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const entry = { at: now(), arrivals: parseArrivals(await res.json()) };
    cache.set(stationId, entry);
    return entry;
  }

  async function busArrivals(request) {
    const key = new URL(request.url).searchParams.get('stop') || STOPS[0].key;
    const stop = STOPS.find((s) => s.key === key);
    if (!stop) return fail(400, 'bad_request', 'Unknown stop.');
    const stops = STOPS.map(({ stationId, ...s }) => ({ ...s, ready: stationId !== null }));
    if (!env.BUS_API_KEY) return fail(503, 'server_misconfigured', 'Bus arrival info is not set up yet.');
    if (stop.stationId === null) return fail(503, 'stop_not_configured', 'This bus stop is not set up yet.', { stops });
    try {
      const { at, arrivals } = await load(stop.stationId);
      const g = groupData();
      return json(
        200,
        { stop: key, stops, updatedAt: new Date(at).toISOString(), arrivals, groups: g.groups[key] ?? [], groupsSource: g.source },
        { 'Cache-Control': `public, s-maxage=${CACHE_MS / 1000}, stale-while-revalidate=30` },
      );
    } catch {
      return fail(502, 'upstream_error', 'Could not get bus arrival info right now.');
    }
  }

  return { busArrivals };
}
