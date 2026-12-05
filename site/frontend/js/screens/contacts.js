// 연락처 화면: 전화 상담·신고, 학교·주변 기관 (캠퍼스 탭도 contactCard 를 쓴다)

import { D, SOURCES } from '../content.js';
import { $, esc } from '../dom.js';
import { S } from '../state.js';
import { T, hasZh, langAttr, pick, pickInfo, zhNoticeHtml } from '../i18n.js';

// 번역 필드 한 줄: 중국어가 없어 한국어로 대신 보여주면 lang="ko"
function tx(o, base){
  var i = pickInfo(o, base);
  return i.text ? '<span lang="' + langAttr(i.fallback) + '">' + esc(i.text) + '</span>' : '';
}

export function contactCard(c){
  var rows = [];
  function row(label, val){ if (val) rows.push('<dt>' + label + '</dt><dd>' + val + '</dd>'); }
  var phones = [];
  if (c.phone) phones.push('<a href="tel:' + esc(c.phone.replace(/[^0-9]/g, '')) + '">' + esc(c.phone) + '</a>');
  if (c.alternate_phone) phones.push('<a href="tel:' + esc(c.alternate_phone.replace(/[^0-9]/g, '')) + '">' + esc(c.alternate_phone) + '</a>' + (c.alternate_extension ? ' (' + T('내선 ', 'ext. ') + esc(c.alternate_extension) + ')' : ''));
  if (c.phone_range_display) phones.push(esc(c.phone_range_display));
  row(T('전화', 'Phone'), phones.join('<br>'));
  if (c.email) row(T('이메일', 'Email'), '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>');
  row(T('위치', 'Location'), c.location_detail ? tx(c, 'location_detail') : tx(c, 'address'));
  row(T('운영 시간', 'Hours'), c.hours ? tx(c, 'hours') : tx(c, 'hours_as_listed'));
  row(T('외국어', 'Languages'), c.foreign_language_support ? tx(c, 'foreign_language_support') : esc(T('미확인', 'Not verified')));
  row(T('참고', 'Note'), c.detail_ko ? tx(c, 'detail') : tx(c, 'service'));
  var src = (c.source_ids || []).map(function(id){ var s = SOURCES[id]; return s ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(pick(s, 'title')) + '</a>' : ''; }).filter(Boolean).join(' · ');
  var routeBtn = c.address_ko ? '<button type="button" class="btn sm ghost" style="align-self:flex-start" data-act="routeto" data-id="' + esc(c.id) + '">' + T('지도에서 길찾기', 'Directions on map') + '</button>' : '';
  var name = pickInfo(c, 'name');
  var unchecked = S.lang === 'zh' && hasZh(c) && c.zh_reviewed !== true && !S.showOriginal;
  return '<article class="card contact"><h3 lang="' + langAttr(name.fallback) + '">' + esc(name.text) + '</h3>' + (unchecked ? '<span class="chip warn" style="align-self:flex-start">检查前译文</span>' : '') + '<dl class="info">' + rows.join('') + '</dl>' + routeBtn +
    (src ? '<span class="srcnote">' + T('출처: ', 'Source: ') + src + ' · ' + T('확인 ', 'checked ') + esc(c.reviewed_on || T('미확인', 'not verified')) + '</span>' : '') + '</article>';
}

export function renderContacts(){
  var calls = D.contacts.filter(function(c){ return c.id.indexOf('contact.') === 0; });
  var places = D.contacts.filter(function(c){ return c.id.indexOf('contact.') !== 0; });
  var anyFallback = D.contacts.some(function(c){ return !hasZh(c); });
  $('#contactsBody').innerHTML = zhNoticeHtml(null, anyFallback) +
    '<h2 class="sec">' + T('전화 상담·신고', 'Hotlines') + '</h2>' + calls.map(contactCard).join('') +
    '<h2 class="sec">' + T('학교·주변 기관', 'Campus & nearby') + '</h2>' + places.map(contactCard).join('') +
    '<p class="srcnote" style="margin:0">' + T('“미확인”은 정보가 없다는 뜻이지, 지원하지 않는다는 뜻이 아니에요.', '“Not verified” means we have no info yet — not that the service is unavailable.') + '</p>';
}
