// 커뮤니티 자유게시판: 학생끼리 글·댓글·좋아요·신고. 서버 /api/board (specs/005-free-board)
// - 글과 댓글은 번역하지 않고 쓴 언어 그대로 (화면 고정 문구만 3개 언어)
// - 작성자는 '유학생', 댓글은 글마다 '글쓴이 / 유학생1 / 유학생2 …' 로만 보인다 (이메일은 서버도 저장하지 않는다)
// - 신고 3건이면 자동 숨김, 직원·학생 도우미(운영진)가 숨기기/숨김 해제 (서버가 최종 판단)

import { api, errorText, newRequestId } from '../api.js';
import { $, $$, esc, toast } from '../dom.js';
import { T, fmtDate } from '../i18n.js';
import { go, onEnter } from '../nav.js';
import { S } from '../state.js';
import { isAnswerer, requireLogin } from './auth.js';

const LIMIT = { title: 100, body: 3000, comment: 1000 };
const DRAFT_KEY = 'knu_helper_board_draft_v1';

// 카테고리 코드 → 이름 (서버는 코드만 저장한다)
export const BCATS = [
  { code: 'info', ko: '정보공유', en: 'Info sharing' },
  { code: 'market', ko: '중고거래', en: 'Buy & sell' },
  { code: 'meetup', ko: '모임·친구', en: 'Meetups & friends' },
  { code: 'life', ko: '생활', en: 'Daily life' },
  { code: 'etc', ko: '기타', en: 'Other' }
];
function bcatLabel(code){
  var c = BCATS.filter(function(x){ return x.code === code; })[0];
  return c ? T(c.ko, c.en) : code;
}

// 신고 사유 (서버 REPORT_REASONS 와 같은 순서)
const REASONS = [
  { code: 'spam', ko: '광고·도배', en: 'Spam or ads' },
  { code: 'abuse', ko: '욕설·비하', en: 'Abuse or hate' },
  { code: 'personal', ko: '개인정보 노출', en: 'Personal information' },
  { code: 'illegal', ko: '불법·위험한 내용', en: 'Illegal or dangerous' },
  { code: 'other', ko: '기타', en: 'Other' }
];

function dateOf(iso){ return fmtDate(new Date(iso)); }
function isMod(){ return isAnswerer(); }

// ---------- 목록 ----------

var listSeq = 0;
var searchTimer = null;

function listUrl(before){
  var p = new URLSearchParams();
  if (S.bScope !== 'all') p.set('scope', S.bScope);
  if (S.bCat) p.set('cat', S.bCat);
  if (S.bQuery) p.set('q', S.bQuery);
  if (before) p.set('before', before);
  var s = p.toString();
  return '/api/board' + (s ? '?' + s : '');
}

export async function loadBoard(more){
  if (S.bScope === 'moderation' && !isMod()) S.bScope = 'all';
  if (S.bScope === 'mine' && !S.loggedIn) { S.bList = { items: [], next: null, loading: false, error: null }; renderBList(); return; }
  var seq = ++listSeq;
  var L = S.bList;
  if (!more) S.bList = L = { items: [], next: null, loading: true, error: null };
  else L.loading = true;
  renderBList();
  var r = await api('GET', listUrl(more ? L.next : null));
  if (seq !== listSeq) return;
  L.loading = false;
  if (!r.ok) { L.error = r.error; renderBList(); return; }
  L.items = L.items.concat(r.data.items);
  L.next = r.data.next;
  renderBList();
}

function catChip(code){ return '<span class="chip bcat bcat-' + esc(code) + '">' + esc(bcatLabel(code)) + '</span>'; }
function hiddenChip(p){ return p.hidden ? '<span class="chip warn" style="margin-left:0">' + esc(T('숨김', 'Hidden')) + '</span>' : ''; }

