// 사진으로 가격 확인 (Price Lens). 서버 API 를 쓰는 화면:
//   GET /api/items(메뉴·시세·학생 제보), POST /api/recognize(사진 인식), POST /api/reports(가격 제보)

import { $, esc, toast } from '../dom.js';
import { T, fmtDate } from '../i18n.js';
import { S } from '../state.js';
/* ---------- 사진으로 가격 확인 (Price Lens · 002 서버 API) ----------
   /api/items(메뉴·시세·학생 제보), /api/recognize(사진 인식), /api/reports(가격 제보)를 쓴다.
   - OpenAI 키와 접속 코드 목록은 서버 환경변수에만 있다. 이 페이지는 사용자가 입력한 접속 코드만 보낸다.
   - 사진은 canvas로 다시 그려 긴 변 1280px JPEG로 보낸다(위치 정보 등 EXIF가 사라진다).
   - 실패하면 가짜 결과를 만들지 않고 이유와 다시 시도 방법을 보여준다. */
export const PL = {
  threshold: 0.7, maxSide: 1280, staleDays: 183, timeoutMs: 30000,
  rateUrl: 'https://open.er-api.com/v6/latest/KRW',
  CUR: {USD: {sym: '$', dec: 2}, CNY: {sym: '¥', dec: 2}, JPY: {sym: '¥', dec: 0}, EUR: {sym: '€', dec: 2}},
  tolerance: 0.1,   // 참고 범위의 ±10%까지는 "범위 안"으로 본다
  data: null, dataTried: false, dataFailed: false, rates: null,
  status: 'idle', result: null, failure: null, file: null, photoUrl: null, usage: null,
  searching: false, query: '', currency: null,
  code: (function(){ try { return localStorage.getItem('pl_access_code') || ''; } catch (e) { return ''; } })(),
  codeEditing: false, reportOpen: false, reportBusy: false, reportMsg: null, reportDraft: {price: '', shop: '', area: ''}
};
PL.currency = (function(){
  try { var c = localStorage.getItem('pl_currency'); if (c && PL.CUR[c]) return c; } catch (e) {}
  var l = (navigator.language || '').toUpperCase(), region = l.split('-')[1] || '';
  if (l.indexOf('JA') === 0 || region === 'JP') return 'JPY';
  if (l.indexOf('ZH') === 0 || region === 'CN') return 'CNY';
  if (['AT','BE','HR','CY','EE','FI','FR','DE','GR','IE','IT','LV','LT','LU','MT','NL','PT','SK','SI','ES','BG'].indexOf(region) !== -1) return 'EUR';
  return 'USD';
})();

function plFail(kind, info){ var e = new Error(kind); e.plFailure = kind; e.info = info || null; return e; }
function plKrw(n){ return '₩' + Math.round(n).toLocaleString('en-US'); }
function plCur(n){ var c = PL.CUR[PL.currency]; return c.sym + n.toLocaleString('en-US', {minimumFractionDigits: c.dec, maximumFractionDigits: c.dec}); }
function plDate(d){ return fmtDate(d); }
// 中文 화면: 품목·브랜드·출처 이름은 한국어(현장 메뉴판 표기)로, 보조 표기는 영어 (specs/003 research R9)
function plDay(s){ return new Date(s + 'T00:00:00+09:00'); }
function plName(i){ return S.lang === 'en' ? i.nameEn : i.nameKo; }
function plOther(i){ return S.lang === 'en' ? i.nameKo : i.nameEn; }
function plUnit(i){ return S.lang === 'en' ? i.unitEn : i.unitKo; }
function plRange(a, b){ return a === b ? plKrw(a) : plKrw(a) + ' – ' + plKrw(b); }
function plConvRange(a, b, rate){ return a === b ? plCur(a * rate) : plCur(a * rate) + ' – ' + plCur(b * rate); }

// 서버 API 호출. 네트워크 오류·시간 초과는 plFail로 바꾸고, 응답은 {status, body}로 돌려준다.
function plApi(path, opts){
  var ctrl = window.AbortController ? new AbortController() : null, timedOut = false;
  var timer = setTimeout(function(){ timedOut = true; if (ctrl) ctrl.abort(); }, PL.timeoutMs);
  opts = opts || {};
  if (ctrl) opts.signal = ctrl.signal;
  return fetch(path, opts)
    .then(function(res){
      return res.json().then(function(b){ return {status: res.status, body: b}; }, function(){ return {status: res.status, body: null}; });
    }, function(){ throw plFail(timedOut ? 'timeout' : 'network'); })
    .then(function(r){ clearTimeout(timer); return r; },
          function(e){ clearTimeout(timer); throw (e && e.plFailure) ? e : plFail(timedOut ? 'timeout' : 'network'); });
}
// contracts/api.md 의 오류 code → 화면 안내 종류
function plErrorFrom(r){
  var err = r.body && r.body.error, code = err && err.code;
  var map = {invalid_code: 'code', limit_code: 'limit', limit_global: 'limitall', too_large: 'toolarge',
    upstream_timeout: 'timeout', upstream_error: 'service', server_misconfigured: 'server', db_unavailable: 'server', bad_request: 'bad'};
  return plFail(map[code] || (r.status >= 500 ? 'server' : 'bad'), err);
}

function plEnsureData(){
  if (PL.data) return Promise.resolve(PL.data);
  return plApi('/api/items').then(function(r){
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.items)) throw plErrorFrom(r);
    var byId = Object.create(null);
    r.body.items.forEach(function(i){
      if (!i.id || !i.nameEn || !i.nameKo || !(i.refMin > 0 && i.refMax >= i.refMin)) return;
      i.reports = i.reports || {count: 0};
      i.local = i.local || [];
      i.brand = i.brand || [];
      byId[i.id] = i;
    });
    var items = r.body.items.filter(function(i){ return byId[i.id] === i; });
    if (!items.length) throw plFail('data');
    PL.data = {items: items, byId: byId, sources: r.body.sources || {}, brands: r.body.brands || {}};
    return PL.data;
  }).catch(function(){ throw plFail('data'); });
}

