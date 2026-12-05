// 직원·기사님에게 크게 보여주는 화면: 가이드 문장 / 보여주기 카드 / 지도 도착지

import { cardData } from '../cards.js';
import { GUIDES } from '../content.js';
import { $, esc } from '../dom.js';
import { T } from '../i18n.js';
import { enToKoFor, fillHtml, tokens } from '../phrase.js';
import { S } from '../state.js';
import { M } from './campus-map.js';

const HR = '<hr style="border:none;border-top:1px solid var(--line);margin:8px 0;width:100%">';

export function renderShow(){
  if (S.showKind === 'dest') {
    var p = M.dest; if (!p) return;
    $('#showBody').innerHTML = '<p class="phrase-ko" lang="ko">' + esc(p.name) + '</p>' +
      (p.addr ? '<p class="showline" lang="ko">' + esc(p.addr) + '</p>' : '') +
      '<p class="showline" lang="ko">여기로 가 주세요.</p>' + HR +
      '<p class="phrase-en" lang="en">Please take me here.</p>';
    return;
  }
  if (S.showKind === 'card') {
    var d = cardData(S.cardType);
    $('#showBody').innerHTML = '<p class="showline" lang="ko">' + esc(d.headKo) + '</p>' +
      '<dl class="showlist" lang="ko">' + d.rows.map(function(r){ return '<dt>' + esc(r.ko) + '</dt><dd>' + esc(r.v) + '</dd>'; }).join('') + '</dl>' +
      d.linesKo.map(function(l){ return '<p class="showline" lang="ko">' + esc(l) + '</p>'; }).join('') + HR +
      '<p class="phrase-en" lang="en">' + esc(d.headEn) + '</p>' +
      d.rows.map(function(r){ return '<p class="phrase-en" lang="en">' + esc(r.en) + ': ' + esc(r.vEn) + '</p>'; }).join('') +
      d.linesEn.map(function(l){ return '<p class="phrase-en" lang="en">' + esc(l) + '</p>'; }).join('');
    return;
  }
  var g = GUIDES[S.guideId]; if (!g || !g.show_phrase_ko) return;
  var vals = S.fill[g.id] || {};
  var left = tokens(g.show_phrase_ko).some(function(t){ return !vals[t.key]; });
  $('#showBody').innerHTML = '<p class="phrase-ko" lang="ko">' + fillHtml(g.show_phrase_ko, vals) + '</p>' +
    (g.show_phrase_en ? HR + '<p class="phrase-en" lang="en">' + fillHtml(g.show_phrase_en, vals, enToKoFor(g)) + '</p>' : '') +
    (left ? '<p class="srcnote">' + T('채우지 않은 [ ] 부분은 직접 말하거나 손가락으로 가리켜 주세요.', 'For blanks you did not fill, say or point to your answer.') + '</p>' : '');
}