export function renderBList(){
  var chips = $('#bCats');
  if (!chips) return;
  chips.innerHTML = [{ code: '', ko: '전체', en: 'All' }].concat(BCATS).map(function(c){
    return '<button type="button" class="catchip" data-act="bcat" data-cat="' + c.code + '" aria-pressed="' + String(S.bCat === c.code) + '">' + esc(T(c.ko, c.en)) + '</button>';
  }).join('');
  $('#bModTab').classList.toggle('hidden', !isMod());
  $$('[data-act="bscope"]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.scope === S.bScope)); });

  var L = S.bList, list = $('#blist');
  $('#bMore').classList.toggle('hidden', !(L.next && !L.loading && !L.error));
  if (S.bScope === 'mine' && !S.loggedIn) {
    list.innerHTML = '<li class="empty">' + esc(T('로그인하면 내가 쓴 글을 볼 수 있어요.', 'Log in to see the posts you wrote.')) +
      '<br><br><button type="button" class="btn sm" data-act="authlink">' + esc(T('로그인', 'Log in')) + '</button></li>';
    return;
  }
  if (L.error && !L.items.length) {
    list.innerHTML = '<li class="empty" role="alert">' + esc(T('글을 불러오지 못했어요.', 'Could not load posts.')) + ' ' + esc(errorText(L.error)) +
      '<br><br><button type="button" class="btn sm" data-act="bretry">' + esc(T('다시 시도', 'Try again')) + '</button></li>';
    return;
  }
  if (!L.items.length) {
    if (L.loading) { list.innerHTML = '<li class="empty">' + esc(T('불러오는 중…', 'Loading…')) + '</li>'; return; }
    list.innerHTML = '<li class="empty">' + ((S.bCat || S.bQuery) ? esc(T('검색 결과가 없어요.', 'No matching posts.'))
      : S.bScope === 'moderation' ? esc(T('신고되거나 숨겨진 글이 없어요.', 'No reported or hidden posts.'))
      : esc(T('아직 글이 없어요. 첫 글을 남겨 보세요!', 'No posts yet. Be the first to write one!')) +
        '<br><br><button type="button" class="btn sm" data-act="bwrite">' + esc(T('글쓰기', 'Write')) + '</button>') + '</li>';
    return;
  }
  list.innerHTML = L.items.map(function(p){
    var meta = dateOf(p.createdAt) + ' · ' + T('댓글 ', 'Comments ') + p.commentCount + ' · ' + T('좋아요 ', 'Likes ') + p.likeCount +
      (p.mine ? ' · ' + T('내 글', 'My post') : '') +
      (p.reportCount ? ' · ' + T('신고 ', 'Reports ') + p.reportCount : '');
    return '<li><button type="button" class="qitem" data-act="openb" data-id="' + p.id + '">' +
      '<span class="chips">' + catChip(p.category) + hiddenChip(p) + '</span>' +
      '<span class="t" dir="auto">' + esc(p.title) + '</span>' +
      '<span class="d" dir="auto">' + esc(p.preview) + '</span>' +
      '<span class="muted small">' + esc(meta) + '</span></button></li>';
  }).join('') + (L.error ? '<li class="empty" role="alert">' + esc(errorText(L.error)) + '</li>' : '');
}

// ---------- 상세 ----------

var detailSeq = 0;

export async function loadBDetail(){
  var id = S.currentB, seq = ++detailSeq;
  if (!S.bDetail || S.bDetail.id !== id) S.bDetail = { id: id, data: null, loading: true, error: null };
  else S.bDetail.loading = true;
  renderBDetail();
  var r = await api('GET', '/api/board?id=' + encodeURIComponent(id));
  if (seq !== detailSeq) return;
  S.bDetail = { id: id, data: r.ok ? r.data : null, loading: false, error: r.ok ? null : r.error };
  renderBDetail();
}

function authorLabel(a){
  if (a.kind === 'op') return T('글쓴이', 'Author');
  if (a.kind === 'gone') return T('탈퇴한 사용자', 'Former member');
  return a.no ? T('유학생', 'Student') + a.no : T('유학생', 'Student');
}

function hiddenNotice(item, what){
  if (!item.hidden) return '';
  var byStaff = item.hiddenBy === 'staff';
  var text = what === 'post'
    ? T('숨겨진 글이에요. 작성자와 운영진(직원·학생 도우미)만 볼 수 있어요.', 'This post is hidden. Only the author and moderators (staff and student helpers) can see it.')
    : T('숨겨진 댓글이에요. 작성자와 운영진만 볼 수 있어요.', 'This comment is hidden. Only the author and moderators can see it.');
  var why = item.hiddenBy ? ' (' + (byStaff ? T('운영진이 숨김', 'hidden by a moderator') : T('신고가 쌓여 자동으로 숨김', 'hidden automatically after reports')) + ')' : '';
  return '<p class="notice" style="margin:0"><span>' + esc(text + why) + '</span></p>';
}

function reportPanel(type, id){
  if (!S.bReport || S.bReport.type !== type || S.bReport.id !== id) return '';
  return '<div class="reportbox" role="group" aria-label="' + esc(T('신고 사유', 'Reason for report')) + '">' +
    '<b class="small">' + esc(T('신고 사유를 골라 주세요', 'Why are you reporting this?')) + '</b>' +
    '<div class="chips">' + REASONS.map(function(r){
      return '<button type="button" class="btn sm neutral" data-act="breportsend" data-reason="' + r.code + '">' + esc(T(r.ko, r.en)) + '</button>';
    }).join('') + '</div>' +
    '<button type="button" class="textlink" style="align-self:flex-start" data-act="breport" data-type="">' + esc(T('취소', 'Cancel')) + '</button></div>';
}

function commentHtml(c, can){
  var editing = S.bEditComment === c.id;
  var deletedPlaceholder = c.deleted && !can.moderate;
  var h = '<article class="card bcomment' + (c.hidden ? ' is-hidden' : '') + (c.parentId != null ? ' bcomment-reply' : '') + (c.deleted ? ' is-deleted' : '') + '">';
  if (deletedPlaceholder) {
    h += '<p class="muted small">' + esc(T('삭제된 댓글입니다.', 'This comment was deleted.', '此评论已删除。')) + '</p>';
  } else {
    h += '<div class="chips" style="align-items:center">' +
      '<span class="chip ' + (c.author.kind === 'op' ? 'role-staff' : '') + '">' + esc(authorLabel(c.author)) + '</span>' +
      (c.mine ? '<span class="chip outline">' + esc(T('나', 'Me')) + '</span>' : '') +
      (c.deleted ? '<span class="chip outline">' + esc(T('삭제됨', 'Deleted', '已删除')) + '</span>' : '') +
      '<span class="muted small">' + esc(dateOf(c.createdAt)) + (c.edited ? ' · ' + esc(T('수정됨', 'Edited')) : '') +
      (c.reportCount ? ' · ' + esc(T('신고 ', 'Reports ')) + c.reportCount : '') + '</span></div>' + hiddenNotice(c, 'comment');
    if (editing && !c.deleted) {
      h += '<label class="sr-only" for="bcEdit">' + esc(T('댓글 수정', 'Edit comment')) + '</label>' +
        '<textarea id="bcEdit" class="input" rows="3" maxlength="' + LIMIT.comment + '">' + esc(c.body) + '</textarea>' +
        '<div class="qtools" style="justify-content:flex-end"><button type="button" class="btn sm neutral" data-act="bcedit" data-id="">' + esc(T('취소', 'Cancel')) + '</button>' +
        '<button type="button" class="btn sm" data-act="bcsave" data-id="' + c.id + '">' + esc(T('저장', 'Save')) + '</button></div>';
    } else {
      h += '<p class="ubody" dir="auto">' + esc(c.body) + '</p>';
      var tools = '';
      if (!c.deleted && c.mine) {
        tools += '<button type="button" class="btn sm neutral" data-act="bcedit" data-id="' + c.id + '">' + esc(T('수정', 'Edit')) + '</button>' +
          '<button type="button" class="btn sm neutral danger" data-act="bcdelete" data-id="' + c.id + '">' + esc(T('삭제', 'Delete')) + '</button>';
      } else if (!c.deleted && S.loggedIn) {
        tools += '<button type="button" class="btn sm neutral" data-act="breport" data-type="comment" data-id="' + c.id + '"' + (c.reportedByMe ? ' disabled' : '') + '>' +
          esc(c.reportedByMe ? T('신고함', 'Reported') : T('신고', 'Report')) + '</button>';
      }
      if (!c.deleted && !c.hidden && c.parentId == null && can.comment) {
        tools += '<button type="button" class="btn sm neutral" data-act="bcreply" data-id="' + c.id + '">' + esc(T('답글', 'Reply', '回复')) + '</button>';
      }
      if (!c.deleted && can.moderate) {
        tools += '<button type="button" class="btn sm neutral" data-act="bchide" data-id="' + c.id + '">' + esc(c.hidden ? T('숨김 해제', 'Unhide') : T('숨기기', 'Hide')) + '</button>';
      }
      if (tools) h += '<div class="qtools">' + tools + '</div>';
      if (!c.deleted) h += reportPanel('comment', c.id);
    }
    if (S.bcReplyTo === c.id && !c.deleted && !c.hidden && c.parentId == null && can.comment) {
      var fieldId = 'bcReplyBody-' + c.id;
      h += '<div class="breply-form"><h3 class="small">' + esc(T('답글 · ', 'Reply to ', '回复：') + authorLabel(c.author)) + '</h3>' +
        '<label class="sr-only" for="' + fieldId + '">' + esc(T('답글 내용', 'Reply', '回复内容')) + '</label>' +
        '<textarea id="' + fieldId + '" class="input" rows="3" maxlength="' + LIMIT.comment + '" data-reply-body data-id="' + c.id + '" placeholder="' + esc(T('답글을 남겨 보세요. 어떤 언어로 써도 괜찮아요.', 'Write a reply. Any language is fine.', '写下回复。可以使用任何语言。')) + '">' + esc(S.bcReplyDraft[c.id] || '') + '</textarea>' +
        '<p class="error hidden" id="bcReplyError-' + c.id + '" role="alert"></p>' +
        '<div class="qtools" style="justify-content:flex-end"><button type="button" class="btn sm neutral" data-act="bcreplycancel">' + esc(T('취소', 'Cancel')) + '</button>' +
        '<button type="button" class="btn sm" data-act="bcreplysend" data-id="' + c.id + '">' + esc(T('답글 등록', 'Post reply', '发布回复')) + '</button></div></div>';
    }
  }
  return h + '</article>';
}

function commentThreadHtml(parent, comments, can){
  var replies = comments.filter(function(c){ return Number(c.parentId) === Number(parent.id); });
  return '<div class="bcomment-thread">' + commentHtml(parent, can) +
    (replies.length ? '<div class="bcomment-replies">' + replies.map(function(c){ return commentHtml(c, can); }).join('') + '</div>' : '') +
    '</div>';
}

export function renderBDetail(){
  var box = $('#bdetail'), D = S.bDetail;
  if (!box) return;
  if (!D) { box.innerHTML = ''; return; }
  if (!D.data) {
    if (D.loading) { box.innerHTML = '<p class="empty">' + esc(T('불러오는 중…', 'Loading…')) + '</p>'; return; }
    var nf = D.error && D.error.code === 'post_not_found';
    box.innerHTML = '<div class="empty" role="alert">' + esc(nf ? T('볼 수 없는 글이에요. 삭제됐거나 숨겨진 글일 수 있어요.', 'This post is not available. It may have been deleted or hidden.') : errorText(D.error)) + '<br><br>' +
      (nf ? '' : '<button type="button" class="btn sm" data-act="bdretry">' + esc(T('다시 시도', 'Try again')) + '</button> ') +
      '<button type="button" class="btn sm neutral" data-go="blist">' + esc(T('목록으로', 'Back to list')) + '</button></div>';
    return;
  }
  var p = D.data.post, comments = D.data.comments, can = D.data.can;
  var h = '<article class="card qbody">' +
    '<div class="chips">' + catChip(p.category) + hiddenChip(p) + '</div>' +
    hiddenNotice(p, 'post') +
    '<h2 dir="auto">' + esc(p.title) + '</h2><p class="ubody" dir="auto">' + esc(p.body) + '</p>' +
    '<span class="muted small">' + esc((p.mine ? T('내 글', 'My post') : T('유학생', 'Student')) + ' · ' + dateOf(p.createdAt) +
      (p.edited ? ' · ' + T('수정됨', 'Edited') : '') + (p.reportCount ? ' · ' + T('신고 ', 'Reports ') + p.reportCount : '')) + '</span>' +
    '<div class="qtools">' +
    '<button type="button" class="btn sm pill ' + (p.likedByMe ? '' : 'neutral') + '" aria-pressed="' + p.likedByMe + '" data-act="blike">♥ ' +
      esc(T('좋아요', 'Like')) + ' ' + p.likeCount + '</button>';
  if (can.manage) {
    h += '<button type="button" class="btn sm neutral" data-act="bedit">' + esc(T('수정', 'Edit')) + '</button>' +
      '<button type="button" class="btn sm neutral danger" data-act="bdelete">' + esc(T('삭제', 'Delete')) + '</button>';
  } else if (can.report || !S.loggedIn) {
    h += '<button type="button" class="btn sm neutral" data-act="breport" data-type="post" data-id="' + p.id + '"' + (p.reportedByMe ? ' disabled' : '') + '>' +
      esc(p.reportedByMe ? T('신고함', 'Reported') : T('신고', 'Report')) + '</button>';
  }
  if (can.moderate) {
    h += '<button type="button" class="btn sm neutral" data-act="bhide">' + esc(p.hidden ? T('숨김 해제', 'Unhide') : T('숨기기', 'Hide')) + '</button>';
  }
  h += '</div>' + reportPanel('post', p.id) + '</article>';

  h += '<section style="display:flex;flex-direction:column;gap:10px" aria-labelledby="bcTitle"><h2 class="sec" id="bcTitle">' +
    esc(T('댓글', 'Comments')) + ' ' + comments.filter(function(c){ return !c.hidden && !c.deleted; }).length + '</h2>';
  var roots = comments.filter(function(c){ return c.parentId == null; });
  h += roots.length ? roots.map(function(c){ return commentThreadHtml(c, comments, can); }).join('')
    : '<p class="empty">' + esc(T('아직 댓글이 없어요.', 'No comments yet.')) + '</p>';
  h += '</section>';

  if (can.comment) {
    h += '<section class="card" aria-labelledby="bcFormTitle"><h2 class="sec" id="bcFormTitle">' + esc(T('댓글 쓰기', 'Write a comment')) + '</h2>' +
      '<label class="sr-only" for="bcBody">' + esc(T('댓글 내용', 'Comment')) + '</label>' +
      '<textarea id="bcBody" class="input" rows="3" maxlength="' + LIMIT.comment + '" placeholder="' + esc(T('댓글을 남겨 보세요. 어떤 언어로 써도 괜찮아요.', 'Leave a comment. Any language is fine.')) + '">' + esc(S.bcDraft[p.id] || '') + '</textarea>' +
      '<p class="error hidden" id="bcError" role="alert"></p>' +
      '<button type="button" class="btn" data-act="bcsend" style="align-self:flex-end">' + esc(T('댓글 등록', 'Post comment')) + '</button></section>';
  } else {
    h += '<div class="empty">' + esc(T('로그인하면 댓글을 쓸 수 있어요.', 'Log in to write a comment.')) +
      '<br><br><button type="button" class="btn sm" data-act="bcomment-login">' + esc(T('로그인', 'Log in')) + '</button></div>';
  }
  h += '<p class="muted small" style="margin:0;line-height:1.6">' + esc(T('서로 존중해 주세요. 광고·욕설·개인정보가 담긴 글은 신고할 수 있고, 신고가 3건 쌓이면 자동으로 숨겨져요. 작성자는 \'유학생\'으로만 보여요.',
    'Please be respectful. You can report ads, abuse or personal information; posts are hidden automatically after 3 reports. Writers are shown only as "Student".')) + '</p>';
  box.innerHTML = h;
}

function curPost(){ return S.bDetail && S.bDetail.data ? S.bDetail.data.post : null; }

// ---------- 글쓰기 / 수정 ----------

function loadDraft(){ try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; } }
function saveDraft(){
  if (S.bEditing) return null; // 수정 중인 글은 임시 저장하지 않는다
  var d = loadDraft() || { requestId: newRequestId() };
  d.cat = $('#bCat').value; d.title = $('#bTitle').value; d.body = $('#bBody').value;
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) { /* 이번 화면에서만 */ }
  return d;
}
function clearDraft(){ try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) {} }

