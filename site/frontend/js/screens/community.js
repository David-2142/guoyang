// 커뮤니티 Q&A: 서버(/api/questions·answers·helpful)에 저장되는 질문과 답변. specs/004-qna-community
// - 질문·답변 본문은 번역하지 않고 쓴 언어 그대로 보여준다 (화면 고정 문구만 3개 언어)
// - 답변은 직원·학생 도우미만, 해결됨·공개 전환·삭제는 질문자만 (서버가 최종 판단)

import { api, errorText, newRequestId } from '../api.js';
import { QCATS } from '../content.js';
import { $, $$, esc, toast } from '../dom.js';
import { T, catLabel, fmtDate } from '../i18n.js';
import { go, onEnter, openGuide } from '../nav.js';
import { S } from '../state.js';
import { isAnswerer, requireLogin } from './auth.js';

const LIMIT = { title: 100, body: 2000, answer: 3000 };
const DRAFT_KEY = 'knu_helper_ask_draft_v1';

const STATUS = {
  waiting: function(){ return [T('답변 대기', 'Waiting'), 'st-wait']; },
  answered: function(){ return [T('답변 완료', 'Answered'), 'st-done']; },
  solved: function(){ return [T('해결됨', 'Solved'), 'st-solved']; }
};

// ---------- 목록 ----------

var listSeq = 0;
var searchTimer = null;

function listParams(before){
  var p = new URLSearchParams();
  if (S.tab !== 'all') p.set('scope', S.tab);
  if (S.qCat) p.set('cat', S.qCat);
  if (S.qQuery) p.set('q', S.qQuery);
  if (before) p.set('before', before);
  var s = p.toString();
  return '/api/questions' + (s ? '?' + s : '');
}

export async function loadList(more){
  if (S.tab === 'waiting' && !isAnswerer()) S.tab = 'all';
  if (S.tab === 'mine' && !S.loggedIn) { S.qList = { items: [], next: null, loading: false, error: null }; renderQList(); return; }
  var seq = ++listSeq;
  var L = S.qList;
  if (!more) S.qList = L = { items: [], next: null, loading: true, error: null };
  else L.loading = true;
  renderQList();
  var r = await api('GET', listParams(more ? L.next : null));
  if (seq !== listSeq) return; // 그새 탭·검색이 바뀌었다
  L.loading = false;
  if (!r.ok) { L.error = r.error; renderQList(); return; }
  L.items = L.items.concat(r.data.items);
  L.next = r.data.next;
  renderQList();
}

function statusChip(st){ var s = STATUS[st] ? STATUS[st]() : STATUS.waiting(); return '<span class="chip ' + s[1] + '">' + esc(s[0]) + '</span>'; }
function privChip(q){ return q.isPublic ? '' : '<span class="chip outline">' + esc(T('비공개', 'Private')) + '</span>'; }
function dateOf(iso){ return fmtDate(new Date(iso)); }

function catOptions(withAll, selected){
  var h = withAll ? '<option value="">' + esc(T('모든 카테고리', 'All categories')) + '</option>' : '';
  return h + QCATS.map(function(c){
    return '<option value="' + esc(c) + '"' + (c === selected ? ' selected' : '') + '>' + esc(catLabel(c)) + '</option>';
  }).join('');
}

