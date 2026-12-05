// 한국어 / English / 中文 전환과 언어별 문구 고르기
// - 화면 문구: T(ko, en[, zh]). 中文은 zh 인자 → ZH_UI[ko] → ko 순서 (i18n-zh.js)
// - 콘텐츠: pick(obj, 'title') → title_<lang>, 없으면 title_ko / title (中文 번역이 없으면 한국어 원문)

import { $, $$, toast } from './dom.js';
import { CAT_LABEL_EN, CAT_LABEL_ZH } from './content.js';
import { ZH_UI } from './i18n-zh.js';
import { LANGS, htmlLang } from './lang-pick.js';
import { render } from './render.js';
import { S } from './state.js';

var warned = {};
function zhOf(ko){
  if (Object.prototype.hasOwnProperty.call(ZH_UI, ko)) return ZH_UI[ko];
  if (!warned[ko] && typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    warned[ko] = true;
    console.warn('[zh] missing UI string:', ko);
  }
  return ko;
}

/** 화면 고정 문구. 문장 안에 숫자가 들어가는 등 사전으로 못 찾는 문구는 zh 를 직접 넘긴다. */
export function T(ko, en, zh){
  if (S.lang === 'en') return en;
  if (S.lang === 'zh') return zh != null ? zh : zhOf(ko);
  return ko;
}

/** 영어 모드에서도 한국어로 두던 문구(커뮤니티 목업 등): 中文에서만 사전으로 바꾸고, 그 밖에는 한국어 그대로 */
export function Z(ko){ return S.lang === 'zh' ? zhOf(ko) : ko; }

// 콘텐츠의 한국어 원문 값: base_ko, 없으면 base (연락처의 hours·location_detail 처럼 _ko 없이 저장된 값)
function koOf(o, base){ return o[base + '_ko'] != null ? o[base + '_ko'] : (o[base] != null ? o[base] : null); }
// "한국어 원문 보기"를 켠 中文 화면은 콘텐츠만 한국어로 보여준다
function contentLang(){ return S.lang === 'zh' && S.showOriginal ? 'ko' : S.lang; }

/** pick(obj,'title') → 현재 언어 값, 없으면 한국어 원문 */
export function pick(o, base){ return pickInfo(o, base).text; }

/** { text, fallback }: fallback = 현재 언어 번역이 없어 한국어 원문을 보여주는지 */
export function pickInfo(o, base){
  if (!o) return { text: null, fallback: false };
  var ko = koOf(o, base), l = contentLang();
  if (l !== 'ko' && o[base + '_' + l] != null) return { text: o[base + '_' + l], fallback: false };
  return { text: ko, fallback: l !== 'ko' && ko != null };
}

/** 준비물·단계 같은 목록: 목록 전체를 한 단위로 고른다 (항목별로 섞지 않는다) */
export function pickList(o, key){
  var l = contentLang();
  var list = (l !== 'ko' && o[key + '_' + l]) || o[key + '_ko'];
  return Array.isArray(list) && list.length ? list : null;
}
export function pickListInfo(o, key){
  var l = contentLang(), own = l !== 'ko' && Array.isArray(o[key + '_' + l]);
  return { list: pickList(o, key), fallback: l !== 'ko' && !own && Array.isArray(o[key + '_ko']) };
}

/** 中文 모드에서 이 항목에 중국어 번역이 하나라도 있는지 */
export function hasZh(o){ return !!o && Object.keys(o).some(function(k){ return /_zh$/.test(k) && o[k] != null; }); }

export function catLabel(c){
  if (S.lang === 'en' && CAT_LABEL_EN[c]) return CAT_LABEL_EN[c];
  if (S.lang === 'zh' && CAT_LABEL_ZH[c]) return CAT_LABEL_ZH[c];
  return c;
}

export function scopeLabel(s){
  if (s === 'kangnam_yongin') return T('강남대·용인 한정', 'Kangnam Univ. / Yongin');
  if (s === 'south_korea') return T('한국 공통', 'All of Korea');
  return s || '';
}

export function scopeLabelKo(s){ return s === 'kangnam_yongin' ? '강남대·용인' : s === 'south_korea' ? '한국 공통' : (s || ''); }