function plLoadRates(){
  if (PL.rates) return Promise.resolve(PL.rates);
  return fetch(PL.rateUrl).then(function(r){ return r.json(); }).then(function(j){
    if (j.result !== 'success') return null;
    var m = {};
    for (var k in PL.CUR) { if (!(j.rates[k] > 0)) return null; m[k] = j.rates[k]; }
    var t = new Date(j.time_last_update_utc);
    PL.rates = {map: m, updated: isNaN(t) ? new Date() : t};
    return PL.rates;
  }).catch(function(){ return null; });   // 환율이 없으면 원화만 보여준다
}

function plPrepare(file){
  return new Promise(function(resolve, reject){
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function(){
      var s = Math.min(1, PL.maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('unreadable')); };
    img.src = url;
  });
}

function plRecognize(b64){
  return plApi('/api/recognize', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-Access-Code': PL.code},
    body: JSON.stringify({image: b64})
  }).then(function(r){
    if (r.status !== 200 || !r.body) throw plErrorFrom(r);
    PL.usage = r.body.usage || null;
    return plFromServer(r.body.result);
  });
}

// 서버가 정리한 결과(contracts/api.md RecognitionResult)를 화면용 형태로 바꾼다. 지원 목록 밖의 id는 한 번 더 거른다.
function plFromServer(res){
  if (!res) throw plFail('bad');
  var brand = (res.brand && PL.data.brands[res.brand]) ? res.brand : null;
  if (res.kind === 'single') {
    var cands = (res.candidates || []).filter(function(c){ return PL.data.byId[c.itemId]; })
      .map(function(c){ return {id: c.itemId, conf: Number(c.confidence) || 0}; });
    return cands.length ? {kind: 'single', candidates: cands, brand: brand} : {kind: 'unsupported', dish: null};
  }
  if (res.kind === 'menu') {
    return {kind: 'menu', brand: brand, lines: (res.lines || []).map(function(l){
      return {textKo: String(l.textKo || ''), nameEn: String(l.nameEn || ''), id: PL.data.byId[l.itemId] ? l.itemId : null,
        price: (typeof l.priceKrw === 'number' && l.priceKrw > 0) ? l.priceKrw : null, unitMatches: l.unitMatches !== false};
    })};
  }
  if (res.kind === 'unsupported') return {kind: 'unsupported', dish: res.dishNameEn || null};
  if (res.kind === 'not_food') return {kind: 'notfood'};
  if (res.kind === 'unreadable') return {kind: 'unreadable'};
  throw plFail('bad');
}

// 프랜차이즈 표준가격: 브랜드 공식 메뉴 가격 (items.json brands)
function plBrandName(id){ var b = PL.data.brands[id]; return b ? (S.lang === 'en' ? b.nameEn : b.nameKo) : ''; }
// 정가(list) / 권장소비자가(recommended: 매장마다 다를 수 있음)
function plPriceWord(id){ var b = PL.data.brands[id]; return b && b.priceType === 'recommended' ? T('권장가', 'recommended price') : T('정가', 'list price'); }
function plBrandPrice(item, brandId){
  if (!item || !brandId) return null;
  for (var k = 0; k < item.brand.length; k++) if (item.brand[k].brand === brandId) return item.brand[k];
  return null;
}
// 비교 규칙
// - 프랜차이즈 메뉴(브랜드 가격이 있는 메뉴): 사진에서 알아본 브랜드의 정가와 차액만 보여준다. 브랜드를 모르면 비교하지 않는다.
// - 그 밖의 메뉴: 근거(공식 평균 또는 주변 가게 3곳 이상)가 있을 때만, 강남대 주변 참고 범위의 ±10%까지 "범위 안"
function plCompare(item, price, unitMatches, brandId){
  if (!item) return 'nodata';
  if (price == null) return 'noprice';
  if (!unitMatches) return 'unit';
  if (item.franchise || item.brand.length) {
    var bp = plBrandPrice(item, brandId);
    if (!bp) return 'brandunknown';
    var diff = price - bp.price;
    return {k: diff === 0 ? 'brandsame' : diff > 0 ? 'brandabove' : 'brandbelow', diff: Math.abs(diff), brand: brandId};
  }
  if (!item.comparable) return 'nobasis';
  if (price < item.refMin * (1 - PL.tolerance)) return 'below';
  if (price > item.refMax * (1 + PL.tolerance)) return 'above';
  return 'within';
}
function plCompareChip(c){
  var kind = typeof c === 'string' ? c : c.k;
  if (typeof c === 'object') {
    var bn = plBrandName(c.brand), d = plKrw(c.diff), pw = plPriceWord(c.brand);
    var bm = {
      brandsame: ['st-done', T(bn + ' ' + pw + '와 같아요', 'Same as ' + bn + ' ' + pw, '与' + bn + pw + '相同')],
      brandabove: ['st-wait', T(bn + ' ' + pw + '보다 ' + d + ' 높아요', d + ' above ' + bn + ' ' + pw, '比' + bn + pw + '高' + d)],
      brandbelow: ['st-solved', T(bn + ' ' + pw + '보다 ' + d + ' 낮아요', d + ' below ' + bn + ' ' + pw, '比' + bn + pw + '低' + d)]
    }[kind];
    return '<span class="chip ' + bm[0] + '" style="align-self:flex-start">' + esc(bm[1]) + '</span>';
  }
  var m = {
    brandunknown: ['', T('브랜드마다 가격이 달라 비교하지 않아요', 'Prices differ by brand, so not compared')],
    below: ['st-solved', T('보통 가격보다 낮아요', 'Below typical range')],
    within: ['st-done', T('보통 가격 범위예요', 'Within typical range')],
    above: ['st-wait', T('보통 가격보다 높아요', 'Above typical range')],
    unit: ['', T('양이 달라 비교할 수 없어요', "Different unit, can't compare")],
    noprice: ['', T('메뉴판 가격을 읽지 못했어요', 'Price not readable')],
    nodata: ['', T('가격 정보 없음', 'No price data')],
    nobasis: ['', T('참고 가격이 적어 비교하지 않아요', 'Too few reference prices to compare')]
  }[kind];
  return '<span class="chip ' + m[0] + '" style="align-self:flex-start">' + esc(m[1]) + '</span>';
}