export function renderQList(){
  // 카테고리 선택칸: 언어가 바뀌면 이름도 바뀐다
  $('#qFilterCat').innerHTML = catOptions(true, S.qCat);
  var askSel = $('#qCat'), keep = askSel.value || (loadDraft() || {}).cat || '';
  askSel.innerHTML = '<option value="">' + esc(T('카테고리를 골라 주세요', 'Choose a category')) + '</option>' + catOptions(false, keep);

  $('#waitingTab').classList.toggle('hidden', !isAnswerer());
  $$('[data-act="tab"]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.tab === S.tab)); });
  $('#mineNote').classList.toggle('hidden', !(S.tab === 'mine' && S.loggedIn));

  var L = S.qList, list = $('#qlist');
  $('#qMore').classList.toggle('hidden', !(L.next && !L.loading && !L.error));
  if (S.tab === 'mine' && !S.loggedIn) {
    list.innerHTML = '<li class="empty">' + esc(T('로그인하면 내가 올린 질문을 볼 수 있어요.', 'Log in to see the questions you posted.')) +
      '<br><br><button type="button" class="btn sm" data-act="authlink">' + esc(T('로그인', 'Log in')) + '</button></li>';
    return;
  }
  if (L.error && !L.items.length) {
    list.innerHTML = '<li class="empty" role="alert">' + esc(T('질문을 불러오지 못했어요.', 'Could not load questions.')) + ' ' + esc(errorText(L.error)) +
      '<br><br><button type="button" class="btn sm" data-act="qretry">' + esc(T('다시 시도', 'Try again')) + '</button></li>';
    return;
  }
  if (!L.items.length) {
    if (L.loading) { list.innerHTML = '<li class="empty">' + esc(T('불러오는 중…', 'Loading…')) + '</li>'; return; }
    var filtered = S.qCat || S.qQuery;
    list.innerHTML = '<li class="empty">' + (filtered ? esc(T('검색 결과가 없어요.', 'No matching questions.'))
      : S.tab === 'waiting' ? esc(T('답변을 기다리는 질문이 없어요.', 'No questions are waiting for an answer.'))
      : esc(T('아직 질문이 없어요.', 'No questions yet.')) + '<br><br><button type="button" class="btn sm" data-act="ask">' + esc(T('질문하기', 'Ask')) + '</button>') + '</li>';
    return;
  }
  list.innerHTML = L.items.map(function(q){
    var meta = dateOf(q.createdAt) + ' · ' + T('답변 수: ', 'Answers: ') + q.answerCount + (q.mine ? ' · ' + T('내 질문', 'My question') : '');
    return '<li><button type="button" class="qitem" data-act="openq" data-id="' + q.id + '">' +
      '<span class="chips"><span class="chip">' + esc(catLabel(q.category)) + '</span>' + statusChip(q.status) + privChip(q) + '</span>' +
      '<span class="t" dir="auto">' + esc(q.title) + '</span><span class="muted small">' + esc(meta) + '</span></button></li>';
  }).join('') + (L.error ? '<li class="empty" role="alert">' + esc(errorText(L.error)) + '</li>' : '');
}

// ---------- 상세 ----------

var detailSeq = 0;

export async function loadDetail(){
  var id = S.currentQ, seq = ++detailSeq;
  if (!S.qDetail || S.qDetail.id !== id) S.qDetail = { id: id, data: null, loading: true, error: null };
  else S.qDetail.loading = true;
  renderQDetail();
  var r = await api('GET', '/api/questions?id=' + encodeURIComponent(id));
  if (seq !== detailSeq) return;
  S.qDetail = { id: id, data: r.ok ? r.data : null, loading: false, error: r.ok ? null : r.error };
  renderQDetail();
}

function answerHtml(a){
  var editing = S.editAnswer === a.id;
  var h = '<article class="card answer"><div class="chips" style="align-items:center">' +
    '<span class="chip role-' + esc(a.authorRole) + '">' + esc(a.authorRole === 'staff' ? T('직원', 'Staff') : T('학생 도우미', 'Student helper')) + '</span>' +
    '<span class="muted small">' + esc(dateOf(a.createdAt)) + (a.edited ? ' · ' + esc(T('수정됨', 'Edited')) : '') + '</span></div>';
  if (editing) {
    h += '<label class="sr-only" for="ansEdit">' + esc(T('답변 수정', 'Edit answer')) + '</label>' +
      '<textarea id="ansEdit" class="input" rows="5" maxlength="' + LIMIT.answer + '">' + esc(a.body) + '</textarea>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn sm neutral" data-act="ansedit" data-id="">' + esc(T('취소', 'Cancel')) + '</button>' +
      '<button type="button" class="btn sm" data-act="anssave" data-id="' + a.id + '">' + esc(T('저장', 'Save')) + '</button></div>';
  } else {
    h += '<p class="ubody" dir="auto">' + esc(a.body) + '</p>';
  }
  h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
    '<button type="button" class="btn sm pill ' + (a.helpedByMe ? '' : 'neutral') + '" aria-pressed="' + a.helpedByMe + '" data-act="helpful" data-id="' + a.id + '">' +
    esc(T('도움이 됐어요', 'Helpful')) + ' ' + a.helpfulCount + (a.helpedByMe ? ' ✓' : '') + '</button>';
  if (a.mine && !editing && isAnswerer()) h += '<button type="button" class="btn sm neutral" data-act="ansedit" data-id="' + a.id + '">' + esc(T('수정', 'Edit')) + '</button>';
  return h + '</div></article>';
}

export function renderQDetail(){
  var box = $('#qdetail'), D = S.qDetail;
  if (!D) { box.innerHTML = ''; return; }
  if (!D.data) {
    if (D.loading) { box.innerHTML = '<p class="empty">' + esc(T('불러오는 중…', 'Loading…')) + '</p>'; return; }
    var nf = D.error && D.error.code === 'not_found';
    box.innerHTML = '<div class="empty" role="alert">' + esc(nf ? T('볼 수 없는 질문이에요.', 'This question is not available.') : errorText(D.error)) + '<br><br>' +
      (nf ? '' : '<button type="button" class="btn sm" data-act="qdretry">' + esc(T('다시 시도', 'Try again')) + '</button> ') +
      '<button type="button" class="btn sm neutral" data-go="qlist">' + esc(T('목록으로', 'Back to list')) + '</button></div>';
    return;
  }
  var q = D.data.question, answers = D.data.answers, can = D.data.can;
  var h = '<article class="card qbody">' +
    '<div class="chips"><span class="chip">' + esc(catLabel(q.category)) + '</span>' + statusChip(q.status) +
    '<span class="chip outline">' + esc(q.isPublic ? T('공개', 'Public') : T('비공개', 'Private')) + '</span></div>' +
    '<h2 dir="auto">' + esc(q.title) + '</h2><p class="ubody" dir="auto">' + esc(q.body) + '</p>' +
    '<span class="muted small">' + esc((q.mine ? T('내 질문', 'My question') : T('유학생', 'Student')) + ' · ' + dateOf(q.createdAt)) + '</span>';
  if (can.manage) {
    h += '<div class="qtools">' +
      '<button type="button" class="btn sm ' + (q.status === 'solved' ? 'neutral' : '') + '" data-act="solve">' + esc(q.status === 'solved' ? T('해결 취소', 'Mark unsolved') : T('해결됨으로 표시', 'Mark solved')) + '</button>' +
      '<button type="button" class="btn sm neutral" data-act="togglevis">' + esc(q.isPublic ? T('비공개로 바꾸기', 'Make private') : T('공개로 바꾸기', 'Make public')) + '</button>' +
      '<button type="button" class="btn sm neutral danger" data-act="qdelete">' + esc(T('삭제', 'Delete')) + '</button></div>';
  }
  h += '</article>';

  h += '<section style="display:flex;flex-direction:column;gap:10px" aria-labelledby="ansTitle"><h2 class="sec" id="ansTitle">' +
    esc(T('답변', 'Answers')) + ' ' + answers.length + '</h2>';
  h += answers.length ? answers.map(answerHtml).join('')
    : '<p class="empty">' + esc(T('아직 답변이 없어요. 직원이나 학생 도우미가 답변하면 여기에 보여요.', 'No answers yet. Answers from staff or student helpers will appear here.')) + '</p>';
  h += '</section>';

  if (can.answer) {
    h += '<section class="card" aria-labelledby="ansFormTitle"><h2 class="sec" id="ansFormTitle">' + esc(T('답변 쓰기', 'Write an answer')) + '</h2>' +
      '<p class="notice" style="margin:0"><span>' + esc(T('체류·취업 허가는 1345 외국인종합안내센터나 출입국·외국인청에서 확인하도록 안내해 주세요.', 'For visa and work permits, point students to the 1345 Immigration Contact Center or the immigration office.')) + '</span></p>' +
      '<label class="sr-only" for="ansBody">' + esc(T('답변 내용', 'Answer')) + '</label>' +
      '<textarea id="ansBody" class="input" rows="5" maxlength="' + LIMIT.answer + '">' + esc(S.ansDraft[q.id] || '') + '</textarea>' +
      '<p class="error hidden" id="ansError" role="alert"></p>' +
      '<button type="button" class="btn" data-act="anssend" style="align-self:flex-end">' + esc(T('답변 등록', 'Post answer')) + '</button></section>';
  }
  h += '<p class="muted small" style="margin:0;line-height:1.6">' + esc(T('답변은 직원과 승인된 학생 도우미만 달 수 있어요. 질문과 답변은 쓴 언어 그대로 보여요.', 'Only staff and approved student helpers can answer. Posts are shown in the language they were written in.')) + '</p>';
  box.innerHTML = h;
}

function curQuestion(){ return S.qDetail && S.qDetail.data ? S.qDetail.data.question : null; }

async function patchQuestion(change, okMsg){
  var q = curQuestion();
  if (!q) return;
  var r = await api('PATCH', '/api/questions?id=' + q.id, change);
  if (!r.ok) { toast(errorText(r.error)); return; }
  S.qDetail.data.question = Object.assign({}, q, r.data.question);
  toast(okMsg);
  renderQDetail();
}

// ---------- 질문하기 ----------

function loadDraft(){ try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; } }
function saveDraft(){
  var d = loadDraft() || { requestId: newRequestId() };
  d.cat = $('#qCat').value; d.title = $('#qTitle').value; d.body = $('#qBody').value;
  d.isPublic = $('input[name="vis"]:checked').value === 'public';
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) { /* 저장 못 하면 이번 화면에서만 */ }
  return d;
}
function clearDraft(){ try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) {} }

