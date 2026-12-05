// 관리자 화면: 가이드 현황(DB 데이터) + 도우미 신청(목업). 질문 답변은 학생 화면 커뮤니티에서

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
  var noEn = D.guides.filter(function(g){ return !g.title_en || !g.action_en; }).length;
  var review = D.guides.filter(needsReview).length;
  var stats = [['전체 가이드', D.guides.length, ''], ['검토 필요 가이드', review, review ? 'var(--warn-strong)' : ''], ['영어 번역 필요', noEn, noEn ? 'var(--warn-strong)' : ''], ['도우미 신청 대기', S.helper === 'pending' ? 1 : 0, '']];
  $('#stats').innerHTML = stats.map(function(s){ return '<div class="stat"><span>' + s[0] + '</span><b' + (s[2] ? ' style="color:' + s[2] + '"' : '') + '>' + s[1] + '</b></div>'; }).join('');
  $('#gtable').innerHTML = D.guides.map(function(g){
    var en = g.title_en && g.action_en;
    var rv = needsReview(g);
    return '<tr><td><b>' + esc(g.title_ko) + '</b><br><span class="muted small">' + esc(g.id) + '</span></td><td>' + esc(g.category) + '</td><td>' + esc(scopeLabelKo(g.scope)) + '</td>' +
      '<td>' + (en ? '한국어 · 영어' : '<span style="color:var(--warn-strong);font-weight:700">영어 번역 필요</span>') + '</td>' +
      '<td>' + ((g.source_ids || []).length) + '개</td><td>' + esc(g.reviewed_on || '미확인') + '</td>' +
      '<td><span class="chip ' + (rv ? 'st-wait">검토 필요' : 'st-solved">게시 중') + '</span></td></tr>';
  }).join('');
  // 답변은 학생 화면에서: 직원·도우미 계정으로 로그인 → 커뮤니티 → "답변 대기" 탭 (specs/004)
  $('#unanswered').innerHTML = '<p class="muted" style="margin:0;line-height:1.6">질문 답변은 학생 화면에서 해요. 직원·학생 도우미 계정(학교 이메일)으로 로그인한 뒤 커뮤니티의 <b>답변 대기</b> 탭을 여세요. 계정 역할은 <code>npm run qna:role</code>으로 지정해요.</p>';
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
  helper: function(el){ S.helper = el.dataset.v; toast(S.helper === 'approved' ? '학생 도우미로 승인했어요' : '신청을 거절했어요'); renderAdmin(); }
};
