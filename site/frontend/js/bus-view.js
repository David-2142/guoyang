// 버스 화면의 순수 로직 (DOM 없음 — 서버 테스트에서 import 한다)
// 도착 목록 + 목적지 묶음 + 즐겨찾기 + 검색어 → 화면에 보일 구역들

/** 곧 오는 순. 도착 정보가 없는 노선은 뒤로, 같으면 노선 번호 순 */
export function sortArrivals(list){
  return list.slice().sort(function(a, b){
    var x = a.first ? a.first.minutes : Infinity, y = b.first ? b.first.minutes : Infinity;
    return x - y || String(a.route).localeCompare(String(b.route), 'ko', {numeric: true});
  });
}

/** 노선 번호 검색: 공백 무시, 대소문자 무시, 부분 일치 */
export function matchRoute(route, query){
  var q = String(query || '').replace(/\s+/g, '').toLowerCase();
  return !q || String(route).toLowerCase().indexOf(q) !== -1;
}

/**
 * 구역 목록. 검색어가 있으면 [{kind:'search', items}] 하나만.
 * 없으면 즐겨찾기 → 목적지 묶음(파일 순서) → 그 밖의 노선. 노선이 없는 구역은 뺀다.
 * 한 노선이 여러 묶음에 있으면 모두에 나온다. 즐겨찾기한 노선도 원래 묶음에 그대로 나온다.
 */
export function busSections(arrivals, groups, favs, query){
  arrivals = arrivals || []; groups = groups || []; favs = favs || [];
  if (String(query || '').trim()) {
    return [{kind: 'search', items: sortArrivals(arrivals.filter(function(a){ return matchRoute(a.route, query); }))}];
  }
  var out = [];
  var fav = sortArrivals(arrivals.filter(function(a){ return favs.indexOf(String(a.route)) !== -1; }));
  if (fav.length) out.push({kind: 'fav', items: fav});
  var grouped = {};
  groups.forEach(function(g){
    var items = sortArrivals(arrivals.filter(function(a){ return g.routes.indexOf(String(a.route)) !== -1; }));
    items.forEach(function(a){ grouped[a.route] = true; });
    if (items.length) out.push({kind: 'group', group: g, items: items});
  });
  var others = sortArrivals(arrivals.filter(function(a){ return !grouped[a.route]; }));
  if (others.length) out.push({kind: 'others', items: others});
  return out;
}

/** 노선이 처음 속한 묶음 (요약 카드에 목적지 이름으로 쓴다) */
export function groupOf(route, groups){
  route = String(route);
  for (var i = 0; i < (groups || []).length; i++) if (groups[i].routes.indexOf(route) !== -1) return groups[i];
  return null;
}

/** 요약 카드: 도착 정보가 있는 노선 중 가장 빨리 오는 n대 */
export function soonest(arrivals, n){
  return sortArrivals((arrivals || []).filter(function(a){ return a.first; })).slice(0, n || 3);
}

/** 즐겨찾기 켜기/끄기 → 새 목록 */
export function toggleFav(favs, route){
  route = String(route);
  return favs.indexOf(route) === -1 ? favs.concat([route]) : favs.filter(function(r){ return r !== route; });
}