function setVis(isPublic){
  $('#radPub').querySelector('input').checked = isPublic;
  $('#radPriv').querySelector('input').checked = !isPublic;
  $('#radPub').classList.toggle('on', isPublic);
  $('#radPriv').classList.toggle('on', !isPublic);
}

function updateCounts(){
  $('#qTitleCount').textContent = T('남은 글자: ', 'Characters left: ') + (LIMIT.title - $('#qTitle').value.length);
  $('#qBodyCount').textContent = T('남은 글자: ', 'Characters left: ') + (LIMIT.body - $('#qBody').value.length);
}

function enterAsk(){
  var d = loadDraft();
  if (d) {
    if (d.cat) $('#qCat').value = d.cat;
    $('#qTitle').value = d.title || '';
    $('#qBody').value = d.body || '';
    setVis(d.isPublic !== false);
  }
  updateCounts();
}

function askError(text){ var el = $('#askError'); el.textContent = text; el.classList.remove('hidden'); }

async function submitAsk(e){
  e.preventDefault();
  $('#askError').classList.add('hidden');
  var d = saveDraft();
  var title = d.title.trim(), body = d.body.trim();
  if (!d.cat) { askError(T('카테고리를 골라 주세요.', 'Please choose a category.')); $('#qCat').focus(); return; }
  if (!title || !body) { askError(T('제목과 내용을 모두 적어 주세요.', 'Please fill in both the title and the details.')); return; }
  var btn = $('#askBtn');
  btn.disabled = true;
  var r = await api('POST', '/api/questions', { requestId: d.requestId, title: title, body: body, category: d.cat, isPublic: d.isPublic });
  btn.disabled = false;
  if (!r.ok) {
    if (r.error.code === 'login_required') { requireLogin('ask', T('로그인이 끝나면 쓰던 질문을 그대로 올릴 수 있어요.', 'After logging in, you can post the question you were writing.')); return; }
    askError(errorText(r.error)); // 내용은 그대로 남는다 → 다시 누르면 같은 requestId 로 다시 보낸다
    return;
  }
  clearDraft();
  $('#askForm').reset();
  setVis(true);
  updateCounts();
  S.currentQ = r.data.question.id;
  S.qDetail = { id: S.currentQ, data: null, loading: true, error: null };
  go('qdetail');
  toast(T('질문을 등록했어요', 'Your question was posted'));
}

