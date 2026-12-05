// 직원·기사님에게 크게 보여주는 화면: 가이드 문장 / 보여주기 카드 / 지도 도착지

import { cardData } from '../cards.js';
import { GUIDES } from '../content.js';
import { $, esc } from '../dom.js';
import { T } from '../i18n.js';
import { fillHtml, toKoFor, tokens } from '../phrase.js';
import { S } from '../state.js';
import { M } from './campus-map.js';

const HR = '<hr style="border:none;border-top:1px solid var(--line);margin:8px 0;width:100%">';

// 크게 보여주기의 뜻풀이 줄: 中文이면 중국어(있을 때), 그 밖에는 영어 (한국어 화면에서도 영어를 같이 보여 왔다)
function meaningLine(g, vals){
  var l = S.lang === 'zh' && g.show_phrase_zh ? 'zh' : 'en';
  var s = g['show_phrase_' + l];
  return s ? HR + '<p class="phrase-en" lang="' + (l === 'zh' ? 'zh-CN' : 'en') + '">' + fillHtml(s, vals, toKoFor(g, l)) + '</p>' : '';
}

export function renderShow(){
  if (S.showKind === 'dest') {
    var p = M.dest; if (!p) return;
    $('#showBody').innerHTML = '<p class="phrase-ko" lang="ko">' + esc(p.name) + '</p>' +
      (p.addr ? '<p class="showline" lang="ko">' + esc(p.addr) + '</p>' : '') +
      '<p class="showline" lang="ko">여기로 가 주세요.</p>' + HR +
      (S.lang === 'zh' ? '<p class="phrase-en" lang="zh-CN">请带我去这里。</p>' : '<p class="phrase-en" lang="en">Please take me here.</p>');
    return;
  }
  if (S.showKind === 'card') {
    var d = cardData(S.cardType);
    $('#showBody').innerHTML = '<p class="showline" lang="ko">' + esc(d.headKo) + '</p>' +
      '<dl class="showlist" lang="ko">' + d.rows.map(function(r){ return '<dt>' + esc(r.ko) + '</dt><dd>' + esc(r.v) + '</dd>'; }).join('') + '</dl>' +
      d.linesKo.map(function(l){ return '<p class="showline" lang="ko">' + esc(l) + '</p>'; }).join('') + HR +
      (S.lang === 'zh'
        ? '<p class="phrase-en" lang="zh-CN">' + esc(d.headZh) + '</p>' +
          d.rows.map(function(r){ return '<p class="phrase-en" lang="zh-CN">' + esc(r.zh) + '：' + esc(r.vZh) + '</p>'; }).join('') +
          d.linesZh.map(function(l){ return '<p class="phrase-en" lang="zh-CN">' + esc(l) + '</p>'; }).join('')
        : '<p class="phrase-en" lang="en">' + esc(d.headEn) + '</p>' +
      d.rows.map(function(r){ return '<p class="phrase-en" lang="en">' + esc(r.en) + ': ' + esc(r.vEn) + '</p>'; }).join('') +
      d.linesEn.map(function(l){ return '<p class="phrase-en" lang="en">' + esc(l) + '</p>'; }).join(''));
    return;
  }
  var g = GUIDES[S.guideId]; if (!g || !g.show_phrase_ko) return;
  var vals = S.fill[g.id] || {};
  var left = tokens(g.show_phrase_ko).some(function(t){ return !vals[t.key]; });
  $('#showBody').innerHTML = '<p class="phrase-ko" lang="ko">' + fillHtml(g.show_phrase_ko, vals) + '</p>' +
    meaningLine(g, vals) +
    (left ? '<p class="srcnote">' + T('채우지 않은 [ ] 부분은 직접 말하거나 손가락으로 가리켜 주세요.', 'For blanks you did not fill, say or point to your answer.') + '</p>' : '');
}
