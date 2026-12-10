// 강남대역 버스 도착정보 (specs/006-bus-arrivals)
// - 전용 화면(data-screen="bus", #busBody): 방향, 즐겨찾기, 목적지 묶음, 그 밖의 노선(접힘), 번호 검색
// - 캠퍼스 탭 요약 카드(#busPanel): 가장 빨리 오는 3대 + 전체 보기
// 자동 갱신: 둘 중 하나가 화면에 보이고 창이 앞에 있을 때만 30초마다. 10분 동안 조작이 없으면 멈춘다.
// 구글 지도 길찾기(campus-map.js)와는 연결하지 않는다.

import { busSections, groupOf, soonest, toggleFav } from '../bus-view.js';
import { $, esc } from '../dom.js';
import { T, pick } from '../i18n.js';
import { onEnter } from '../nav.js';
import { S } from '../state.js';

const REFRESH_MS = 30_000;
const IDLE_MS = 10 * 60_000;

function readStore(key, fallback){
  try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}
function writeStore(key, value){
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장 못 하면 이번 방문에만 */ }
}

var B = {
  stop: readStore('busStop', null),   // 마지막으로 고른 방향 (FR-005)
  favs: readStore('busFavs', []),     // 즐겨찾기 노선 번호 (FR-015)
  data: null, error: null, loading: false, req: 0,
  loadedAt: 0, touchedAt: 0, paused: false, timer: null,
  query: '', othersOpen: false
};
if (!Array.isArray(B.favs)) B.favs = [];

// ----- 불러오기 -----

/** quiet: 자동 갱신 — "불러오는 중" 없이 이전 목록을 둔 채로 바꾼다 */
export async function loadBus(quiet){
  if (quiet && B.loading) return;
  var id = ++B.req, stop = B.stop;
  B.loading = true;
  if (!quiet) { B.error = null; paint(); }
  var data = B.data, error = null;
  try {
    var res = await fetch('/api/bus' + (stop ? '?stop=' + encodeURIComponent(stop) : ''));
    var body = await res.json();
    if (res.ok) data = body;
    else { error = body.error || {code: 'error'}; if (error.stops) data = {stops: error.stops}; }
  } catch (e) {
    error = {code: 'network'};
  }
  if (id !== B.req) return;  // 그사이 방향을 또 바꿨으면 늦게 온 응답은 버린다
  B.loading = false; B.loadedAt = Date.now(); B.error = error; B.data = data;
  if (data && data.stop && !B.stop) B.stop = data.stop;
  paint();
}

function visible(){
  if (document.visibilityState !== 'visible') return false;
  var a = $('#busBody'), b = $('#busPanel');
  return (S.screen === 'bus' && !!a) || (!!b && b.offsetParent !== null);
}

// 사용자가 무언가를 눌렀다: 자동 갱신을 다시 켠다 (FR-012)
function touch(){
  B.touchedAt = Date.now();
  if (B.paused) { B.paused = false; paint(); }
  if (!B.timer) {
    B.timer = setInterval(tick, 5_000);
    document.addEventListener('visibilitychange', tick);
  }
}

function tick(){
  if (!visible()) return;
  if (Date.now() - B.touchedAt > IDLE_MS) { if (!B.paused) { B.paused = true; paint(); } return; }
  if (Date.now() - B.loadedAt >= REFRESH_MS - 1_000) loadBus(true);  // FR-010, FR-011
}

function enter(){
  touch();
  if (!B.data && !B.error) loadBus();
  else if (Date.now() - B.loadedAt >= REFRESH_MS) loadBus(true);
  else paint();
}
/** main.js start() 에서 부른다 (nav.js ↔ 화면 모듈 순환 import 때문에 모듈 최상위에서 등록하지 않는다) */
export function initBus(){ onEnter.bus = enter; }

// ----- 공통 표시 -----

function mins(n){ return n <= 1 ? T('곧 도착', 'Arriving') : T(n + '분 후', 'in ' + n + ' min', n + '分钟后'); }
const two = (n) => String(n).padStart(2, '0');
function clock(iso){ var t = new Date(iso); return two(t.getHours()) + ':' + two(t.getMinutes()) + ':' + two(t.getSeconds()); }

function groupName(g){
  var own = pick(g, 'name');
  return own === g.name_ko ? esc(g.name_ko) : esc(own) + ' <span lang="ko">· ' + esc(g.name_ko) + '</span>';  // FR-023
}

function stopLabel(s){ return T(s.toward_ko, s.toward_en); }
function currentStop(){
  var stops = (B.data && B.data.stops) || [];
  return stops.find(function(s){ return s.key === B.stop; }) || stops[0] || null;
}

function errorText(){
  var code = B.error && B.error.code;
  if (code === 'stop_not_configured' || code === 'server_misconfigured') {
    return T('버스 도착 정보는 준비 중이에요. 지금은 지도 앱에서 \'강남대역\'을 검색해 확인하세요.', 'Bus arrival info is coming soon. For now, search \'강남대역\' in a map app.');
  }
  return T('지금은 버스 정보를 불러올 수 없어요. 잠시 후 다시 시도하세요.', 'Could not load bus info. Please try again shortly.');
}

