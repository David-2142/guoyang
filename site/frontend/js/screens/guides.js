// 가이드 목록(카테고리별)과 가이드 상세 화면

import { CARD_INFO, GUIDE_CARD } from '../cards.js';
import { D, GUIDES, SOURCES } from '../content.js';
import { $, esc } from '../dom.js';
import { T, catLabel, langAttr, pick, pickInfo, pickListInfo, scopeLabel, zhNoticeHtml } from '../i18n.js';
import { go, openGuide } from '../nav.js';
import { meaningHtml, phLabel, tokens, fillHtml } from '../phrase.js';
import { S } from '../state.js';
import { guideItem } from './home.js';

export function renderGList(){
  if (!S.cat) return;
  $('#glistTitle').textContent = catLabel(S.cat);
  var priceEntry = (S.cat === '가격차이' || S.cat === '식사') ?
    '<li><button type="button" class="qitem" data-act="open" data-screen-to="pricecheck" style="background:var(--accent-soft);border-color:#C9D6F5">' +
      '<span class="t" style="color:var(--accent)">' + T('사진으로 보통 가격 확인하기', 'Check typical prices with a photo') + '</span>' +
      '<span class="d">' + T('음식이나 메뉴판을 찍으면 한국에서 보통 얼마인지 알려줘요.', 'Snap food or a menu to see what it usually costs in Korea.') + '</span>' +
    '</button></li>' : '';
  $('#glist').innerHTML = priceEntry + D.guides.filter(function(g){ return g.category === S.cat; }).map(function(g){ return guideItem(g, false); }).join('');
}

export function renderGuide(){
  var g = GUIDES[S.guideId]; if (!g) return;
  $('#guideCat').textContent = catLabel(g.category);
  var title = pickInfo(g, 'title'), action = pickInfo(g, 'action');
  var prepI = pickListInfo(g, 'prep'), stepsI = pickListInfo(g, 'steps');
  var prep = prepI.list, steps = stepsI.list;
  var h = '<div><div class="chips" style="margin-bottom:8px"><span class="chip">' + esc(catLabel(g.category)) + '</span><span class="chip outline">' + esc(scopeLabel(g.scope)) + '</span></div>' +
    '<h2 style="margin:0 0 6px;font-size:22px;line-height:1.4" lang="' + langAttr(title.fallback) + '">' + esc(title.text) + '</h2>' +
    '<span class="muted" style="font-size:13px">' + T('마지막 확인 ', 'Last checked ') + esc(g.reviewed_on || T('미확인', 'not verified')) + '</span></div>';
  if (S.lang === 'en' && !g.action_en) h += '<div class="notice"><p>English translation is not ready yet. Showing Korean.</p></div>';
  h += zhNoticeHtml(g, title.fallback || action.fallback || (prep && prepI.fallback) || (steps && stepsI.fallback));
  h += '<section class="card"><h2 class="sec">' + T('이렇게 하세요', 'What to do') + '</h2><p style="margin:0;font-size:15px;line-height:1.75" lang="' + langAttr(action.fallback) + '">' + esc(action.text) + '</p></section>';
  if (prep) h += '<section class="card"><h2 class="sec">' + T('준비물', 'What to bring') + '</h2><ul class="prep" lang="' + langAttr(prepI.fallback) + '">' +
    prep.map(function(p){ return '<li>' + esc(p) + '</li>'; }).join('') + '</ul></section>';
  if (steps) h += '<section class="card"><h2 class="sec">' + T('순서', 'Steps') + '</h2><ol class="steps" lang="' + langAttr(stepsI.fallback) + '">' +
    steps.map(function(s){ return '<li>' + stepHtml(s) + '</li>'; }).join('') + '</ol></section>';
  if (g.show_phrase_ko) {
    var toks = tokens(g.show_phrase_ko), vals = S.fill[g.id] || (S.fill[g.id] = {});
    h += '<section class="card"><h2 class="sec">' + T('한국어로 보여주기', 'Show this in Korean') + '</h2>';
    if (toks.length) {
      h += '<p class="muted small" style="margin:0;line-height:1.6">' + T('빈칸을 채우면 아래 문장에 바로 들어가요. 영어로 써도 돼요.', 'Fill in the blanks. They go straight into the Korean sentence. English is OK.') + '</p>' +
        toks.map(function(t, i){
          return '<div class="field"><label for="ph' + i + '" style="font-size:13px">' + esc(phLabel(t)) + '</label>' +
            '<input id="ph' + i + '" class="input" type="text" data-fill="' + esc(t.key) + '" value="' + esc(vals[t.key] || '') + '" autocomplete="off"></div>';
        }).join('');
    }
    h += '<p lang="ko" id="phKo" style="margin:0;font-size:16px;font-weight:700;line-height:1.6">' + fillHtml(g.show_phrase_ko, vals) + '</p>' +
      meaningHtml(g, vals, 'guide') +
      '<button type="button" class="btn" data-act="show">' + T('직원에게 크게 보여주기', 'Show full screen to staff') + '</button>';
    // 빈칸에 영어를 쓰면 한국어 문장에 영어가 섞이므로, 선택형 카드가 있는 가이드는 카드로 안내
    var ct = GUIDE_CARD[g.id];
    if (ct) h += '<button type="button" class="btn ghost" data-act="mycard" data-type="' + ct + '">' +
      T('한국어를 몰라도 골라서 만들기 · ', 'Build it by tapping choices · ') + esc(T(CARD_INFO[ct].ko, CARD_INFO[ct].en)) + T(' 카드', ' card') + '</button>';
    h += '</section>';
  }
  var links = (g.source_ids || []).map(function(id){
    var s = SOURCES[id]; if (!s) return '';
    return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(pick(s, 'title')) + '</a>';
  }).join('');
  h += '<div class="notice" style="flex-direction:column"><p>' +
    T('일반 안내예요. 개인 상황이나 시기에 따라 다를 수 있으니 아래 공식 출처에서 꼭 확인하세요.', 'This is general guidance. Details can change by situation or date — always check the official sources below.') +
    '</p>' + (links ? '<div class="official">' + links + '</div>' : '<p><b>' + T('출처 없음', 'No source') + '</b></p>') + '</div>';
  h += '<button type="button" class="btn ghost" data-act="ask">' + T('여기서 답을 못 찾았어요 · 질문하기', "Didn't find an answer? Ask a question") + '</button>';
  $('#guideBody').innerHTML = h;
}

// "제목: 설명" 형식이면 제목을 굵게 (중국어는 전각 콜론 "：")
function stepHtml(s){
  var m = /: |：/.exec(s), i = m ? m.index : -1;
  return i > 0 && i < 40 ? '<b>' + esc(s.slice(0, i)) + '</b><br>' + esc(s.slice(i + m[0].length)) : esc(s);
}

// 가이드 빈칸 입력: 다시 그리지 않고 미리보기만 갱신
export function onFillInput(key, value){
  (S.fill[S.guideId] = S.fill[S.guideId] || {})[key] = value.trim();
}

export const guideActions = {
  cat: function(el){ S.cat = el.dataset.name; go('glist'); },
  openguide: function(el){ openGuide(el.dataset.id); },
  show: function(){ S.showKind = 'guide'; go('show'); }
};
