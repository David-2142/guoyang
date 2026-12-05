// 커뮤니티 Q&A와 알림 (목업: 질문·답변·알림은 서버에 저장하지 않는다)

import { CATS } from '../content.js';
import { $, $$, esc, toast } from '../dom.js';
import { go, openGuide } from '../nav.js';
import { render } from '../render.js';
import { Z } from '../i18n.js';
import { S } from '../state.js';
import { requireLogin } from './auth.js';

const STATUS = {wait:['답변 대기','st-wait'], done:['답변 완료','st-done'], solved:['해결됨','st-solved']};

function cur(){ return S.questions.filter(function(x){ return x.id === S.currentQ; })[0]; }

function visibleQuestions(){
  var term = ($('#qSearch').value || '').trim().toLowerCase();
  return S.questions.filter(function(q){
    if (S.tab === 'mine') { if (!q.mine) return false; }
    else if (q.priv) return false;
    if (!term) return true;
    return (q.title + ' ' + q.body + ' ' + (q.answer ? q.answer.text : '') + ' ' + (q.tTitle || '')).toLowerCase().indexOf(term) !== -1;
  });
}

export function renderQList(){
  $$('[data-act="tab"]').forEach(function(b){ b.setAttribute('aria-selected', String(b.dataset.tab === S.tab)); });
  $('#mineNote').classList.toggle('hidden', !(S.tab === 'mine' && S.loggedIn));
  if (S.tab === 'mine' && !S.loggedIn) {
    $('#qlist').innerHTML = '<li class="empty">' + Z('로그인하면 내가 올린 질문을 볼 수 있어요.') + '<br><br><button type="button" class="btn sm" data-act="authlink">' + Z('로그인') + '</button></li>';
    return;
  }
  var list = visibleQuestions();
  if (!list.length) { $('#qlist').innerHTML = '<li class="empty">' + Z('해당하는 질문이 없어요.') + '</li>'; return; }
  $('#qlist').innerHTML = list.map(function(q){
    var st = STATUS[q.status];
    var meta = q.answer ? (Z(q.answer.by) + ' ' + Z('답변')) : Z('답변을 기다리는 중');
    if (q.lang === 'en') meta += ' · ' + Z('영어 원문');
    return '<li><button type="button" class="qitem" data-act="openq" data-id="' + q.id + '">' +
      '<span class="chips"><span class="chip">' + esc(q.cat) + '</span><span class="chip ' + st[1] + '">' + Z(st[0]) + '</span>' +
      (q.priv ? '<span class="chip outline">' + Z('비공개') + '</span>' : '') + '</span>' +
      '<span class="t">' + esc(q.title) + '</span><span class="muted small">' + esc(meta) + '</span></button></li>';
  }).join('');
}

export function renderQDetail(){
  var q = cur();
  if (!q) return;
  var st = STATUS[q.status];
  var showT = S.translated && q.lang === 'en';
  var h = '<article class="card qbody">' +
    '<div class="chips"><span class="chip">' + esc(q.cat) + '</span><span class="chip ' + st[1] + '">' + Z(st[0]) + '</span><span class="chip outline">' + (q.priv ? Z('비공개') : Z('공개')) + '</span></div>';
  if (showT) {
    h += '<span class="chip" style="align-self:flex-start;background:var(--mt-bg);color:var(--mt-fg);font-weight:700">' + Z('자동 번역') + '</span>' +
      '<h2>' + esc(q.tTitle) + '</h2><p>' + esc(q.tBody) + '</p>';
  } else {
    h += '<h2' + (q.lang === 'en' ? ' lang="en"' : '') + '>' + esc(q.title) + '</h2><p' + (q.lang === 'en' ? ' lang="en"' : '') + '>' + esc(q.body) + '</p>';
  }
  h += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
    '<span class="muted small">' + (q.mine ? Z('내 질문') : Z('유학생')) + (q.lang === 'en' ? ' · ' + Z('원문 영어') : '') + '</span>';
  if (q.lang === 'en') h += '<button type="button" class="btn sm pill neutral" style="color:var(--accent)" data-act="translate">' + (showT ? Z('원문 보기') : Z('번역 보기')) + '</button>';
  if (q.mine && S.loggedIn) h += '<button type="button" class="btn sm pill neutral" data-act="togglevis">' + (q.priv ? Z('공개로 바꾸기') : Z('비공개로 바꾸기')) + '</button>';
  h += '</div></article>';

  h += '<section style="display:flex;flex-direction:column;gap:10px" aria-labelledby="ansTitle"><h2 class="sec" id="ansTitle">' + (q.answer ? Z('답변 1개') : Z('답변')) + '</h2>';
  if (q.answer) {
    var helpful = !!S.helpful[q.id];
    var byCls = q.answer.by === '직원' ? 'st-done' : 'st-solved';
    h += '<article class="card"><div style="display:flex;gap:8px;align-items:center"><span class="chip ' + byCls + '">' + esc(Z(q.answer.by)) + '</span><span class="muted small">' + Z('[답변 날짜]') + '</span></div>' +
      '<p style="margin:0;font-size:14px;line-height:1.7;white-space:pre-line">' + esc(q.answer.text) + '</p>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="btn sm pill ' + (helpful ? '' : 'neutral') + '" aria-pressed="' + helpful + '" data-act="helpful">' + (helpful ? Z('도움이 됐어요') + ' ✓' : Z('도움이 됐어요')) + '</button>';
    h += '<button type="button" class="textlink" style="color:var(--muted);font-weight:500" data-act="mock" data-msg="신고가 접수됐어요. 관리자가 확인해요 (목업)">' + Z('신고') + '</button></div></article>';
  } else {
    h += '<p class="empty">' + Z('아직 답변이 없어요. 직원이나 학생 도우미가 답변하면 알림으로 알려드려요.') + '</p>';
  }
  h += '</section><p class="muted small" style="margin:0;line-height:1.6">' + Z('답변은 직원과 승인된 학생 도우미만 달 수 있어요. 번역 보기를 누르면 내용이 외부 번역 서비스로 전송돼요.') + '</p>';
  $('#qdetail').innerHTML = h;
}