function catSelect(selected){
  return '<option value="">' + esc(T('카테고리를 골라 주세요', 'Choose a category')) + '</option>' + BCATS.map(function(c){
    return '<option value="' + c.code + '"' + (c.code === selected ? ' selected' : '') + '>' + esc(T(c.ko, c.en)) + '</option>';
  }).join('');
}

function updateCounts(){
  $('#bTitleCount').textContent = T('남은 글자: ', 'Characters left: ') + (LIMIT.title - $('#bTitle').value.length);
  $('#bBodyCount').textContent = T('남은 글자: ', 'Characters left: ') + (LIMIT.body - $('#bBody').value.length);
}

export function renderBWrite(){
  var sel = $('#bCat');
  if (!sel) return;
  sel.innerHTML = catSelect(sel.value);
  $('#bWriteTitle').textContent = S.bEditing ? T('글 수정', 'Edit post') : T('글쓰기', 'Write a post');
  $('#bWriteBtn').textContent = S.bEditing ? T('저장', 'Save') : T('글 등록', 'Post');
  updateCounts();
}

function enterWrite(){
  $('#bWriteError').classList.add('hidden');
  if (S.bEditing) {
    var p = S.bEditing;
    $('#bCat').innerHTML = catSelect(p.category);
    $('#bTitle').value = p.title;
    $('#bBody').value = p.body;
  } else {
    var d = loadDraft() || {};
    $('#bCat').innerHTML = catSelect(d.cat || (S.bCat || ''));
    $('#bTitle').value = d.title || '';
    $('#bBody').value = d.body || '';
  }
  renderBWrite();
}