/** 날짜: ko 2026년 12월 5일 / en Dec 5, 2026 / zh 2026年12月5日. opt.year=false 이면 월·일만 */
export function fmtDate(d, opt){
  var withYear = !opt || opt.year !== false;
  if (S.lang === 'en') return d.toLocaleDateString('en-US', withYear ? {year: 'numeric', month: 'short', day: 'numeric'} : {month: 'short', day: 'numeric'});
  if (S.lang === 'zh') return (withYear ? d.getFullYear() + '年' : '') + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  return (withYear ? d.getFullYear() + '년 ' : '') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
}

/** 화면 요소의 lang 속성 값 (번역이 없어 한국어로 대신 보여주면 ko) */
export function langAttr(fallback){ return fallback ? 'ko' : htmlLang(contentLang()); }

/** 中文 콘텐츠 화면 위쪽 안내: 원문 우선 + 원문 보기 전환 + 검수 전 표시 (contracts/ui-language.md) */
export function zhNoticeHtml(item, anyFallback){
  if (S.lang !== 'zh') return '';
  var h = '<div class="notice zh-notice" style="flex-direction:column;gap:6px"><p lang="zh-CN">本内容为译文，如有出入以韩文原文为准。' +
    (item && hasZh(item) && item.zh_reviewed !== true ? ' <span class="chip warn">检查前译文</span>' : '') + '</p>' +
    (anyFallback && !S.showOriginal ? '<p lang="zh-CN">该部分暂无中文翻译，显示韩文原文。</p>' : '') +
    '<button type="button" class="btn sm ghost" style="align-self:flex-start" data-act="toggleoriginal" aria-pressed="' + String(!!S.showOriginal) + '">' +
    (S.showOriginal ? '查看中文译文' : '查看韩文原文') + '</button></div>';
  return h;
}

// HTML에 data-en / data-en-ph 로 적어 둔 고정 문구를 현재 언어로 바꾼다 (中文은 한국어 문구로 사전을 찾는다)
export function applyStatic(){
  document.documentElement.lang = htmlLang(S.lang);
  $$('[data-en]').forEach(function(el){
    if (el.dataset.ko === undefined) el.dataset.ko = el.textContent;
    el.textContent = T(el.dataset.ko, el.dataset.en);
  });
  $$('[data-en-ph]').forEach(function(el){
    if (el.dataset.koPh === undefined) el.dataset.koPh = el.placeholder;
    el.placeholder = T(el.dataset.koPh, el.dataset.enPh);
  });
  syncLangControls();
}

var SHORT = {ko: '한', en: 'EN', zh: '中'};
var NAME = {ko: '한국어', en: 'English', zh: '中文'};
function syncLangControls(){
  $$('[data-act="lang"]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.lang === S.lang)); });
  var t = $('#langToggle');
  if (t) {
    t.textContent = SHORT[S.lang];
    t.setAttribute('aria-label', T('화면 언어: ', 'App language: ') + NAME[S.lang]);
  }
}

function setMenu(open){
  var t = $('#langToggle'), m = $('#langMenu');
  if (!t || !m) return;
  t.setAttribute('aria-expanded', String(open));
  m.classList.toggle('hidden', !open);
  if (open) { var cur = m.querySelector('[aria-pressed="true"]'); if (cur) cur.focus(); }
}
export function closeLangMenu(refocus){
  var m = $('#langMenu');
  if (!m || m.classList.contains('hidden')) return;
  setMenu(false);
  if (refocus) $('#langToggle').focus();
}

export function setLang(l){
  if (LANGS.indexOf(l) === -1) return;
  S.lang = l;
  S.showOriginal = false;
  try { localStorage.setItem('lang', l); } catch (e) { /* 저장할 수 없으면 이번 방문에만 적용 */ }
  setMenu(false);
  applyStatic();
  render();
  toast(l === 'en' ? 'Guides, cards and contacts are now in English (Q&A stays Korean in this mockup)' :
        l === 'zh' ? '已切换为中文（社区问答内容保持原文）' : '한국어로 보고 있어요');
}

export const langActions = {
  lang: function(el){ setLang(el.dataset.lang); },
  langtoggle: function(){ setMenu($('#langToggle').getAttribute('aria-expanded') !== 'true'); },
  toggleoriginal: function(){ S.showOriginal = !S.showOriginal; render(); }
};