export function renderNotifs(){
  var unread = S.loggedIn ? S.notifs.filter(function(n){ return n.unread; }).length : 0;
  $('#unreadLabel').textContent = S.loggedIn ? (S.lang === 'zh' ? '未读 ' + unread + ' 条' : '읽지 않음 ' + unread + '개') : '';
  $('#navBadge').textContent = unread;
  $('#navBadge').classList.toggle('hidden', unread === 0);
  $('#notifGate').classList.toggle('hidden', S.loggedIn);
  $('#notifList').classList.toggle('hidden', !S.loggedIn);
  $('#settingsCard').classList.toggle('hidden', !S.loggedIn);
  $('#notifList').innerHTML = S.notifs.map(function(n, i){
    return '<li><button type="button" class="nitem' + (n.unread ? ' unread' : '') + '" data-act="opennotif" data-i="' + i + '"><span class="dot" aria-hidden="true"></span>' +
      '<span><b>' + esc(Z(n.title)) + '</b><span style="display:block;font-size:13px;color:var(--soft)">' + esc(n.sub) + '</span>' +
      '<span class="muted small">' + esc(Z(n.kind)) + (n.unread ? ' · ' + Z('읽지 않음') : ' · ' + Z('읽음')) + '</span></span></button></li>';
  }).join('');
}

export const communityActions = {
  ask: function(){ if (requireLogin('ask', Z('질문하려면 로그인해 주세요.'))) go('ask'); },
  myq: function(){ S.tab = 'mine'; go('qlist'); },
  tab: function(el){ S.tab = el.dataset.tab; renderQList(); },
  openq: function(el){ S.currentQ = +el.dataset.id; S.translated = false; go('qdetail'); },
  translate: function(){ S.translated = !S.translated; renderQDetail(); },
  helpful: function(){ S.helpful[S.currentQ] = !S.helpful[S.currentQ]; renderQDetail(); },
  solve: function(){ var q = cur(); q.status = 'solved'; toast(Z('해결됨으로 표시했어요')); render(); },
  togglevis: function(){ var q = cur(); q.priv = !q.priv; toast(q.priv ? Z('비공개로 바꿨어요') : Z('공개로 바꿨어요')); render(); },
  opennotif: function(el){
    var n = S.notifs[+el.dataset.i]; n.unread = false;
    if (n.go.q) { S.currentQ = n.go.q; S.translated = false; go('qdetail'); }
    else if (n.go.guide) openGuide(n.go.guide);
    else go(n.go.screen);
  }
};

export function initCommunity(){
  $('#qCat').innerHTML = CATS.map(function(c){ return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
  $('#qSearch').addEventListener('input', renderQList);

  $('#askForm').addEventListener('submit', function(e){
    e.preventDefault();
    var title = $('#qTitle').value.trim(), body = $('#qBody').value.trim();
    if (!title || !body) { $('#askError').classList.remove('hidden'); return; }
    $('#askError').classList.add('hidden');
    var priv = document.querySelector('input[name="vis"]:checked').value === 'private';
    S.questions.unshift({id:S.nextId++, cat:$('#qCat').value, title:title, body:body, lang:'ko', status:'wait', priv:priv, mine:true, age:'방금 등록'});
    this.reset();
    $('#radPub').classList.add('on'); $('#radPriv').classList.remove('on');
    S.tab = 'mine';
    go('qlist');
    toast(Z('질문을 등록했어요') + (priv ? ' (' + Z('비공개') + ')' : ''));
  });
}
