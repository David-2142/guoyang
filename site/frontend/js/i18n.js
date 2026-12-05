// 한국어/영어 전환과 언어별 문구 고르기

import { $, $$, toast } from './dom.js';
import { CAT_LABEL_EN } from './content.js';
import { render } from './render.js';
import { S } from './state.js';

export function T(ko, en){ return S.lang === 'en' ? en : ko; }

// pick(obj,'title') → title_en (English mode, if present) else title_ko / title
export function pick(o, base){
  if (!o) return null;
  var ko = o[base + '_ko'] != null ? o[base + '_ko'] : o[base];
  if (S.lang === 'en' && o[base + '_en'] != null) return o[base + '_en'];
  return ko == null ? null : ko;
}

export function catLabel(c){ return S.lang === 'en' && CAT_LABEL_EN[c] ? CAT_LABEL_EN[c] : c; }

export function scopeLabel(s){
  if (s === 'kangnam_yongin') return T('강남대·용인 한정', 'Kangnam Univ. / Yongin');
  if (s === 'south_korea') return T('한국 공통', 'All of Korea');
  return s || '';
}

export function scopeLabelKo(s){ return s === 'kangnam_yongin' ? '강남대·용인' : s === 'south_korea' ? '한국 공통' : (s || ''); }

// HTML에 data-en / data-en-ph 로 적어 둔 고정 문구를 현재 언어로 바꾼다
export function applyStatic(){
  document.documentElement.lang = S.lang;
  $$('[data-en]').forEach(function(el){
    if (el.dataset.ko === undefined) el.dataset.ko = el.textContent;
    el.textContent = S.lang === 'en' ? el.dataset.en : el.dataset.ko;
  });
  $$('[data-en-ph]').forEach(function(el){
    if (el.dataset.koPh === undefined) el.dataset.koPh = el.placeholder;
    el.placeholder = S.lang === 'en' ? el.dataset.enPh : el.dataset.koPh;
  });
}

export function setLang(l){
  S.lang = l;
  $$('[data-act="lang"]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.lang === l)); });
  var t = $('#langToggle');
  t.textContent = l === 'en' ? '한국어' : 'EN';
  t.setAttribute('aria-label', l === 'en' ? '한국어로 보기' : 'Switch to English');
  render();
  toast(l === 'en' ? 'Guides, cards and contacts are now in English (Q&A stays Korean in this mockup)' : '한국어로 보고 있어요');
}

export const langActions = {
  lang: function(el){ setLang(el.dataset.lang); },
  langtoggle: function(){ setLang(S.lang === 'en' ? 'ko' : 'en'); }
};
