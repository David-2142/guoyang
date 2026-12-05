/* 지도·길찾기 (구글 지도 임베드)
   지도 자리에 구글 지도를 iframe 으로 띄운다. API 키가 필요 없다.
   - 기본: 출발지(강남대 주소) 위치
   - 장소 검색: "검색어 near 출발지" 를 지도에 띄운다 (가까운 곳 하나를 표시)
   - 길찾기: 출발 → 도착 대중교통 경로를 지도에 띄우고, 자세한 안내는 구글 지도에서 열게 한다
   구글 지도는 한국에서 도보·자동차 길찾기를 제공하지 않아서 대중교통만 쓴다.
   장소 위치는 좌표 대신 주소·이름 문자열로 넘긴다 (내 위치만 "위도,경도"). */

import { CONTACTS } from '../content.js';
import { $, esc, toast } from '../dom.js';
import { T } from '../i18n.js';
import { go } from '../nav.js';
import { S } from '../state.js';

export const M = {origin: null, dest: null, query: '', searched: '', route: false, src: ''};
const QUICK_PLACES = [['약국', 'Pharmacy'], ['편의점', 'Convenience store'], ['은행', 'Bank'], ['병원', 'Hospital'], ['마트', 'Supermarket'], ['우체국', 'Post office']];

function knuPlace(){
  var k = CONTACTS['place.kangnam'];
  return k && k.address_ko ? {kind: 'knu', name: k.name_ko, nameEn: k.name_en, addr: k.address_ko} : null;
}
function origin(){ if (!M.origin) M.origin = knuPlace(); return M.origin; }
// 구글 지도에 넘길 위치 문자열
function locOf(p){
  if (!p) return '';
  if (p.lat != null) return p.lat + ',' + p.lng;
  return p.q || p.addr || p.name;
}
function nearQuery(q){ var o = origin(); return o ? q + ' near ' + locOf(o) : q; }
function embedUrl(){
  var hl = '&hl=' + (S.lang === 'zh' ? 'zh-CN' : S.lang) + '&output=embed';
  var o = origin();
  if (M.dest && M.route && o) return 'https://maps.google.com/maps?saddr=' + encodeURIComponent(locOf(o)) + '&daddr=' + encodeURIComponent(locOf(M.dest)) + '&dirflg=r' + hl;
  if (M.dest) return 'https://maps.google.com/maps?q=' + encodeURIComponent(locOf(M.dest)) + '&z=16' + hl;
  if (M.searched) return 'https://maps.google.com/maps?q=' + encodeURIComponent(nearQuery(M.searched)) + '&z=15' + hl;
  return 'https://maps.google.com/maps?q=' + encodeURIComponent(o ? locOf(o) : '강남대학교') + '&z=16' + hl;
}
// 구글 지도 웹/앱에서 열기 (공식 Maps URLs 형식)
function externalUrl(){
  var o = origin();
  if (M.dest && o) return 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(locOf(o)) + '&destination=' + encodeURIComponent(locOf(M.dest)) + '&travelmode=transit';
  var q = M.searched ? nearQuery(M.searched) : locOf(o) || '강남대학교';
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
}
// 캠퍼스 화면에 있을 때만, 주소가 바뀌었을 때만 iframe 을 새로 만든다 (매번 다시 불러오지 않게)
function syncMap(){
  if (S.screen !== 'campus') return;
  var src = embedUrl();
  if (src === M.src) return;
  M.src = src;
  $('#map').innerHTML = '<iframe src="' + esc(src) + '" title="' + esc(T('구글 지도', 'Google Map')) + '" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>';
}

export function searchPlaces(q){
  q = (q || '').trim(); M.query = q;
  if (!q) return;
  M.searched = q; M.dest = null; M.route = false;
  renderMapPanel();
}

