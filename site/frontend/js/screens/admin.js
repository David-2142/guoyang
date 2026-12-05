// 관리자 화면: 가이드 현황(DB 데이터) + 답변 대기 질문·도우미 신청(목업)

import { D } from '../content.js';
import { $, $$, esc, toast } from '../dom.js';
import { scopeLabelKo } from '../i18n.js';
import { render } from '../render.js';
import { S } from '../state.js';

const REVIEW_DAYS = 180;   // 마지막 확인 후 이 기간이 지나면 "검토 필요"

function needsReview(g){
  if (!g.reviewed_on) return true;
  return (Date.now() - new Date(g.reviewed_on + 'T00:00:00+09:00').getTime()) / 864e5 > REVIEW_DAYS;
}

export function renderAdmin(){
  var waiting = S.questions.filter(function(q){ return q.status === 'wait'; });
  var noEn = D.guides.filter(function(g){ return !g.title_en || !g.action_en; }).length;
  var review = D.guides.filter(needsReview).length;
  var stats = [['전체 가이드', D.guides.length, ''], ['검토 필요 가이드', review, review ? 'var(--warn-strong)' : ''], ['영어 번역 필요', noEn, noEn ? 'var(--warn-strong)' : ''], ['답변 대기 질문', waiting.length, ''], ['도우미 신청 대기', S.helper === 'pending' ? 1 : 0, '']];
  $('#stats').innerHTML = stats.map(function(s){ return '<div class="stat"><span>' + s[0] + '</span><b' + (s[2] ? ' style="color:' + s[2] + '"' : '') + '>' + s[1] + '</b></div>'; }).join('');
  $('#gtable').innerHTML = D.guides.map(function(g){
    var en = g.title_en && g.action_en;
    var rv = needsReview(g);
    return '<tr><td><b>' + esc(g.title_ko) + '</b><br><span class="muted small">' + esc(g.id) + '</span></td><td>' + esc(g.category) + '</td><td>' + esc(scopeLabelKo(g.scope)) + '</td>' +
      '<td>' + (en ? '한국어 · 영어' : '<span style="color:var(--warn-strong);font-weight:700">영어 번역 필요</span>') + '</td>' +
      '<td>' + ((g.source_ids || []).length) + '개</td><td>' + esc(g.reviewed_on || '미확인') + '</td>' +
      '<td><span class="chip ' + (rv ? 'st-wait">검토 필요' : 'st-solved">게시 중') + '</span></td></tr>';
  }).join('');
  $('#unanswered').innerHTML = waiting.length ? waiting.map(function(q){
    return '<div class="row" data-qrow="' + q.id + '"><span class="t"><b>' + esc(q.title) + '</b><span class="muted small">' + esc(q.cat) + ' · ' + (q.priv ? '비공개' : '공개') + (q.age ? ' · ' + esc(q.age) : '') + '</span></span>' +
      '<button type="button" class="btn sm ghost" data-act="adminanswer" data-id="' + q.id + '">답변하기</button>' +
      '<div class="hidden" data-answerbox="' + q.id + '" style="flex-basis:100%;display:flex;flex-direction:column;gap:8px">' +
      '<label class="small muted" for="aa' + q.id + '">직원 답변</label><textarea id="aa' + q.id + '" class="input" rows="3" placeholder="답변을 입력하세요"></textarea>' +
      '<button type="button" class="btn sm" style="align-self:flex-end" data-act="adminsend" data-id="' + q.id + '">답변 등록</button></div></div>';
  }).join('') : '<p class="empty" style="margin:0">답변 대기 중인 질문이 없어요.</p>';
  var hs = {pending:'대기 중', approved:'승인됨', rejected:'거절됨'}[S.helper];
  $('#helperStatus').textContent = hs;
  $('#helperBtns').classList.toggle('hidden', S.helper !== 'pending');
}

export const adminActions = {
  // 상단 "보기": 학생 화면 / 관리자 화면 전환
  view: function(el){
    var v = el.dataset.view;
    $$('[data-act="view"]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.view === v)); });
    $('#student').classList.toggle('hidden', v !== 'student');
    $('#admin').classList.toggle('hidden', v !== 'admin');
    render();
  },
  helper: function(el){ S.helper = el.dataset.v; toast(S.helper === 'approved' ? '학생 도우미로 승인했어요' : '신청을 거절했어요'); renderAdmin(); },
  adminanswer: function(el){
    var box = document.querySelector('[data-answerbox="' + el.dataset.id + '"]');
    box.classList.toggle('hidden'); if (!box.classList.contains('hidden')) box.querySelector('textarea').focus();
  },
  adminsend: function(el){
    var id = +el.dataset.id, ta = document.getElementById('aa' + id), text = ta.value.trim();
    if (!text) { ta.focus(); toast('답변 내용을 입력해 주세요'); return; }
    var q = S.questions.filter(function(x){ return x.id === id; })[0];
    q.status = 'done'; q.answer = {by:'직원', text:text};
    if (q.mine) S.notifs.unshift({title:'질문에 답변이 등록됐어요', sub:q.title, kind:'답변 알림', unread:true, go:{q:id}});
    toast(q.mine ? '답변을 등록했어요. 학생 화면 알림을 확인해 보세요' : '답변을 등록했어요');
    render();
  }
};