export function plLookup(file){
  if (!file) return;
  if (PL.photoUrl) URL.revokeObjectURL(PL.photoUrl);
  PL.file = file; PL.photoUrl = URL.createObjectURL(file);
  plRun();
}
function plRun(){
  if (!PL.code) {
    PL.codeEditing = true; renderPrice();
    toast(T('먼저 접속 코드를 저장해 주세요', 'Save the access code first'));
    return;
  }
  PL.status = 'processing'; PL.result = null; PL.failure = null; PL.searching = false; PL.reportOpen = false;
  renderPrice();
  Promise.all([plEnsureData(), plLoadRates()]).then(function(){
    return plPrepare(PL.file).then(plRecognize, function(){ return {kind: 'unreadable'}; });
  }).then(function(r){ PL.result = r; PL.status = 'success'; },
          function(e){
            PL.failure = (e && e.plFailure) || 'server'; PL.status = 'failure';
            if (PL.failure === 'code') PL.codeEditing = true;
          })
    .then(function(){ if (S.screen === 'pricecheck') renderPrice(); });
}

function plFailText(f){
  return {
    code: T('접속 코드가 올바르지 않아요. 위에서 코드를 다시 입력해 주세요.', 'The access code is invalid. Enter it again above.'),
    limit: T('오늘 이 코드로 쓸 수 있는 횟수를 다 썼어요. 한국 시간 자정에 다시 쓸 수 있어요.', 'You used today\'s limit for this code. It resets at midnight Korea time.'),
    limitall: T('오늘 서비스 전체 사용량을 다 썼어요. 한국 시간 자정에 다시 열려요.', 'The service reached today\'s limit. It reopens at midnight Korea time.'),
    toolarge: T('사진이 너무 커요. 다시 찍어 주세요.', 'The photo is too large. Please take it again.'),
    network: T('인터넷 연결을 확인하고 다시 시도해 주세요.', 'Check your internet connection and try again.'),
    timeout: T('응답이 너무 오래 걸렸어요. 다시 시도해 주세요.', 'It took too long to respond. Please try again.'),
    service: T('인식 서비스에 문제가 있어요. 잠시 후 다시 시도해 주세요.', 'The recognition service had a problem. Please try again in a moment.'),
    server: T('서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.', 'Cannot reach the server. Please try again in a moment.'),
    bad: T('요청을 처리하지 못했어요. 다시 시도해 주세요.', 'The request could not be processed. Please try again.'),
    data: T('메뉴·가격 정보를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.', 'Couldn\'t load menu prices. Check your connection and try again.')
  }[f] || '';
}
function plMsg(title, body, buttons){
  return '<section class="card" style="text-align:center"><b style="font-size:17px">' + esc(title) + '</b>' +
    (body ? '<p class="muted" style="margin:0;font-size:14px;line-height:1.6">' + esc(body) + '</p>' : '') +
    (buttons || []).map(function(b){ return '<button type="button" class="btn' + (b[2] ? '' : ' ghost') + '" data-act="' + b[0] + '">' + esc(b[1]) + '</button>'; }).join('') +
    '</section>';
}
function plSourceLink(id){
  var s = PL.data.sources[id];
  if (!s) return '';
  return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(S.lang === 'en' ? s.titleEn : s.title) + ' ↗</a>';
}
// 강남대 주변 가게(행정안전부 착한가격업소) 목록
function plLocalHtml(i){
  if (!i.local.length) return '';
  var web = i.local.filter(function(s){ return s.source === 'web'; });
  var good = i.local.filter(function(s){ return s.source !== 'web'; });
  var row = function(s, link){
    return '<li style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span><b style="font-weight:500">' +
      (link && s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.shop) + ' ↗</a>' : esc(s.shop)) + '</b> <span class="muted small">' +
      esc(s.dong) + ' · ' + esc(s.menu) + (link && s.date ? ' · ' + esc(s.date) : '') + '</span></span><b>' + esc(plKrw(s.price)) + '</b></li>';
  };
  var list = function(arr, link){ return '<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px">' + arr.map(function(s){ return row(s, link); }).join('') + '</ul>'; };
  var h = '<div style="display:flex;flex-direction:column;gap:6px"><span class="legend">' +
    T('강남대 주변 가게 ' + i.local.length + '곳', i.local.length + (i.local.length > 1 ? ' shops' : ' shop') + ' near Kangnam Univ.', '江南大学周边店铺 ' + i.local.length + ' 家') + '</span>';
  if (web.length) {
    h += '<span class="muted small">' + T('일반 가게 ' + web.length + '곳', web.length + ' regular ' + (web.length > 1 ? 'shops' : 'shop'), '普通店铺 ' + web.length + ' 家') + '</span>' + list(web, true) +
      '<p class="srcnote" style="margin:0">' + T('지도·블로그 등 웹에 공개된 매장 메뉴 가격이에요. 가게 이름을 누르면 출처, 옆의 날짜는 자료 날짜예요.', 'In-store menu prices published on the web (maps, blogs). Tap a shop for the source; the date is when it was recorded.') + '</p>';
  }
  if (good.length) {
    h += (web.length ? '<span class="muted small">' + T('착한가격업소 ' + good.length + '곳', good.length + ' Good-Price ' + (good.length > 1 ? 'Businesses' : 'Business'), '善价商家 ' + good.length + ' 家') + '</span>' : '') + list(good, false) +
      '<p class="srcnote" style="margin:0">' + T('용인시 기흥구 착한가격업소 신고 가격이에요. 착한가격업소는 저렴해서 지정된 가게라 일반 가게보다 쌀 수 있어요.', 'Reported prices of Good-Price Businesses in Giheung-gu, Yongin. These shops were designated for low prices, so typical shops may cost more.') +
      '<br>' + plSourceLink('local') + '</p>';
  }
  return h + '</div>';
}
// 한국소비자원 참가격 공식 평균
function plOfficialHtml(i){
  var o = i.official;
  if (!o) return '<p class="srcnote" style="margin:0">' + T('이 메뉴는 공식 가격 통계(참가격 8개 메뉴)에 없어요.', 'This dish is not in the official price survey (8 dishes).') + '</p>';
  var row = function(label, v){ return '<li style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span>' + label + '</span><b>' + esc(v) + '</b></li>'; };
  return '<div style="display:flex;flex-direction:column;gap:6px"><span class="legend">' + T('공식 평균 가격', 'Official average price') + '</span>' +
    '<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px">' +
      row(T('경기 평균', 'Gyeonggi average'), plKrw(o.gyeonggi)) +
      row(T('서울 평균', 'Seoul average'), plKrw(o.seoul)) +
      row(T('전국 ' + o.regionCount + '개 시·도 평균 범위', 'Range of ' + o.regionCount + ' regional averages', '全国 ' + o.regionCount + ' 个市·道平均价格范围'), plRange(o.regionMin, o.regionMax)) +
    '</ul><p class="srcnote" style="margin:0">' + plSourceLink('official') + '</p></div>';
}
// 프랜차이즈 표준가격 목록. 사진에서 알아본 브랜드는 맨 위에 강조한다.
function plBrandHtml(i, brandId){
  if (!i.brand.length && !i.franchise) return '';
  if (!i.brand.length) {
    // 공식 근거가 있는 브랜드 가격이 아직 없는 프랜차이즈 메뉴(커피 등): 판정하지 않는다
    return '<div class="notice"><p>' + T('개인 카페와 프랜차이즈의 가격 차이가 커서 높고 낮음을 판단하지 않아요. 브랜드 공식 가격은 아직 확인한 곳이 없어요.',
      "Prices vary widely between independent cafés and franchises, so we don't judge this price. We haven't verified any brand's official price yet.") + '</p></div>';
  }
  var rate = PL.rates && PL.rates.map[PL.currency];
  var list = i.brand.slice().sort(function(a, b){ return a.price - b.price; });
  var bp = plBrandPrice(i, brandId), h = '';
  if (bp) {
    var note = PL.data.brands[brandId].priceType === 'recommended'
      ? T('본사 권장가라 매장마다 다를 수 있어요.', 'This is the recommended price, so stores may charge differently.') : '';
    h += '<div style="display:flex;flex-direction:column;gap:4px;padding:12px;border-radius:10px;background:var(--bg)">' +
      '<span class="muted small">' + T('사진 속 브랜드', 'Brand in the photo') + '</span>' +
      '<b style="font-size:17px">' + esc(plBrandName(brandId)) + ' · ' + esc(bp.menu) + (bp.size ? ' (' + esc(bp.size) + ')' : '') + '</b>' +
      '<span><b style="font-size:21px">' + esc(plKrw(bp.price)) + '</b> <span class="muted small">' + esc(plPriceWord(brandId)) + '</span>' +
        (rate ? ' <span class="muted small">≈ ' + esc(plCur(bp.price * rate)) + '</span>' : '') + '</span>' +
      (note ? '<span class="srcnote">' + note + '</span>' : '') + '</div>';
  } else if (brandId) {
    h += '<div class="notice"><p>' + esc(T(plBrandName(brandId) + '의 이 메뉴 가격 정보는 아직 없어요.', "We don't have " + plBrandName(brandId) + "'s price for this item yet.", '暂无' + plBrandName(brandId) + '这道菜单的价格信息。')) + '</p></div>';
  } else {
    h += '<div class="notice"><p>' + T('사진에서 브랜드를 알아보지 못해 높고 낮음을 판단하지 않았어요. 프랜차이즈는 브랜드마다 가격이 달라요. 포장이나 메뉴판의 상호가 보이게 찍으면 그 브랜드 가격과 비교해 드려요.',
      "We couldn't see a brand in the photo, so we didn't judge the price. Franchise prices differ by brand. Include the box or menu board with the brand name to compare with that brand's price.") + '</p></div>';
  }
  h += '<div style="display:flex;flex-direction:column;gap:6px"><span class="legend">' + T('프랜차이즈 공식 가격', 'Franchise official prices') + '</span>' +
    '<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px">' +
    list.map(function(b){
      var src = PL.data.brands[b.brand], on = b.brand === brandId;
      return '<li style="display:flex;justify-content:space-between;gap:8px;font-size:14px' + (on ? ';font-weight:700' : '') + '"><span>' +
        (src ? '<a href="' + esc(src.url) + '" target="_blank" rel="noopener">' + esc(plBrandName(b.brand)) + ' ↗</a>' : esc(b.brand)) +
        ' <span class="muted small">' + esc(b.menu) + (b.size ? ' · ' + esc(b.size) : '') + ' · ' + esc(plPriceWord(b.brand)) + '</span></span><b>' + esc(plKrw(b.price)) + '</b></li>';
    }).join('') + '</ul>' +
    '<p class="srcnote" style="margin:0">' + T('각 브랜드 공식 홈페이지 메뉴에 적힌 가격이에요(이름을 누르면 출처). 권장가는 매장마다 다를 수 있고, 특수매장(공항·휴게소 등)도 다를 수 있어요.', "Prices from each brand's official website menu (tap a name for the source). Recommended prices may vary by store, as may special stores such as airports or rest areas.") + '</p></div>';
  return h;
}
function plConvHtml(item){
  var rate = PL.rates && PL.rates.map[PL.currency];
  if (!rate) return '<p class="srcnote" style="margin:0">' + T('지금은 환율을 가져오지 못해 원화만 보여요.', 'Exchange rate unavailable right now, so only Korean won is shown.') + '</p>';
  return '<p class="pl-conv">≈ ' + esc(plConvRange(item.refMin, item.refMax, rate)) + '</p>' +
    '<p class="srcnote" style="margin:0">' + T('환율 기준 ', 'Exchange rate as of ') + esc(plDate(PL.rates.updated)) + '</p>';
}
function plReportSummaryText(r){
  r = r || {count: 0};
  if (!r.count) return T('아직 제보가 없어요. 첫 제보를 남겨 주세요.', 'No reports yet. Be the first to report.');
  if (r.count < 3) return T('제보 ' + r.count + '건 (3건부터 중간값을 보여줘요)', r.count + (r.count > 1 ? ' reports' : ' report') + ' (median shown from 3 reports)', '共 ' + r.count + ' 条报价（满3条显示中位数）');
  return T('제보 ' + r.count + '건 · 중간값 ' + plKrw(r.median) + ' (' + plKrw(r.min) + '–' + plKrw(r.max) + ')',
    r.count + ' reports · median ' + plKrw(r.median) + ' (' + plKrw(r.min) + '–' + plKrw(r.max) + ')',
    '共 ' + r.count + ' 条报价 · 中位数 ' + plKrw(r.median) + '（' + plKrw(r.min) + '–' + plKrw(r.max) + '）');
}
// 학생 제보는 공식 시세와 다른 색 상자에 따로 보여준다 (헌장 V, FR-012)
function plReportsHtml(i){
  var d = PL.reportDraft;
  var h = '<div style="display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:10px;background:var(--mt-bg)">' +
    '<span class="chip" style="align-self:flex-start;background:var(--surface);color:var(--mt-fg);font-weight:700">' + T('학생 제보', 'Student reports') + '</span>' +
    '<span style="font-size:14px;font-weight:500">' + esc(plReportSummaryText(i.reports)) + '</span>' +
    '<span class="srcnote">' + T('최근 90일 동안 학생들이 실제로 낸 가격이에요. 검수하지 않은 정보라 공식 시세와 다를 수 있어요.', 'What students actually paid in the last 90 days. Not verified, so it may differ from the reference price.') + '</span>';
  if (!PL.reportOpen) {
    h += '<button type="button" class="btn ghost sm" data-act="plreportopen">' + T('내가 낸 가격 제보하기', 'Report what I paid') + '</button>';
  } else {
    h += '<div class="field"><label for="plRepPrice">' + T('낸 금액(원) · ', 'Amount paid (won) · ') + esc(plUnit(i)) + '</label>' +
        '<input id="plRepPrice" class="input" type="number" inputmode="numeric" min="100" max="500000" step="100" value="' + esc(d.price) + '" placeholder="' + i.refMin + '"></div>' +
      '<div class="field"><label for="plRepShop">' + T('가게 이름 (선택)', 'Shop name (optional)') + '</label>' +
        '<input id="plRepShop" class="input" maxlength="40" autocomplete="off" value="' + esc(d.shop) + '"></div>' +
      '<div class="field"><label for="plRepArea">' + T('지역 (선택)', 'Area (optional)') + '</label>' +
        '<input id="plRepArea" class="input" maxlength="20" autocomplete="off" value="' + esc(d.area) + '" placeholder="' + esc(T('예: 기흥구', 'e.g. Giheung-gu')) + '"></div>' +
      (PL.reportMsg ? '<p class="error" role="alert">' + esc(PL.reportMsg) + '</p>' : '') +
      '<div style="display:flex;gap:8px"><button type="button" class="btn" style="flex:1" data-act="plreportsend" data-id="' + esc(i.id) + '"' + (PL.reportBusy ? ' disabled' : '') + '>' +
        (PL.reportBusy ? T('보내는 중…', 'Sending…') : T('제보 보내기', 'Send report')) + '</button>' +
      '<button type="button" class="btn neutral" data-act="plreportcancel">' + T('취소', 'Cancel') + '</button></div>';
  }
  return h + '</div>';
}
function plPriceCard(id, brandId){
  var i = PL.data.byId[id];
  if (!i) return plMsg(T('가격 정보 없음', 'No price data'), '', []);
  var stale = (Date.now() - plDay(i.retrievedOn).getTime()) / 864e5 > PL.staleDays;
  var nearby = i.local.length || i.official;
  var basis = i.brand.length
    ? (i.local.length ? T('프랜차이즈 공식 가격과 주변 가게 가격을 합친 범위', 'Range of franchise official prices and nearby shop prices')
                      : T('프랜차이즈 공식 가격 범위', 'Range of franchise official prices'))
    : i.official
    ? T('주변 가게 가격과 경기 평균을 합친 범위', 'Range of nearby shop prices and the Gyeonggi average')
    : T('주변 가게 가격 범위', 'Range of nearby shop prices');
  var head = nearby ? T('강남대 주변 참고 가격', 'Reference price near Kangnam Univ.') : T('프랜차이즈 공식 가격', 'Franchise official price');
  return '<section class="card" aria-label="' + esc(head) + '">' +
    '<div><b style="font-size:21px">' + esc(plName(i)) + '</b><div class="muted">' + esc(plOther(i)) + '</div></div>' +
    '<div style="display:flex;flex-direction:column;gap:4px"><span class="muted small">' + esc(head) + ' · ' + esc(plUnit(i)) + '</span>' +
    '<p class="pl-price">' + esc(plRange(i.refMin, i.refMax)) + '</p>' + plConvHtml(i) +
    '<span class="srcnote">' + esc(basis) + '</span></div>' +
    (stale ? '<div class="notice"><p>' + T('6개월 넘게 지난 가격 정보라 지금과 다를 수 있어요.', 'This price data is more than 6 months old and may be out of date.') + '</p></div>' : '') +
    plBrandHtml(i, brandId) +
    plLocalHtml(i) +
    (i.official || !i.brand.length ? plOfficialHtml(i) : '') +
    '<p class="srcnote" style="margin:0">' + T('참고용이에요. 실제 가격은 가게마다 달라요. 자료 수집일 ', 'For reference only. Actual prices vary by shop. Data collected ') + esc(plDate(plDay(i.retrievedOn))) + '</p>' +
    plReportsHtml(i) +
    '<button type="button" class="btn ghost sm" data-act="plsearch">' + T('다른 메뉴인가요?', 'Wrong item?') + '</button>' +
    '</section>';
}
function plMenuHtml(lines, brandId){
  if (!lines.length) return plMsg(T('메뉴를 찾지 못했어요', 'No dishes were found on this menu'), '', []);
  var known = lines.filter(function(l){ return l.id; }).length, rate = PL.rates && PL.rates.map[PL.currency];
  var usedBrand = brandId && lines.some(function(l){ return plBrandPrice(l.id ? PL.data.byId[l.id] : null, brandId); });
  var brandSrc = usedBrand ? PL.data.brands[brandId] : null;
  return '<h2 class="sec">' + T('메뉴판 가격 비교', 'Menu prices') + '</h2>' +
    (brandId ? '<span class="muted small">' + T('사진 속 브랜드: ', 'Brand in the photo: ') + '<b>' + esc(plBrandName(brandId)) + '</b></span>' : '') +
    (known * 2 < lines.length ? '<div class="notice"><p>' + T('지원하는 메뉴(' + PL.data.items.length + '개)가 아닌 메뉴가 많아 "가격 정보 없음"이 많을 수 있어요.', 'Many dishes here are outside the ' + PL.data.items.length + ' supported dishes, so some show no data.', '很多菜不在支持的 ' + PL.data.items.length + ' 道菜单内，可能会显示「无价格信息」。') + '</p></div>' : '') +
    '<ul class="qlist">' + lines.map(function(l){
      var i = l.id ? PL.data.byId[l.id] : null, bp = plBrandPrice(i, brandId);
      return '<li class="card" style="gap:6px"><b style="font-size:16px">' + esc(l.textKo) + '</b><span class="muted small">' + esc(l.nameEn) + '</span>' +
        (l.price ? '<span>' + T('메뉴판 가격 ', 'Menu: ') + esc(plKrw(l.price)) + '</span>' : '') +
        (bp ? '<span><b>' + esc(plBrandName(brandId) + ' ' + plPriceWord(brandId) + ' ') + esc(plKrw(bp.price)) + '</b> <span class="muted small">' + esc(bp.menu) + (bp.size ? ' · ' + esc(bp.size) : '') + '</span>' +
            (rate ? ' <span class="muted small">≈ ' + esc(plCur(bp.price * rate)) + '</span>' : '') + '</span>'
          : i ? '<span><b>' + (i.brand.length ? (i.local.length ? T('프랜차이즈·주변 ', 'Franchise & nearby ') : T('프랜차이즈 ', 'Franchise ')) : T('강남대 주변 ', 'Near campus ')) + esc(plRange(i.refMin, i.refMax)) + '</b> <span class="muted small">' + esc(plUnit(i)) + '</span>' +
          (rate ? ' <span class="muted small">≈ ' + esc(plConvRange(i.refMin, i.refMax, rate)) + '</span>' : '') + '</span>' : '') +
        (i && i.reports && i.reports.count >= 3 ? '<span class="small" style="color:var(--mt-fg)">' + T('학생 제보 중간값 ', 'Student median ') + esc(plKrw(i.reports.median)) + '</span>' : '') +
        plCompareChip(plCompare(i, l.price, l.unitMatches, brandId)) + '</li>';
    }).join('') + '</ul>' +
    '<p class="srcnote" style="margin:0">' + T('비교 기준: 강남대 주변 가게 가격과 경기 평균으로 만든 참고 범위의 ±10%. 공식 평균이 없고 주변 가게가 3곳 미만인 메뉴는 비교하지 않아요. 커피·치킨 같은 프랜차이즈 메뉴는 사진에서 알아본 브랜드의 공식 가격(정가·권장가)과 차액만 보여주고, 브랜드를 모르거나 공식 가격이 없으면 비교하지 않아요. 메뉴를 검색하면 가게별 가격과 출처를 볼 수 있어요.', 'Compared with the reference range (nearby shop prices and the Gyeonggi average) ±10%. Dishes without an official average and with fewer than 3 nearby shops are not compared. Franchise items such as coffee and chicken are compared only with the official (list or recommended) price of the brand seen in the photo, and not compared when no brand is seen or no official price exists. Search a dish to see shop prices and sources.') + '</p>' +
    '<p class="srcnote" style="margin:0">' + plSourceLink('official') + '<br>' + plSourceLink('local') +
      (brandSrc ? '<br><a href="' + esc(brandSrc.url) + '" target="_blank" rel="noopener">' + esc(T(plBrandName(brandId) + ' 공식 메뉴', plBrandName(brandId) + ' official menu', plBrandName(brandId) + ' 官方菜单')) + ' ↗</a>' : '') + '</p>';
}
function plResultHtml(){
  if (PL.status === 'processing') {
    return '<section class="card" style="align-items:center;text-align:center"><b>' + T('사진을 확인하고 있어요…', 'Checking the photo…') + '</b>' +
      '<span class="muted small">' + T('보통 5초 안팎이 걸려요', 'Usually takes about 5 seconds') + '</span></section>';
  }
  if (PL.status === 'failure') {
    var retry = PL.file && ['code', 'limit', 'limitall', 'toolarge'].indexOf(PL.failure) === -1;
    return plMsg(T('확인하지 못했어요', "Couldn't check the photo"), plFailText(PL.failure), retry ? [['plretry', T('다시 시도', 'Retry'), true]] : []);
  }
  var r = PL.result;
  if (!r) return '';
  if (r.kind === 'single') {
    var top = r.candidates[0];
    if (r.confirmed || top.conf >= PL.threshold) return plPriceCard(top.id, r.brand);
    return '<section class="card"><b style="font-size:17px">' + T('어떤 음식인지 확실하지 않아요', 'Not sure what this is') + '</b>' +
      '<span class="muted small">' + T('가장 비슷한 것을 고르면 가격을 보여줘요.', 'Pick the closest match to see its price.') + '</span>' +
      '<ul class="qlist">' + r.candidates.map(function(c){
        var i = PL.data.byId[c.id];
        return '<li><button type="button" class="qitem" data-act="plselect" data-id="' + esc(c.id) + '"><span class="t">' + esc(plName(i)) + '</span><span class="muted small">' + esc(plOther(i)) + '</span></button></li>';
      }).join('') + '</ul>' +
      '<button type="button" class="btn ghost sm" data-act="plsearch">' + T('직접 찾기', 'Search instead') + '</button></section>';
  }
  if (r.kind === 'menu') return plMenuHtml(r.lines, r.brand);
  if (r.kind === 'unsupported') {
    return plMsg(T('가격 정보 없음', 'No price data'),
      r.dish ? T(r.dish + '(으)로 보이지만 아직 가격 정보가 없어요.', 'We recognized ' + r.dish + ", but we don't have price data for it yet.", '看起来是' + r.dish + '，但暂无价格信息。')
             : T('이 음식은 아직 가격 정보가 없어요.', "We don't have price data for this dish yet."),
      [['plsearch', T('메뉴 직접 찾기', 'Search instead'), true]]);
  }
  if (r.kind === 'notfood') return plMsg(T('아직 지원하지 않아요', 'Not supported yet'), T('지금은 한국 음식·음료와 메뉴판만 확인할 수 있어요.', 'This version only checks Korean food, drinks and menus.'), []);
  return plMsg(T('사진을 읽지 못했어요', "Couldn't read the photo"), T('너무 어둡거나 흐리거나 음식이 없는 사진 같아요. 다시 찍어 주세요.', 'The photo may be too dark or blurry, or there is no food in it. Please try again.'), []);
}
function plCodeHtml(){
  if (PL.code && !PL.codeEditing) {
    return '<div class="row" style="background:var(--surface);border:1px solid var(--line)"><span class="t"><b>' + T('접속 코드 저장됨', 'Access code saved') + '</b>' +
      (PL.usage ? '<span class="muted small">' + T('오늘 ' + PL.usage.used + '/' + PL.usage.limit + '회 사용', 'Used ' + PL.usage.used + '/' + PL.usage.limit + ' today', '今天已使用 ' + PL.usage.used + '/' + PL.usage.limit + ' 次') + '</span>' : '') +
      '</span><button type="button" class="btn sm neutral" data-act="plcodechange">' + T('코드 변경', 'Change code') + '</button></div>';
  }
  return '<section class="card"><label for="plCode" class="legend">' + T('평가용 접속 코드', 'Access code') + '</label>' +
    '<span class="muted small" style="line-height:1.6">' + T('사진 인식은 비용이 드는 AI 기능이라 접속 코드가 필요해요. 코드는 이 기기에만 저장돼요.', 'Photo recognition uses a paid AI service, so an access code is required. It is saved only on this device.') + '</span>' +
    '<div style="display:flex;gap:8px"><input id="plCode" class="input" style="flex:1;min-width:0" autocomplete="off" autocapitalize="characters" spellcheck="false" value="' + esc(PL.code) + '">' +
    '<button type="button" class="btn" data-act="plcodesave">' + T('저장', 'Save') + '</button></div></section>';
}
export function plRenderSearchList(){
  var list = $('#plList');
  if (!list) return;
  if (!PL.data) { list.innerHTML = '<li class="empty">' + (PL.dataFailed ? esc(plFailText('data')) : T('메뉴를 불러오는 중이에요…', 'Loading dishes…')) + '</li>'; return; }
  var q = PL.query.trim().toLowerCase();
  var items = PL.data.items.filter(function(i){ return !q || i.nameEn.toLowerCase().indexOf(q) !== -1 || i.nameKo.indexOf(q) !== -1; });
  list.innerHTML = items.length ? items.map(function(i){
    return '<li><button type="button" class="qitem" data-act="plselect" data-id="' + esc(i.id) + '"><span class="t">' + esc(plName(i)) + '</span>' +
      '<span class="muted small">' + esc(plOther(i)) + ' · ' + esc(plRange(i.refMin, i.refMax)) + '</span></button></li>';
  }).join('') : '<li class="empty">' + T('맞는 메뉴가 없어요.', 'No matching dishes.') + '</li>';
}
export function renderPrice(){
  var body = $('#plBody');
  if (!body || S.screen !== 'pricecheck') return;
  if (!PL.code) PL.codeEditing = true;
  if (!PL.data && !PL.dataTried) {
    PL.dataTried = true;
    plEnsureData().then(function(){ PL.dataFailed = false; }, function(){ PL.dataFailed = true; PL.dataTried = false; })
      .then(function(){ if (S.screen === 'pricecheck') renderPrice(); });
  }
  if (PL.searching) {
    body.innerHTML = '<div class="field"><label for="plQ">' + T('메뉴 이름으로 찾기', 'Find the dish by name') + '</label>' +
      '<input id="plQ" class="input" type="search" autocomplete="off" placeholder="' + esc(T('예: 짬뽕, jjamppong', 'e.g. jjamppong, 짬뽕')) + '" value="' + esc(PL.query) + '"></div>' +
      '<ul class="qlist" id="plList"></ul>' +
      '<button type="button" class="btn neutral" data-act="plsearchclose">' + T('취소', 'Cancel') + '</button>';
    plRenderSearchList();
    return;
  }
  var busy = PL.status === 'processing';
  body.innerHTML =
    '<p class="muted" style="margin:0;font-size:14px;line-height:1.6">' + T('음식이나 메뉴판 사진을 찍으면 한국에서 보통 얼마인지 알려 드려요.', 'Take a photo of food or a menu to see what it usually costs in Korea.') + '</p>' +
    plCodeHtml() +
    '<div style="display:flex;gap:8px"' + (busy ? ' class="pl-busy" aria-disabled="true"' : '') + '>' +
      '<label class="btn" style="flex:1" for="plCam">' + T('사진 찍기', 'Take a photo') + '</label>' +
      '<label class="btn ghost" style="flex:1" for="plGal">' + T('앨범에서 선택', 'Choose photo') + '</label>' +
    '</div>' +
    '<input id="plCam" class="hidden" type="file" accept="image/*" capture="environment"' + (busy ? ' disabled' : '') + '>' +
    '<input id="plGal" class="hidden" type="file" accept="image/*"' + (busy ? ' disabled' : '') + '>' +
    '<p class="srcnote" style="margin:0">' + T('사진은 위치 정보를 지운 뒤 음식 인식에만 쓰고 저장하지 않아요.', 'Photos are used only to recognize the dish, without location data, and are not stored.') + '</p>' +
    '<div class="field"><span class="legend">' + T('내 나라 통화로 보기', 'Your currency') + '</span><div class="pick" role="group" aria-label="' + esc(T('환산 통화', 'Currency')) + '">' +
      Object.keys(PL.CUR).map(function(c){ return '<button type="button" data-act="plcur" data-v="' + c + '" aria-pressed="' + (PL.currency === c) + '">' + c + '</button>'; }).join('') +
    '</div></div>' +
    '<button type="button" class="textlink" style="align-self:flex-start" data-act="plsearch">' + T('사진 없이 메뉴 검색하기', 'Search dishes without a photo') + '</button>' +
    (PL.dataFailed ? '<div class="notice"><p>' + esc(plFailText('data')) + '</p></div>' : '') +
    (PL.photoUrl ? '<img class="pl-photo" src="' + PL.photoUrl + '" alt="' + esc(T('확인한 사진', 'Checked photo')) + '">' : '') +
    '<div aria-live="polite" style="display:flex;flex-direction:column;gap:12px">' + plResultHtml() + '</div>';
}
function plSaveDraft(){
  var p = $('#plRepPrice'), s = $('#plRepShop'), a = $('#plRepArea');
  if (p) PL.reportDraft = {price: p.value, shop: s ? s.value : '', area: a ? a.value : ''};
}
export const priceActions = {
  plcur: function(el){ plSaveDraft(); PL.currency = el.dataset.v; try { localStorage.setItem('pl_currency', PL.currency); } catch (e) {} renderPrice(); },
  plretry: function(){ if (PL.file) plRun(); },
  plsearch: function(){
    PL.searching = true; PL.query = ''; renderPrice();
    var q = $('#plQ'); if (q) q.focus();
    if (!PL.data) plEnsureData().then(plRenderSearchList, function(){ PL.dataFailed = true; plRenderSearchList(); });
  },
  plsearchclose: function(){ PL.searching = false; renderPrice(); },
  plselect: function(el){
    // 후보를 고른 경우에는 사진에서 알아본 브랜드를 유지한다. 검색으로 고르면 사진과 무관할 수 있어 유지하지 않는다.
    var keepBrand = !PL.searching && PL.result && PL.result.brand || null;
    PL.result = {kind: 'single', candidates: [{id: el.dataset.id, conf: 1}], confirmed: true, brand: keepBrand};
    PL.status = 'success'; PL.failure = null; PL.searching = false; PL.reportOpen = false;
    plLoadRates().then(function(){ if (S.screen === 'pricecheck') renderPrice(); });
    renderPrice();
  },
  plcodesave: function(){
    var v = ($('#plCode').value || '').trim();
    if (!v) { toast(T('접속 코드를 입력해 주세요', 'Enter the access code')); return; }
    PL.code = v; PL.codeEditing = false; PL.usage = null;
    try { localStorage.setItem('pl_access_code', v); } catch (e) {}
    if (PL.failure === 'code') { PL.status = 'idle'; PL.failure = null; }
    renderPrice();
    toast(T('접속 코드를 저장했어요', 'Access code saved'));
  },
  plcodechange: function(){ PL.codeEditing = true; renderPrice(); var c = $('#plCode'); if (c) { c.focus(); c.select(); } },
  plreportopen: function(){ PL.reportOpen = true; PL.reportMsg = null; renderPrice(); var p = $('#plRepPrice'); if (p) p.focus(); },
  plreportcancel: function(){ PL.reportOpen = false; PL.reportMsg = null; renderPrice(); },
  plreportsend: function(el){
    plSaveDraft();
    var id = el.dataset.id, d = PL.reportDraft, price = Number(d.price);
    if (!PL.code) { PL.codeEditing = true; PL.reportMsg = T('먼저 접속 코드를 저장해 주세요.', 'Save the access code first.'); renderPrice(); return; }
    if (!Number.isInteger(price) || price < 100 || price > 500000) {
      PL.reportMsg = T('금액은 100원에서 500,000원 사이의 숫자로 입력해 주세요.', 'Enter a whole amount between 100 and 500,000 won.');
      renderPrice(); return;
    }
    PL.reportBusy = true; PL.reportMsg = null; renderPrice();
    plApi('/api/reports', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Access-Code': PL.code},
      body: JSON.stringify({itemId: id, priceKrw: price, shopName: d.shop.trim() || null, area: d.area.trim() || null})
    }).then(function(r){
      if (r.status !== 201 || !r.body) throw plErrorFrom(r);
      PL.data.byId[id].reports = r.body.reports || PL.data.byId[id].reports;
      PL.reportOpen = false; PL.reportDraft = {price: '', shop: '', area: ''};
      toast(T('제보해 주셔서 고마워요', 'Thanks for your report'));
    }).catch(function(e){
      var k = (e && e.plFailure) || 'server';
      if (k === 'code') PL.codeEditing = true;
      PL.reportMsg = k === 'limit' ? T('오늘 이 코드로 보낼 수 있는 제보(30건)를 다 썼어요.', 'You reached today\'s report limit (30) for this code.') :
        k === 'bad' ? T('입력을 확인해 주세요. 가게 이름은 40자, 지역은 20자까지예요.', 'Check your input. Shop name up to 40 and area up to 20 characters.') : plFailText(k);
    }).then(function(){ PL.reportBusy = false; if (S.screen === 'pricecheck') renderPrice(); });
  }
};