/* --- 패널 --- */
function placeName(p){ if (S.lang === 'zh' && p.kind === 'me') return '我的位置'; return S.lang === 'en' && p.nameEn ? p.nameEn : p.name; }
export function renderMapPanel(){
  syncMap();
  var o = origin(), knu = knuPlace();
  var h = '';
  // 출발
  h += '<div class="field"><span class="legend">' + T('출발', 'From') + '</span><div class="pick">' +
    '<button type="button" data-act="originme" aria-pressed="' + !!(o && o.kind === 'me') + '">' + T('📍 내 위치', '📍 My location') + '</button>' +
    (knu ? '<button type="button" data-act="originknu" aria-pressed="' + !!(o && o.kind === 'knu') + '">' + esc(placeName(knu)) + '</button>' : '') +
    (M.dest ? '<button type="button" data-act="swap">' + T('⇅ 출발·도착 바꾸기', '⇅ Swap') + '</button>' : '') +
    '</div>' + (o ? '<span class="muted small">' + esc(placeName(o)) + '</span>' : '') + '</div>';
  if (M.dest) {
    // 도착 + 길찾기
    h += '<section class="card" style="gap:6px"><span class="legend">' + T('도착', 'To') + '</span><b style="font-size:16px">' + esc(placeName(M.dest)) + '</b>' +
      (M.dest.addr ? '<span class="muted small" lang="ko">' + esc(M.dest.addr) + '</span>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn sm neutral" data-act="cleardest">' + T('도착지 바꾸기', 'Change') + '</button>' +
      (M.dest.addr ? '<button type="button" class="btn sm ghost" data-act="showdest">' + T('기사님께 보여주기', 'Show to driver') + '</button>' : '') + '</div></section>';
    h += M.route
      ? '<p class="muted small" style="margin:0">' + T('지도에 대중교통 경로를 표시했어요. 정류장·환승 안내는 구글 지도에서 자세히 볼 수 있어요.', 'The transit route is on the map. Open Google Maps for stops and transfers.') + '</p>'
      : '<button type="button" class="btn" data-act="findroute">' + T('🚌 대중교통 길찾기', '🚌 Transit directions') + '</button>';
    h += '<a class="btn ghost" href="' + esc(externalUrl()) + '" target="_blank" rel="noopener">' + T('구글 지도에서 길찾기 열기 ↗', 'Open directions in Google Maps ↗') + '</a>' +
      '<p class="srcnote" style="margin:0">' + T('구글 지도는 한국에서 도보 길찾기를 지원하지 않아 대중교통 경로만 보여줘요. 가까운 곳은 지도를 보며 걸어가세요.', 'Google Maps has no walking directions in Korea, so only transit routes are shown. For nearby places, walk using the map.') + '</p>';
  } else {
    // 검색
    h += '<div class="field"><label class="legend" for="placeQ">' + T('어디로 갈까요?', 'Where to?') + '</label>' +
      '<div class="search"><input id="placeQ" type="search" value="' + esc(M.query) + '" placeholder="' + esc(T('장소·가게 이름 (한국어로 검색하면 더 정확해요)', 'Place name (Korean gives better results)')) + '" autocomplete="off">' +
      '<button type="button" class="btn sm" data-act="placesearch">' + T('검색', 'Search') + '</button></div>' +
      '<div class="pick">' + QUICK_PLACES.map(function(q){ return '<button type="button" data-act="placequick" data-q="' + q[0] + '" aria-pressed="' + (M.searched === q[0]) + '">' + esc(T(q[0], q[1])) + '</button>'; }).join('') + '</div></div>';
    if (M.searched) {
      h += '<section class="card" style="gap:8px"><span class="muted small">' + T('출발지 근처 검색 결과를 지도에 표시했어요.', 'Showing a nearby result on the map.') + '</span>' +
        '<b style="font-size:16px" lang="ko">' + esc(M.searched) + '</b>' +
        '<button type="button" class="btn sm" data-act="searchdest">' + T('여기로 길찾기', 'Directions here') + '</button>' +
        '<a class="btn sm ghost" href="' + esc(externalUrl()) + '" target="_blank" rel="noopener">' + T('구글 지도에서 검색 결과 모두 보기 ↗', 'See all results in Google Maps ↗') + '</a></section>';
    }
  }
  $('#mapPanel').innerHTML = h;
}

function routeToContact(id){
  var c = CONTACTS[id]; if (!c || !c.address_ko) return;
  M.dest = {name: c.name_ko, nameEn: c.name_en, addr: c.address_ko};
  M.searched = ''; M.route = true;
}

export const mapActions = {
  placesearch: function(){ var i = $('#placeQ'); searchPlaces(i ? i.value : M.query); },
  placequick: function(el){ searchPlaces(el.dataset.q); },
  searchdest: function(){
    // 검색어 자체를 도착지로 쓴다. 구글이 출발지 근처에서 가장 알맞은 곳을 고른다.
    M.dest = {name: M.searched, q: nearQuery(M.searched)};
    M.searched = ''; M.route = true; renderMapPanel();
  },
  cleardest: function(){ M.dest = null; M.route = false; renderMapPanel(); },
  swap: function(){ var o = origin(); M.origin = M.dest; M.dest = o; renderMapPanel(); },
  originknu: function(){ M.origin = knuPlace(); renderMapPanel(); },
  originme: function(){
    if (!navigator.geolocation) { toast(T('이 브라우저는 위치를 지원하지 않아요', 'Location is not supported')); return; }
    toast(T('내 위치를 찾는 중…', 'Finding your location…'));
    navigator.geolocation.getCurrentPosition(function(pos){
      M.origin = {kind: 'me', name: '내 위치', nameEn: 'My location', lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6)};
      renderMapPanel();
    }, function(){ toast(T('위치 권한이 없어 강남대를 출발지로 써요', 'No location permission. Using Kangnam Univ. as start')); }, {enableHighAccuracy: true, timeout: 8000});
  },
  findroute: function(){ M.route = true; renderMapPanel(); },
  showdest: function(){ S.showKind = 'dest'; go('show'); },
  routeto: function(el){ routeToContact(el.dataset.id); go('campus'); }
};
