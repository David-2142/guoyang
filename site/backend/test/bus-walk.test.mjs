import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWalk, straightMeters, straightWalk, walkUrl } from '../../frontend/js/bus-walk.js';

const stop = { lat: 37.2712667, lng: 127.1255 };
const campus = { lat: 37.2750178, lng: 127.130102 };

test('walkUrl: lng,lat order, foot profile, geojson', () => {
  assert.equal(walkUrl(campus, stop),
    'https://routing.openstreetmap.de/routed-foot/route/v1/foot/127.130102,37.275018;127.125500,37.271267?overview=full&geometries=geojson');
});

test('parseWalk: OSRM route → lat,lng path, rounded meters and minutes', () => {
  // 2026-12-10 실제 응답 모양 (좌표 일부)
  const body = { code: 'Ok', routes: [{ distance: 727.4, duration: 582.3, geometry: { type: 'LineString', coordinates: [[127.130102, 37.275018], [127.1281, 37.2731], [127.1255, 37.271267]] } }] };
  const w = parseWalk(body);
  assert.deepEqual(w.path[0], [37.275018, 127.130102]);
  assert.equal(w.meters, 727);
  assert.equal(w.minutes, 10);
  assert.equal(w.straight, false);
  assert.equal(parseWalk({ code: 'Ok', routes: [{ distance: 0, duration: 5, geometry: { coordinates: [[1, 2], [1, 2]] } }] }).minutes, 1);
});

test('parseWalk: errors and odd shapes → null', () => {
  assert.equal(parseWalk({ code: 'NoRoute', routes: [] }), null);
  assert.equal(parseWalk({ code: 'Ok', routes: [{ distance: 1, duration: 1, geometry: { coordinates: [[1, 2]] } }] }), null);
  assert.equal(parseWalk(null), null);
});

test('straight-line fallback', () => {
  const m = straightMeters(campus, stop);
  assert.ok(m > 550 && m < 650, `got ${m}`); // 약 0.6km
  const w = straightWalk(campus, stop);
  assert.equal(w.straight, true);
  assert.equal(w.path.length, 2);
  assert.equal(w.minutes, Math.round(m / 70));
});