// ---------- 알림 (목업: 학사 일정 알림 예시만) ----------

export function renderNotifs(){
  var unread = S.loggedIn ? S.notifs.filter(function(n){ return n.unread; }).length : 0;
  $('#unreadLabel').textContent = S.loggedIn ? T('읽지 않음: ', 'Unread: ') + unread : '';
  $('#navBadge').textContent = unread;
  $('#navBadge').classList.toggle('hidden', unread === 0);
  $('#notifGate').classList.toggle('hidden', S.loggedIn);
  $('#notifList').classList.toggle('hidden', !S.loggedIn);
  $('#settingsCard').classList.toggle('hidden', !S.loggedIn);
  $('#notifList').innerHTML = S.notifs.map(function(n, i){
    return '<li><button type="button" class="nitem' + (n.unread ? ' unread' : '') + '" data-act="opennotif" data-i="' + i + '"><span class="dot" aria-hidden="true"></span>' +
      '<span><b>' + esc(T(n.title, n.titleEn)) + '</b><span style="display:block;font-size:13px;color:var(--soft)">' + esc(T(n.sub, n.subEn)) + '</span>' +
      '<span class="muted small">' + esc(T(n.kind, n.kindEn)) + ' · ' + (n.unread ? esc(T('읽지 않음', 'Unread')) : esc(T('읽음', 'Read'))) + '</span></span></button></li>';
  }).join('');
}