function writeError(text){ var el = $('#bWriteError'); el.textContent = text; el.classList.remove('hidden'); }

async function submitWrite(e){
  e.preventDefault();
  $('#bWriteError').classList.add('hidden');
  var cat = $('#bCat').value, title = $('#bTitle').value.trim(), body = $('#bBody').value.trim();
  if (!cat) { writeError(T('카테고리를 골라 주세요.', 'Please choose a category.')); $('#bCat').focus(); return; }
  if (!title || !body) { writeError(T('제목과 내용을 모두 적어 주세요.', 'Please fill in both the title and the details.')); return; }
  var btn = $('#bWriteBtn');
  btn.disabled = true;
  var r;
  if (S.bEditing) {
    r = await api('PATCH', '/api/board?id=' + S.bEditing.id, { category: cat, title: title, body: body });
  } else {
    var d = saveDraft();
    r = await api('POST', '/api/board', { requestId: d.requestId, category: cat, title: title, body: body });
  }
  btn.disabled = false;
  if (!r.ok) {
    if (r.error.code === 'login_required') { requireLogin('bwrite', T('로그인이 끝나면 쓰던 글을 그대로 올릴 수 있어요.', 'After logging in, you can post what you were writing.')); return; }
    writeError(errorText(r.error));
    return;
  }
  var editing = !!S.bEditing;
  S.bEditing = null;
  if (!editing) clearDraft();
  $('#bWriteForm').reset();
  S.currentB = r.data.post.id;
  S.bDetail = { id: S.currentB, data: null, loading: true, error: null };
  // 글쓰기 화면은 기록에 남기지 않는다: 뒤로 가기 = 목록 (수정이면 기록의 이전 상세 화면도 뺀다)
  if (editing) S.hist.pop();
  go('bdetail', true);
  toast(editing ? T('글을 고쳤어요', 'Post updated') : T('글을 올렸어요', 'Your post is up'));
}

