import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUS_STOPS, CACHE_MS, createBusHandlers, parseArrivals, validateBusGroups } from '../lib/bus.js';

const readJson = (name) => JSON.parse(readFileSync(new URL(`../db/${name}`, import.meta.url), 'utf8'));
const groupsFile = readJson('bus_groups.json');

test('bus_groups.json: valid, covers both stops, linked guides exist in app_data.json', () => {
  const { groups, source } = validateBusGroups(groupsFile);
  assert.deepEqual(Object.keys(groups).sort(), BUS_STOPS.map((s) => s.key).sort());
  assert.match(source.url, /^https:\/\//);
  const guideIds = new Set(readJson('app_data.json').guides.map((g) => g.id));
  for (const list of Object.values(groups)) {
    for (const g of list) if (g.guide_id) assert.ok(guideIds.has(g.guide_id), `${g.id}: unknown guide ${g.guide_id}`);
  }
  assert.equal(groups.ars29307.find((g) => g.id === 'incheon_airport').guide_id, 'arrival.airport');
});

test('validateBusGroups rejects bad files', () => {
  const bad = (fix) => { const d = structuredClone(groupsFile); fix(d); return () => validateBusGroups(d); };
  assert.throws(bad((d) => { d.stops.nope = []; }), /unknown stop/);
  assert.throws(bad((d) => { d.stops.ars29307[0].routes = []; }), /routes/);
  assert.throws(bad((d) => { d.stops.ars29307[1].id = d.stops.ars29307[0].id; }), /duplicate/);
  assert.throws(bad((d) => { delete d.stops.ars29306[0].name_zh; }), /name_zh/);
  assert.throws(bad((d) => { d.reviewed_on = 'today'; }), /reviewed_on/);
  assert.throws(bad((d) => { d.source.url = 'http://x'; }), /https/);
});

// 실제 경기도 API v2 응답 모양 (2026-12-10 조회, 값 일부)
const sample = {
  response: {
    comMsgHeader: '',
    msgHeader: { queryTime: '2026-12-10 20:27:43.426', resultCode: 0, resultMessage: '정상적으로 처리되었습니다.' },
    msgBody: {
      busArrivalList: [
        { flag: 'PASS', routeName: 7000, routeTypeCd: 11, routeDestName: '사당역4번출구', predictTime1: '', predictTime2: '', locationNo1: '', remainSeatCnt1: '', lowPlate1: '' },
        { flag: 'PASS', routeName: 9, routeTypeCd: 13, routeDestName: '호매실버스충전소(종점)', predictTime1: 30, predictTime2: 58, locationNo1: 24, locationNo2: 42, remainSeatCnt1: -1, remainSeatCnt2: 0, lowPlate1: 1, lowPlate2: 0 },
        { flag: 'PASS', routeName: '5005', routeTypeCd: 11, routeDestName: '서울역버스환승센터', predictTime1: 4, predictTime2: '', locationNo1: 2, remainSeatCnt1: 12, lowPlate1: 0 },
      ],
    },
  },
};

test('parseArrivals: soonest first, blanks become null, -1 seats = unknown', () => {
  const a = parseArrivals(sample);
  assert.deepEqual(a.map((x) => x.route), ['5005', '9', '7000']);
  assert.deepEqual(a[0].first, { minutes: 4, stopsAway: 2, seats: 12, lowFloor: false });
  assert.equal(a[0].second, null);
  assert.equal(a[0].routeType_ko, '직행좌석');
  assert.deepEqual(a[1].first, { minutes: 30, stopsAway: 24, seats: null, lowFloor: true });
  assert.equal(a[1].second.seats, 0);
  assert.equal(a[2].first, null); // 운행 정보 없음
});

test('parseArrivals: resultCode 4 (no buses) is an empty list; other codes throw', () => {
  assert.deepEqual(parseArrivals({ response: { msgHeader: { resultCode: 4 } } }), []);
  assert.throws(() => parseArrivals({ response: { msgHeader: { resultCode: 23 } } }));
  assert.throws(() => parseArrivals({ OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: '30' } } }));
});

function setup({ stationId = 228000999, body = sample, ok = true } = {}) {
  const calls = [];
  let t = 1_000_000;
  const fetch = async (url) => {
    calls.push(url);
    return { ok, status: ok ? 200 : 500, json: async () => body };
  };
  const stops = BUS_STOPS.map((s, i) => ({ ...s, stationId: i === 0 ? stationId : null }));
  const h = createBusHandlers({ fetch, env: { BUS_API_KEY: 'k+ey/=' }, now: () => t, stops });
  return { h, calls, tick: (ms) => { t += ms; } };
}
const req = (q = '') => new Request(`http://localhost/api/bus${q}`);
const body = async (res) => JSON.parse(await res.text());

test('busArrivals: calls the API once per stop within the cache window, key URL-encoded', async () => {
  const { h, calls, tick } = setup();
  const res = await h.busArrivals(req());
  assert.equal(res.status, 200);
  const b = await body(res);
  assert.equal(b.stop, BUS_STOPS[0].key);
  assert.equal(b.arrivals[0].route, '5005');
  assert.equal('stationId' in b.stops[0], false); // 정류소ID·키는 응답에 넣지 않는다
  assert.ok(b.stops.every((s) => s.lat > 37 && s.lat < 38 && s.lng > 127 && s.lng < 128)); // 지도 핀 좌표
  assert.ok(b.groups.length > 0 && b.groups.every((g) => g.name_ko && Array.isArray(g.routes)));
  assert.equal(b.groupsSource.reviewed_on, groupsFile.reviewed_on);
  assert.match(calls[0], /serviceKey=k%2Bey%2F%3D&stationId=228000999&format=json/);
  await h.busArrivals(req());
  assert.equal(calls.length, 1);
  tick(CACHE_MS);
  await h.busArrivals(req());
  assert.equal(calls.length, 2);
});

test('busArrivals: unknown stop 400, stop without id 503, no key 503, upstream error 502', async () => {
  const { h } = setup();
  assert.equal((await h.busArrivals(req('?stop=nope'))).status, 400);
  const notReady = await h.busArrivals(req(`?stop=${BUS_STOPS[1].key}`));
  assert.equal(notReady.status, 503);
  assert.equal((await body(notReady)).error.code, 'stop_not_configured');
  const noKey = createBusHandlers({ fetch: async () => { throw new Error('no call'); }, env: {} });
  assert.equal((await body(await noKey.busArrivals(req()))).error.code, 'server_misconfigured');
  const down = setup({ ok: false }).h;
  assert.equal((await down.busArrivals(req())).status, 502);
});