// ---------- 버튼 동작 ----------

function openList(tab){ S.tab = tab; go('qlist'); }

export const communityActions = {
  ask: function(){ if (requireLogin('ask', T('질문하려면 로그인해 주세요.', 'Please log in to ask a question.'))) go('ask'); },
  myq: function(){ openList('mine'); },
  tab: function(el){ S.tab = el.dataset.tab; loadList(false); },
  qretry: function(){ loadList(false); },
  qmore: function(){ loadList(true); },
  openq: function(el){ S.currentQ = +el.dataset.id; S.editAnswer = null; go('qdetail'); },
  qdretry: function(){ loadDetail(); },
  solve: function(){
    var q = curQuestion(); if (!q) return;
    var solved = q.status !== 'solved';
    patchQuestion({ solved: solved }, solved ? T('해결됨으로 표시했어요', 'Marked as solved') : T('해결 표시를 취소했어요', 'Marked as unsolved'));
  },
  togglevis: function(){
    var q = curQuestion(); if (!q) return;
    patchQuestion({ isPublic: !q.isPublic }, q.isPublic ? T('비공개로 바꿨어요', 'Now private') : T('공개로 바꿨어요', 'Now public'));
  },
  qdelete: async function(){
    var q = curQuestion(); if (!q) return;
    if (!window.confirm(T('이 질문을 삭제할까요? 답변도 함께 지워지고 되돌릴 수 없어요.', 'Delete this question? Its answers are deleted too, and this cannot be undone.'))) return;
    var r = await api('DELETE', '/api/questions?id=' + q.id);
    if (!r.ok) { toast(errorText(r.error)); return; }
    S.qDetail = null;
    toast(T('질문을 삭제했어요', 'Question deleted'));
    openList(S.tab === 'waiting' ? 'all' : S.tab);
  },
  helpful: async function(el){
    if (!requireLogin('qdetail', T('로그인하면 도움이 된 답변을 표시할 수 있어요.', 'Log in to mark answers as helpful.'))) return;
    var id = +el.dataset.id;
    var a = S.qDetail.data.answers.filter(function(x){ return x.id === id; })[0];
    if (!a) return;
    el.disabled = true;
    var r = await api(a.helpedByMe ? 'DELETE' : 'PUT', '/api/helpful?answerId=' + id);
    el.disabled = false;
    if (!r.ok) { toast(errorText(r.error)); return; }
    a.helpfulCount = r.data.helpfulCount; a.helpedByMe = r.data.helpedByMe;
    renderQDetail();
  },
  anssend: async function(el){
    var q = curQuestion(); if (!q) return;
    var text = $('#ansBody').value.trim();
    if (!text) { var er = $('#ansError'); er.textContent = T('답변 내용을 적어 주세요.', 'Please write an answer.'); er.classList.remove('hidden'); return; }
    S.ansDraft[q.id] = $('#ansBody').value;
    if (!S.ansReq[q.id]) S.ansReq[q.id] = newRequestId();
    el.disabled = true;
    var r = await api('POST', '/api/answers', { requestId: S.ansReq[q.id], questionId: q.id, body: text });
    el.disabled = false;
    if (!r.ok) { var e2 = $('#ansError'); e2.textContent = errorText(r.error); e2.classList.remove('hidden'); return; }
    delete S.ansDraft[q.id]; delete S.ansReq[q.id];
    toast(T('답변을 등록했어요', 'Answer posted'));
    loadDetail();
  },
  ansedit: function(el){ S.editAnswer = el.dataset.id ? +el.dataset.id : null; renderQDetail(); var t = $('#ansEdit'); if (t) t.focus(); },
  anssave: async function(el){
    var id = +el.dataset.id, text = $('#ansEdit').value.trim();
    if (!text) { toast(T('답변 내용을 적어 주세요.', 'Please write an answer.')); return; }
    el.disabled = true;
    var r = await api('PATCH', '/api/answers?id=' + id, { body: text });
    el.disabled = false;
    if (!r.ok) { toast(errorText(r.error)); return; }
    S.editAnswer = null;
    S.qDetail.data.answers = S.qDetail.data.answers.map(function(a){ return a.id === id ? Object.assign({}, a, r.data.answer) : a; });
    toast(T('답변을 고쳤어요', 'Answer updated'));
    renderQDetail();
  },
  opennotif: function(el){
    var n = S.notifs[+el.dataset.i]; n.unread = false;
    if (n.go.guide) openGuide(n.go.guide);
    else go(n.go.screen);
  }
};

export function initCommunity(){
  onEnter.qlist = function(){ loadList(false); };
  onEnter.qdetail = function(){ loadDetail(); };
  onEnter.ask = enterAsk;

  $('#qSearch').addEventListener('input', function(){
    clearTimeout(searchTimer);
    var v = this.value.trim();
    searchTimer = setTimeout(function(){ if (v !== S.qQuery) { S.qQuery = v; loadList(false); } }, 300);
  });
  $('#qFilterCat').addEventListener('change', function(){ S.qCat = this.value; loadList(false); });

  $('#askForm').addEventListener('input', function(){ saveDraft(); updateCounts(); });
  $('#askForm').addEventListener('change', function(){ saveDraft(); });
  $('#askForm').addEventListener('submit', submitAsk);
  document.addEventListener('input', function(e){ if (e.target.id === 'ansBody' && S.qDetail) S.ansDraft[S.qDetail.id] = e.target.value; });
}