// ---------- 버튼 동작 ----------

async function patchPost(change, okMsg){
  var p = curPost(); if (!p) return;
  var r = await api('PATCH', '/api/board?id=' + p.id, change);
  if (!r.ok) { toast(errorText(r.error)); return; }
  S.bDetail.data.post = Object.assign({}, p, r.data.post);
  toast(okMsg);
  renderBDetail();
}

function replaceComment(c){
  S.bDetail.data.comments = S.bDetail.data.comments.map(function(x){ return x.id === c.id ? Object.assign({}, x, c) : x; });
}

export const boardActions = {
  bwrite: function(){
    S.bEditing = null;
    if (requireLogin('bwrite', T('글을 쓰려면 로그인해 주세요.', 'Please log in to write a post.'))) go('bwrite');
  },
  bscope: function(el){ S.bScope = el.dataset.scope; loadBoard(false); },
  bcat: function(el){ S.bCat = el.dataset.cat; loadBoard(false); },
  bretry: function(){ loadBoard(false); },
  bmore: function(){ loadBoard(true); },
  openb: function(el){ S.currentB = +el.dataset.id; S.bEditComment = null; S.bReport = null; S.bcReplyTo = null; go('bdetail'); },
  bdretry: function(){ loadBDetail(); },
  blike: async function(el){
    if (!requireLogin('bdetail', T('로그인하면 좋아요를 누를 수 있어요.', 'Log in to like posts.'))) return;
    var p = curPost(); if (!p) return;
    el.disabled = true;
    var r = await api(p.likedByMe ? 'DELETE' : 'PUT', '/api/board?action=like&id=' + p.id);
    el.disabled = false;
    if (!r.ok) { toast(errorText(r.error)); return; }
    p.likeCount = r.data.likeCount; p.likedByMe = r.data.likedByMe;
    renderBDetail();
  },
  bedit: function(){ var p = curPost(); if (!p) return; S.bEditing = p; go('bwrite'); },
  bdelete: async function(){
    var p = curPost(); if (!p) return;
    if (!window.confirm(T('이 글을 삭제할까요? 댓글도 함께 지워지고 되돌릴 수 없어요.', 'Delete this post? Its comments are deleted too, and this cannot be undone.'))) return;
    var r = await api('DELETE', '/api/board?id=' + p.id);
    if (!r.ok) { toast(errorText(r.error)); return; }
    S.bDetail = null;
    toast(T('글을 삭제했어요', 'Post deleted'));
    go('blist');
  },
  bhide: function(){
    var p = curPost(); if (!p) return;
    patchPost({ hidden: !p.hidden }, p.hidden ? T('숨김을 해제했어요', 'Unhidden') : T('숨겼어요', 'Hidden'));
  },
  breport: function(el){
    if (!requireLogin('bdetail', T('로그인하면 신고할 수 있어요.', 'Log in to report.'))) return;
    S.bReport = el.dataset.type ? { type: el.dataset.type, id: +el.dataset.id } : null;
    renderBDetail();
  },
  breportsend: async function(el){
    var t = S.bReport; if (!t) return;
    var body = t.type === 'post' ? { postId: t.id } : { commentId: t.id };
    body.reason = el.dataset.reason;
    el.disabled = true;
    var r = await api('POST', '/api/board?action=report', body);
    S.bReport = null;
    if (!r.ok) { toast(errorText(r.error)); renderBDetail(); return; }
    toast(r.data.already ? T('이미 신고했어요', 'You already reported this') :
      r.data.hidden ? T('신고했어요. 신고가 쌓여 숨겨졌어요.', 'Reported. It is now hidden.') : T('신고했어요. 운영진이 확인할게요.', 'Reported. Moderators will check it.'));
    if (r.data.hidden && t.type === 'post' && !isMod()) { S.bDetail = null; go('blist'); return; }
    loadBDetail();
  },
  'bcomment-login': function(){ requireLogin('bdetail', T('로그인하면 댓글을 쓸 수 있어요.', 'Log in to write a comment.')); },
  bcreply: function(el){
    var id = +el.dataset.id;
    if (!S.bcReplyDraft[id]) S.bcReplyDraft[id] = '';
    if (!S.bcReplyReq[id]) S.bcReplyReq[id] = newRequestId();
    S.bcReplyTo = S.bcReplyTo === id ? null : id;
    renderBDetail();
    var field = document.getElementById('bcReplyBody-' + id);
    if (field) field.focus();
  },
  bcreplycancel: function(){ S.bcReplyTo = null; renderBDetail(); },
  bcreplysend: async function(el){
    var p = curPost(), parentId = +el.dataset.id;
    if (!p) return;
    var field = document.getElementById('bcReplyBody-' + parentId);
    var er = document.getElementById('bcReplyError-' + parentId);
    if (!field || !er) return;
    var text = field.value.trim();
    if (!text) { er.textContent = T('답글 내용을 적어 주세요.', 'Please write a reply.', '请输入回复内容。'); er.classList.remove('hidden'); return; }
    S.bcReplyDraft[parentId] = field.value;
    if (!S.bcReplyReq[parentId]) S.bcReplyReq[parentId] = newRequestId();
    el.disabled = true;
    var r = await api('POST', '/api/board?action=comment', { requestId: S.bcReplyReq[parentId], postId: p.id, parentCommentId: parentId, body: text });
    el.disabled = false;
    if (!r.ok) { er.textContent = errorText(r.error); er.classList.remove('hidden'); return; }
    delete S.bcReplyDraft[parentId]; delete S.bcReplyReq[parentId]; S.bcReplyTo = null;
    toast(T('답글을 달았어요', 'Reply posted', '已发布回复'));
    loadBDetail();
  },
  bcsend: async function(el){
    var p = curPost(); if (!p) return;
    var text = $('#bcBody').value.trim();
    var er = $('#bcError');
    if (!text) { er.textContent = T('댓글 내용을 적어 주세요.', 'Please write a comment.'); er.classList.remove('hidden'); return; }
    S.bcDraft[p.id] = $('#bcBody').value;
    if (!S.bcReq[p.id]) S.bcReq[p.id] = newRequestId();
    el.disabled = true;
    var r = await api('POST', '/api/board?action=comment', { requestId: S.bcReq[p.id], postId: p.id, body: text });
    el.disabled = false;
    if (!r.ok) { er.textContent = errorText(r.error); er.classList.remove('hidden'); return; }
    delete S.bcDraft[p.id]; delete S.bcReq[p.id];
    toast(T('댓글을 달았어요', 'Comment posted'));
    loadBDetail();
  },
  bcedit: function(el){ S.bEditComment = el.dataset.id ? +el.dataset.id : null; renderBDetail(); var t = $('#bcEdit'); if (t) t.focus(); },
  bcsave: async function(el){
    var id = +el.dataset.id, text = $('#bcEdit').value.trim();
    if (!text) { toast(T('댓글 내용을 적어 주세요.', 'Please write a comment.')); return; }
    el.disabled = true;
    var r = await api('PATCH', '/api/board?action=comment&id=' + id, { body: text });
    el.disabled = false;
    if (!r.ok) { toast(errorText(r.error)); return; }
    S.bEditComment = null;
    replaceComment(r.data.comment);
    toast(T('댓글을 고쳤어요', 'Comment updated'));
    renderBDetail();
  },
  bcdelete: async function(el){
    var id = +el.dataset.id;
    if (!window.confirm(T('이 댓글을 삭제할까요?', 'Delete this comment?'))) return;
    var r = await api('DELETE', '/api/board?action=comment&id=' + id);
    if (!r.ok) { toast(errorText(r.error)); return; }
    toast(T('댓글을 삭제했어요', 'Comment deleted'));
    loadBDetail();
  },
  bchide: async function(el){
    var id = +el.dataset.id;
    var c = S.bDetail.data.comments.filter(function(x){ return x.id === id; })[0];
    if (!c) return;
    var r = await api('PATCH', '/api/board?action=comment&id=' + id, { hidden: !c.hidden });
    if (!r.ok) { toast(errorText(r.error)); return; }
    replaceComment(r.data.comment);
    toast(c.hidden ? T('숨김을 해제했어요', 'Unhidden') : T('숨겼어요', 'Hidden'));
    renderBDetail();
  }
};

export function initBoard(){
  onEnter.blist = function(){ S.commTab = 'board'; loadBoard(false); };
  onEnter.bdetail = function(){ loadBDetail(); };
  onEnter.bwrite = enterWrite;

  $('#bSearch').addEventListener('input', function(){
    clearTimeout(searchTimer);
    var v = this.value.trim();
    searchTimer = setTimeout(function(){ if (v !== S.bQuery) { S.bQuery = v; loadBoard(false); } }, 300);
  });
  $('#bWriteForm').addEventListener('input', function(){ saveDraft(); updateCounts(); });
  $('#bWriteForm').addEventListener('change', function(){ saveDraft(); });
  $('#bWriteForm').addEventListener('submit', submitWrite);
  document.addEventListener('input', function(e){
    if (e.target.id === 'bcBody' && S.bDetail) S.bcDraft[S.bDetail.id] = e.target.value;
    if (e.target.matches('[data-reply-body]')) S.bcReplyDraft[+e.target.dataset.id] = e.target.value;
  });
}
