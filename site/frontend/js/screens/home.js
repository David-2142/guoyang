// 홈 화면: 가이드 검색, 긴급 연락처, 방문 준비 바로가기, 보여주기 카드, 처음이라면 여기부터
// (가이드 탭의 카테고리 목록 #cats 도 여기서 그린다)

import { CARD_INFO } from '../cards.js';
import { CATS, CAT_LABEL_EN, CAT_LABEL_ZH, CONTACTS, D, GUIDES } from '../content.js';
import { $, esc } from '../dom.js';
import { T, catLabel, pick, scopeLabel } from '../i18n.js';

// 홈 "은행·휴대폰·병원 가기 전에": 유학생 설문(23명, 2026-11) '먼저 만들 기능' 1위
// 정보 찾기 어려웠던 분야 1위(병원·약국·보험, 은행·휴대폰·교통 각 7건)
const VISIT = [
  {id: 'daily.bank', ko: '은행', en: 'Bank', subKo: '계좌·카드 만들기', subEn: 'Account & card'},
  {id: 'daily.phone', ko: '휴대폰', en: 'Phone', subKo: '개통·본인인증', subEn: 'Plan & ID check'},
  {id: 'health.find', ko: '병원·약국', en: 'Clinic & pharmacy', subKo: '찾기·외국어 응대', subEn: 'Find one · language help'},
  {id: 'health.insurance', ko: '보험·진료비', en: 'Insurance & costs', subKo: '적용 여부·예상 비용', subEn: 'Coverage · expected cost'}
];
// 홈 "처음이라면 여기부터": 설문에서 많이 막힌 순서 (체류 체크리스트·수업 행정·식단)
// 아르바이트·시간제취업 안내는 체류자격마다 조건이 달라 앱에서 다루지 않는다
const POPULAR = ['arrival.checklist', 'stay.registration', 'school.course', 'food.diet'];

// 가이드 목록 한 줄 (홈·가이드 목록·캠퍼스 탭이 같이 쓴다)
export function guideItem(g, withCat){
  return '<li><button type="button" class="qitem" data-act="openguide" data-id="' + esc(g.id) + '">' +
    '<span class="chips">' + (withCat ? '<span class="chip">' + esc(catLabel(g.category)) + '</span>' : '') +
    '<span class="chip outline">' + esc(scopeLabel(g.scope)) + '</span></span>' +
    '<span class="t">' + esc(pick(g, 'title')) + '</span><span class="d">' + esc(pick(g, 'action')) + '</span></button></li>';
}

function searchGuides(q){
  q = q.trim().toLowerCase(); if (!q) return [];
  var terms = [q];
  // search_terms: 동의어 묶음. 'arc'로 찾아도 '외국인등록증'이 들어간 가이드가 나오게
  (D.search_terms || []).forEach(function(group){
    if (group.some(function(t){ return t.toLowerCase().indexOf(q) !== -1; }))
      group.forEach(function(t){ terms.push(t.toLowerCase()); });
  });
  // 영어 검색어는 단어 시작에서만 맞춘다 ('arc'가 'search'에 걸리지 않게). 한글은 부분 일치.
  var matchers = terms.map(function(t){
    if (/^[\x00-\x7f]+$/.test(t)) { var re = new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); return function(h){ return re.test(h); }; }
    return function(h){ return h.indexOf(t) !== -1; };
  });
  return D.guides.filter(function(g){
    var hay = [g.title_ko, g.action_ko, g.show_phrase_ko, g.title_en, g.action_en, g.title_zh, g.action_zh, g.category, CAT_LABEL_EN[g.category], CAT_LABEL_ZH[g.category]].join(' ').toLowerCase();
    return matchers.some(function(m){ return m(hay); });
  });
}

export function renderHome(){
  var q = ($('#guideSearch').value || '').trim();
  $('#resultSec').classList.toggle('hidden', !q);
  $('#popSec').classList.toggle('hidden', !!q);
  $('#quickSec').classList.toggle('hidden', !!q);
  $('#visitSec').classList.toggle('hidden', !!q);
  $('#visitCards').innerHTML = VISIT.map(function(v){
    if (!GUIDES[v.id]) return '';
    return '<button type="button" class="cat" data-act="openguide" data-id="' + esc(v.id) + '"><b>' + esc(T(v.ko, v.en)) + '</b><span>' + esc(T(v.subKo, v.subEn)) + '</span></button>';
  }).join('');
  $('#popular').innerHTML = POPULAR.map(function(id){ return GUIDES[id]; }).filter(Boolean).map(function(g){ return guideItem(g, true); }).join('');
  $('#quickCards').innerHTML = ['addr', 'med', 'diet'].map(function(t){
    var i = CARD_INFO[t];
    return '<button type="button" class="cat" data-act="mycard" data-type="' + t + '"><b>' + esc(T(i.ko, i.en)) + '</b><span>' + esc(T(i.subKo, i.subEn)) + '</span></button>';
  }).join('');
  if (q) {
    var res = searchGuides(q);
    $('#resTitle').textContent = T('검색 결과 ' + res.length + '개', res.length + ' results', '搜索结果 ' + res.length + ' 条');
    $('#results').innerHTML = res.length ? res.map(function(g){ return guideItem(g, true); }).join('') :
      '<li class="empty">' + T('검색 결과가 없어요. 질문하기를 이용해 보세요.', 'No results. Try asking a question.') + '</li>';
  }
  $('#cats').innerHTML = CATS.map(function(c){
    var n = D.guides.filter(function(g){ return g.category === c; }).length;
    return '<button type="button" class="cat" data-act="cat" data-name="' + esc(c) + '"><b>' + esc(catLabel(c)) + '</b><span>' + T('가이드 ' + n + '개', n + (n > 1 ? ' guides' : ' guide'), n + ' 篇指南') + '</span></button>';
  }).join('');
  var emg = ['contact.police', 'contact.fire_ems', 'contact.immigration'].map(function(id){ return CONTACTS[id]; }).filter(Boolean);
  var oia = CONTACTS['place.oia'];
  $('#emgList').innerHTML = emg.map(function(c){
    return '<a href="tel:' + esc(c.phone) + '">' + esc(pick(c, 'name')) + ' <span>' + esc(c.phone) + '</span></a>';
  }).join('') + (oia && oia.email ? '<a href="mailto:' + esc(oia.email) + '">' + esc(pick(oia, 'name')) + ' <span>' + T('이메일', 'Email') + '</span></a>' : '') +
    '<button type="button" class="textlink" style="align-self:center" data-act="open" data-screen-to="contacts">' + T('전체 연락처 보기', 'See all contacts') + '</button>';
}

export const homeActions = {
  emergency: function(el){
    var open = el.getAttribute('aria-expanded') === 'true';
    el.setAttribute('aria-expanded', String(!open));
    $('#emgList').classList.toggle('hidden', open);
  }
};
