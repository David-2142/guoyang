// 내 위치 → 정류소 걷는 길 (DOM 없음 — 서버 테스트에서 import 한다)
// 경로: 오픈스트리트맵 도보 경로 서버(FOSSGIS routed-foot, OSRM). 실패하면 직선거리로 대신한다.

export const WALK_ROUTER = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/';
// 경로 서버가 실패했을 때 직선거리로 시간을 어림한다 (분당 약 70m, 신호·우회 감안해 느리게)
const FALLBACK_M_PER_MIN = 70;
// 이보다 멀면 "걸어가기엔 멀어요" (2km)
export const FAR_METERS = 2000;

/** OSRM 주소: 좌표는 경도,위도 순서 */
export function walkUrl(from, to){
  var f = Number(from.lng).toFixed(6) + ',' + Number(from.lat).toFixed(6);
  var t = Number(to.lng).toFixed(6) + ',' + Number(to.lat).toFixed(6);
  return WALK_ROUTER + f + ';' + t + '?overview=full&geometries=geojson';
}

/** OSRM 응답 → { path: [[lat,lng]…], meters, minutes, straight:false } / 못 쓰는 응답이면 null */
export function parseWalk(body){
  var r = body && body.code === 'Ok' && body.routes && body.routes[0];
  if (!r || !r.geometry || !Array.isArray(r.geometry.coordinates) || r.geometry.coordinates.length < 2) return null;
  if (!(r.distance >= 0) || !(r.duration >= 0)) return null;
  return {
    path: r.geometry.coordinates.map(function(c){ return [c[1], c[0]]; }),
    meters: Math.round(r.distance),
    minutes: Math.max(1, Math.round(r.duration / 60)),
    straight: false
  };
}

/** 두 좌표 사이 직선거리 (m, 하버사인) */
export function straightMeters(a, b){
  var R = 6371000, rad = Math.PI / 180;
  var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.asin(Math.sqrt(s)));
}

/** 경로 서버를 못 쓸 때: 직선 한 줄과 어림 시간 */
export function straightWalk(from, to){
  var m = straightMeters(from, to);
  return { path: [[from.lat, from.lng], [to.lat, to.lng]], meters: m, minutes: Math.max(1, Math.round(m / FALLBACK_M_PER_MIN)), straight: true };
}
