// 버스 화면 지도: 정류소 두 곳 핀 + 내 위치 → 고른 정류소 걷는 길
// Leaflet(vendor/leaflet, BSD-2) + 오픈스트리트맵 타일. 버스 화면을 처음 열 때만 불러온다.
// 구글 지도 길찾기(campus-map.js)와는 별개다.

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

var leafletPromise = null;
/** vendor/leaflet 를 한 번만 불러온다 → window.L */
export function loadLeaflet(){
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise(function(resolve, reject){
    var css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    var s = document.createElement('script');
    s.src = '/vendor/leaflet/leaflet.js';
    s.onload = function(){ resolve(window.L); };
    s.onerror = function(){ leafletPromise = null; reject(new Error('leaflet')); };
    document.head.appendChild(s);
  });
  return leafletPromise;
}

var MAP = null;  // { map, pins: {key: marker}, me, line, el }

const COLOR_ON = '#1F56D6', COLOR_OFF = '#7A8394', COLOR_WALK = '#1F56D6';

/**
 * el 안에 지도를 만든다 (이미 있으면 그대로). stops: [{key, lat, lng, label}], onPick(key): 핀을 눌렀을 때
 * 지도가 아직 화면에 없으면(숨겨진 화면) 크기를 다시 잰다.
 */
export async function mountMap(el, stops, selected, onPick){
  var L = await loadLeaflet();
  if (MAP && MAP.el !== el) { MAP.map.remove(); MAP = null; }
  var created = !MAP;
  if (!MAP) {
    var map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
    MAP = { map: map, pins: {}, me: null, line: null, el: el };
    stops.forEach(function(s){
      var m = L.circleMarker([s.lat, s.lng], { radius: 10, weight: 3, color: '#fff', fillOpacity: 1 })
        .addTo(map)
        .bindTooltip(s.label, { permanent: true, direction: 'top', offset: [0, -10], className: 'bus-pin-label' });
      m.on('click', function(){ onPick(s.key); });
      MAP.pins[s.key] = m;
    });
    map.fitBounds(L.latLngBounds(stops.map(function(s){ return [s.lat, s.lng]; })).pad(1.2), { maxZoom: 18 });
  }
  else stops.forEach(function(s){ if (MAP.pins[s.key]) MAP.pins[s.key].setTooltipContent(s.label); });  // 언어 바꿈
  setSelected(selected);
  setTimeout(function(){ if (MAP) MAP.map.invalidateSize(); }, 0);
  return created;
}

/** 고른 정류소 핀을 강조 */
export function setSelected(key){
  if (!MAP) return;
  Object.keys(MAP.pins).forEach(function(k){
    var on = k === key;
    MAP.pins[k].setStyle({ fillColor: on ? COLOR_ON : COLOR_OFF, radius: on ? 12 : 8 });
    if (on) MAP.pins[k].bringToFront();
    var tip = MAP.pins[k].getTooltip();
    if (tip && tip.getElement()) tip.getElement().classList.toggle('on', on);
  });
}

/** 내 위치와 걷는 길을 그린다. walk: { path:[[lat,lng]…], straight } */
export function showWalk(me, walk){
  if (!MAP || !window.L) return;
  var L = window.L;
  if (MAP.me) MAP.me.remove();
  if (MAP.line) MAP.line.remove();
  MAP.me = L.circleMarker([me.lat, me.lng], { radius: 7, weight: 3, color: '#fff', fillColor: '#0B8A4C', fillOpacity: 1 }).addTo(MAP.map);
  MAP.line = L.polyline(walk.path, { color: COLOR_WALK, weight: 5, opacity: 0.85, dashArray: walk.straight ? '6 8' : null }).addTo(MAP.map);
  MAP.map.fitBounds(MAP.line.getBounds().pad(0.25), { maxZoom: 18 });
}

export function clearWalk(){
  if (!MAP) return;
  if (MAP.me) { MAP.me.remove(); MAP.me = null; }
  if (MAP.line) { MAP.line.remove(); MAP.line = null; }
}

export function resizeMap(){ if (MAP) MAP.map.invalidateSize(); }
