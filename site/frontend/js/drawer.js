/* 사이드 메뉴 + 오늘의 MZ 단어
   단어는 날짜로 골라서 하루 동안 같은 단어가 보인다. '다른 단어 보기'는 이 기기에서만 넘겨 본다. */

import { D } from './content.js';
import { $, esc } from './dom.js';
import { T, fmtDate, pick } from './i18n.js';
import { S } from './state.js';

function todayIndex(){
  var d = new Date();
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

export function renderWord(){
  var words = D.slang_words, n = words.length;
  if (!n) return;
  var i = ((todayIndex() + S.wordOffset) % n + n) % n, w = words[i];
  var dateLabel = fmtDate(new Date(), {year: false});
  // 뜻·예문 번역 줄: 中文이면 중국어(없으면 영어), 그 밖에는 영어. 단어와 한국어 예문은 그대로
  var zh = S.lang === 'zh' && w.meaning_zh, tl = zh ? 'zh-CN' : 'en';
  $('#mzWord').innerHTML =
    '<div class="kicker"><span>' + (S.wordOffset ? T('MZ 단어 더 보기', 'More MZ slang') : T('오늘의 MZ 단어', 'MZ slang of the day')) + '</span><span>' + esc(dateLabel) + '</span></div>' +
    '<p class="w" lang="ko">' + esc(w.word) + '</p>' +
    (w.full_form ? '<p class="full" lang="ko">' + esc(w.full_form) + '</p>' : '') +
    '<p class="mean" lang="ko">' + esc(w.meaning_ko) + '</p>' +
    '<p class="mean muted" lang="' + tl + '">' + esc(zh ? w.meaning_zh : w.meaning_en) + '</p>' +
    '<p class="ex"><span lang="ko" style="color:var(--text)">' + esc(w.example_ko) + '</span><span lang="' + tl + '">' + esc(zh && w.example_zh ? w.example_zh : w.example_en) + '</span></p>' +
    (w.tip_ko ? '<p class="tip">⚠ ' + esc(pick(w, 'tip')) + '</p>' : '') +
    '<div style="display:flex;gap:6px">' +
      '<button type="button" class="btn ghost sm" style="flex:1" data-act="nextword">' + T('다른 단어 보기', 'Another word') + '</button>' +
      (S.wordOffset ? '<button type="button" class="btn ghost sm" data-act="todayword">' + T('오늘 단어', 'Today') + '</button>' : '') +
    '</div>';
}

export function openDrawer(){
  renderWord();
  $('#drawer').classList.add('open'); $('#drawer').removeAttribute('inert');
  $('#drawerBg').classList.add('open');
  $('#drawerBtn').setAttribute('aria-expanded', 'true');
  $('#drawerClose').focus();
}

export function closeDrawer(refocus){
  if (!$('#drawer').classList.contains('open')) return;
  $('#drawer').classList.remove('open'); $('#drawer').setAttribute('inert', '');
  $('#drawerBg').classList.remove('open');
  $('#drawerBtn').setAttribute('aria-expanded', 'false');
  if (refocus) $('#drawerBtn').focus();
}

export const drawerActions = {
  draweropen: function(){ openDrawer(); },
  drawerclose: function(){ closeDrawer(true); },
  nextword: function(){ S.wordOffset++; renderWord(); },
  todayword: function(){ S.wordOffset = 0; renderWord(); }
};