// ----- 캠퍼스 탭 요약 카드 (FR-018) -----

export function busPanelHtml(){ return '<section class="card" id="busPanel"></section>'; }
// render() 는 모든 화면을 다시 그리므로, 캠퍼스 탭이 열려 있을 때만 불러온다
export function mountBus(){ if (S.screen === 'campus') enter(); else paintPanel(); }

function paintPanel(){
  var el = $('#busPanel'); if (!el) return;
  var d = B.data, st = currentStop();
  var h = '<div class="bus-head"><h2 class="sec">' + T('강남대역 버스', 'Buses at Kangnam Univ. Stn.') + '</h2>' +
    (st ? '<span class="muted small">' + esc(stopLabel(st)) + '</span>' : '') + '</div>';
  if (d && d.arrivals) {
    var top = soonest(d.arrivals, 3);
    h += top.length
      ? '<ul class="bus-mini">' + top.map(function(a){
          var g = groupOf(a.route, d.groups);
          return '<li><b>' + esc(a.route) + '</b><span class="bus-mini-to">' + (g ? groupName(g) : '<span lang="ko">' + esc(a.destination || '') + '</span>') + '</span>' +
            '<span class="bus-mini-t">' + mins(a.first.minutes) + '</span></li>';
        }).join('') + '</ul>'
      : '<p class="muted small" style="margin:0">' + T('지금 도착 예정인 버스가 없어요.', 'No buses are expected right now.') + '</p>';
  } else if (B.error) h += '<p class="muted small" style="margin:0">' + errorText() + '</p>';
  else h += '<p class="muted small" style="margin:0">' + T('불러오는 중…', 'Loading…') + '</p>';
  h += '<button type="button" class="btn sm" style="align-self:flex-start" data-act="open" data-screen-to="bus">' + T('전체 보기', 'See all') + '</button>';
  el.innerHTML = h;
}

// ----- 전용 화면 -----

function busLine(b){
  var bits = [mins(b.minutes)];
  if (b.stopsAway != null) bits.push(T(b.stopsAway + '정거장 전', b.stopsAway + ' stops away', '还有' + b.stopsAway + '站'));
  if (b.seats != null) bits.push(T('빈자리 ' + b.seats, b.seats + ' seats free', '空座' + b.seats));
  return bits.join(' · ') + (b.lowFloor ? ' <span class="chip">' + T('저상', 'Low floor') + '</span>' : '');
}

function row(a){
  var type = S.lang === 'en' ? a.routeType_en : a.routeType_ko;
  var fav = B.favs.indexOf(String(a.route)) !== -1;
  var h = '<li class="bus-row"><div class="bus-row-main"><div class="bus-route"><b>' + esc(a.route) + '</b>' + (type ? ' <span class="chip outline">' + esc(type) + '</span>' : '') +
    (a.destination ? '<span class="muted small" lang="ko"> → ' + esc(a.destination) + '</span>' : '') + '</div>';
  if (a.first) {
    h += '<div>' + busLine(a.first) + '</div>';
    if (a.second) h += '<div class="muted small">' + T('다음 버스 ', 'Next: ') + mins(a.second.minutes) + '</div>';
  } else {
    h += '<div class="muted small">' + T('도착 정보 없음 (운행 전이거나 끝났어요)', 'No arrival info (not running now)') + '</div>';
  }
  h += '</div><button type="button" class="iconbtn bus-fav" data-act="busfav" data-route="' + esc(a.route) + '" aria-pressed="' + String(fav) + '" aria-label="' +
    esc(T('즐겨찾기', 'Favorite') + ' ' + a.route) + '">' + (fav ? '★' : '☆') + '</button></li>';
  return h;
}

function sectionHtml(sec, groups){
  if (sec.kind === 'search') {
    return sec.items.length
      ? '<ul class="bus-list">' + sec.items.map(row).join('') + '</ul>'
      : '<p class="muted small" style="margin:0">' + T('이 정류소에 서는 노선 중 일치하는 번호가 없어요.', 'No route at this stop matches that number.') + '</p>';
  }
  if (sec.kind === 'others') {
    var open = B.othersOpen;
    return '<section class="bus-sec"><button type="button" class="bus-toggle" data-act="busothers" aria-expanded="' + String(open) + '">' +
      T('그 밖의 노선', 'Other routes') + ' (' + sec.items.length + ')<span aria-hidden="true">' + (open ? '▲' : '▼') + '</span></button>' +
      (open ? '<ul class="bus-list">' + sec.items.map(row).join('') + '</ul>' : '') + '</section>';
  }
  var title = sec.kind === 'fav' ? '★ ' + T('즐겨찾기', 'Favorites') : groupName(sec.group);
  var guide = sec.kind === 'group' && sec.group.guide_id
    ? '<button type="button" class="btn sm ghost" data-act="openguide" data-id="' + esc(sec.group.guide_id) + '">' + T('공항버스 안내 보기', 'Airport bus guide') + '</button>' : '';
  return '<section class="bus-sec"><h3 class="bus-sec-title">' + title + '</h3>' + guide + '<ul class="bus-list">' + sec.items.map(row).join('') + '</ul></section>';
}

/** 목록 부분만 다시 그린다 (검색 입력 중 커서가 튀지 않게) */
function paintList(){
  var el = $('#busList'); if (!el) return;
  var d = B.data;
  if (!d || !d.arrivals) { el.innerHTML = ''; return; }
  if (!d.arrivals.length) { el.innerHTML = '<p class="muted small" style="margin:0">' + T('지금 도착 예정인 버스가 없어요.', 'No buses are expected right now.') + '</p>'; return; }
  el.innerHTML = busSections(d.arrivals, d.groups, B.favs, B.query).map(function(s){ return sectionHtml(s, d.groups); }).join('');
}

function paintBody(){
  var el = $('#busBody'); if (!el || S.screen !== 'bus') return;
  var d = B.data, stops = (d && d.stops) || [], st = currentStop();
  var h = '';
  if (stops.length > 1) {
    h += '<div class="seg" role="group" aria-label="' + T('정류소 방향', 'Stop direction') + '">' + stops.map(function(s){
      return '<button type="button" data-act="busstop" data-stop="' + esc(s.key) + '" aria-pressed="' + String(st && s.key === st.key) + '">' + esc(stopLabel(s)) + '</button>';
    }).join('') + '</div>';
  }
  if (st) h += '<p class="muted small" style="margin:0"><span lang="ko">' + esc(st.name_ko) + '</span> · ' + T('정류소 번호 ', 'Stop no. ') + esc(st.ars) + '</p>';
  h += '<input id="busQ" class="input" type="search" inputmode="text" autocomplete="off" value="' + esc(B.query) + '" placeholder="' +
    esc(T('노선 번호 검색 (예: 5001)', 'Search route number (e.g. 5001)')) + '" aria-label="' + esc(T('노선 번호 검색', 'Search route number')) + '">';
  // 상태 안내만 화면 낭독기에 알린다 (목록은 30초마다 바뀌므로 읽지 않게) — FR-024
  h += '<div aria-live="polite">';
  if (B.loading && !(d && d.arrivals)) h += '<p class="muted small" style="margin:0">' + T('불러오는 중…', 'Loading…') + '</p>';
  else if (B.error && !(d && d.arrivals)) h += '<p class="muted small" style="margin:0">' + errorText() + '</p>';
  else if (B.error) h += '<p class="muted small" style="margin:0">' + T('최신 정보를 불러오지 못해 이전 정보를 보여주고 있어요.', 'Could not update. Showing the last info.') + '</p>';
  if (B.paused) h += '<p class="muted small" style="margin:0">' + T('자동 갱신이 멈췄어요. 새로고침을 누르세요.', 'Auto-update paused. Tap Refresh.') + '</p>';
  h += '</div>';
  h += '<div id="busList" class="bus-body"></div>';
  if (d && d.arrivals) {
    var src = d.groupsSource;
    h += '<p class="srcnote" style="margin:0">' + T('기준 ', 'As of ') + clock(d.updatedAt) + ' · ' +
      (B.paused ? T('자동 갱신 멈춤', 'Auto-update paused') : T('30초마다 자동 갱신', 'Updates every 30 s')) + ' · ' +
      T('출처: 경기도 버스정보', 'Source: Gyeonggi Bus Info') +
      (src ? ' · ' + T('목적지 묶음: ', 'Destination groups: ') + '<a href="' + esc(src.url) + '" target="_blank" rel="noopener">' + esc(pick(src, 'title')) + '</a> (' + esc(src.reviewed_on) + ')' : '') + '</p>';
  }
  h += '<button type="button" class="btn sm ghost" style="align-self:flex-start" data-act="busrefresh"' + (B.loading ? ' disabled' : '') + '>' + T('새로고침', 'Refresh') + '</button>';
  // 검색칸에 포커스가 있으면 그대로 두고 목록만 바꾼다
  var q = document.activeElement && document.activeElement.id === 'busQ';
  if (q && $('#busList')) { paintList(); return; }
  el.innerHTML = h;
  paintList();
}

function paint(){ paintPanel(); paintBody(); }

/** render() 가 화면 전체를 다시 그릴 때 */
export function renderBus(){ paintBody(); }

/** 검색 입력 (main.js 의 input 이벤트) */
export function onBusQuery(value){ B.query = value; touch(); paintList(); }

export const busActions = {
  busstop: function(el){
    touch();
    if (el.dataset.stop === (currentStop() || {}).key) return;
    B.stop = el.dataset.stop; writeStore('busStop', B.stop);
    B.data = B.data && {stops: B.data.stops}; B.othersOpen = false;
    loadBus();
  },
  busrefresh: function(){ touch(); loadBus(); },
  busfav: function(el){
    touch();
    B.favs = toggleFav(B.favs, el.dataset.route); writeStore('busFavs', B.favs);
    paintList(); paintPanel();
  },
  busothers: function(){ touch(); B.othersOpen = !B.othersOpen; paintList(); }
};
