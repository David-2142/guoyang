// 관리자 화면 (관리자 admin · 직원 staff 계정만, specs/007-admin). 직원·관리자 역할 지정은 관리자만
//   가이드 현황: 가이드 데이터(GET /api/content)로 검토·번역 상태를 보여준다 (내용 수정은 데이터 파일 → 배포)
//   학생 도우미 관리: 도우미 신청 승인·거절, 학교 이메일로 역할 지정·해제 (/api/admin)
//   신고·숨김 관리: 자유게시판의 신고·숨김 글과 댓글을 숨기기·문제없음·삭제 (/api/admin)
// 서버가 모든 요청에서 staff 인지 다시 확인한다. 화면 전환 버튼은 staff 에게만 보인다.

import { api, errorText } from '../api.js';
import { D } from '../content.js';
import { $, $$, esc, toast } from '../dom.js';
import { scopeLabelKo } from '../i18n.js';
import { S } from '../state.js';

const REVIEW_DAYS = 180;   // 마지막 확인 뒤 이 기간이 지나면 "검토 필요"
const TITLES = { guides: '가이드 현황', helpers: '학생 도우미 관리', reports: '신고·숨김 관리' };
const REASON = { spam: '광고·도배', abuse: '욕설·비방', personal: '개인정보', illegal: '불법', other: '기타' };
const ROLE = { student: '학생', helper: '학생 도우미', staff: '직원', admin: '관리자' };
const HIGH = { staff: true, admin: true };   // 관리자만 주고 뺄 수 있는 역할
const BOARD_CAT = { info: '정보', market: '중고거래', meetup: '모임', life: '생활', etc: '기타' };

// 관리자 화면 상태 (이 모듈 안에서만)
const A = {
  view: 'student', tab: 'guides', appView: 'pending', busy: false, error: null,
  counts: null, apps: null, members: null, queue: null
};

export function isStaff(){ return !!S.user && (S.user.role === 'staff' || S.user.role === 'admin'); }
function isAdmin(){ return !!S.user && S.user.role === 'admin'; }

function needsReview(g){
  if (!g.reviewed_on) return true;
  return (Date.now() - new Date(g.reviewed_on + 'T00:00:00+09:00').getTime()) / 864e5 > REVIEW_DAYS;
}

function day(iso){
  if (!iso) return '-';
  var d = new Date(iso);
  var k = new Date(d.getTime() + 9 * 3600e3); // 한국 시간
  return k.toISOString().slice(0, 10) + ' ' + k.toISOString().slice(11, 16);
}

function showView(v){
  A.view = v;
  $$('[data-act="view"]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.view === v)); });
  $('#student').classList.toggle('hidden', v !== 'student');
  $('#admin').classList.toggle('hidden', v !== 'admin');
}

// ----- 서버에서 불러오기 -----

async function get(op){
  var r = await api('GET', '/api/admin?op=' + op);
  if (!r.ok) throw r.error;
  return r.data;
}

/** 지금 탭에 필요한 것 + 요약 숫자를 다시 불러온다 */
async function loadAdmin(){
  if (!isStaff()) return;
  A.busy = true; A.error = null; renderAdmin();
  try {
    var jobs = [get('summary').then(function(d){ A.counts = d.counts; })];
    if (A.tab === 'helpers') {
      jobs.push(get('applications&status=' + A.appView).then(function(d){ A.apps = d.items; }));
      jobs.push(get('members').then(function(d){ A.members = d.items; }));
    }
    if (A.tab === 'reports') jobs.push(get('reports').then(function(d){ A.queue = d.items; }));
    await Promise.all(jobs);
  } catch (e) {
    A.error = errorText(e);
    // 로그아웃됐거나 역할이 바뀌었으면 지금 상태를 다시 받아 관리자 화면을 닫는다
    if (e && (e.code === 'forbidden' || e.code === 'login_required')) {
      var me = await api('GET', '/api/me');
      S.user = me.ok && me.data ? me.data.user : null;
      S.loggedIn = !!S.user;
    }
  }
  A.busy = false;
  renderAdmin();
}

async function post(op, body){
  var r = await api('POST', '/api/admin?op=' + op, body);
  if (!r.ok) { toast(adminError(r.error)); return null; }
  return r.data;
}

function adminError(e){
  switch (e && e.code) {
    case 'admin_only': return '직원·관리자 역할은 관리자만 주거나 뺄 수 있어요.';
    case 'own_role': return '내 역할은 바꿀 수 없어요. 다른 직원에게 부탁해 주세요.';
    case 'not_registered': return '가입하지 않은 이메일이에요. 먼저 그 학교 이메일로 회원가입해야 해요.';
    case 'already_decided': return '이미 처리됐거나 신청자가 취소한 신청이에요.';
    default: return errorText(e);
  }
}

// ----- 그리기 -----

export function renderAdmin(){
  var staff = isStaff();
  $('#viewSeg').classList.toggle('hidden', !staff);
  $('#viewLbl').classList.toggle('hidden', !staff);
  if (!staff && A.view === 'admin') showView('student');
  if (!staff) return;

  $$('.admin-nav [data-act="atab"]').forEach(function(b){
    if (b.dataset.tab === A.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#adminTitle').textContent = TITLES[A.tab];
  $('#adminWho').textContent = ROLE[S.user.role];
  $$('#roleSel option[data-high]').forEach(function(o){ o.hidden = o.disabled = !isAdmin(); });
  if (!isAdmin() && HIGH[$('#roleSel').value]) $('#roleSel').value = 'helper';
  ['guides', 'helpers', 'reports'].forEach(function(t){
    $('#a' + t[0].toUpperCase() + t.slice(1)).classList.toggle('hidden', A.tab !== t);
  });
  var err = $('#adminError');
  err.textContent = A.error || '';
  err.classList.toggle('hidden', !A.error);

  renderStats();
  if (A.tab === 'guides') renderGuides();
  if (A.tab === 'helpers') { renderApps(); renderMembers(); }
  if (A.tab === 'reports') renderQueue();
}

function renderStats(){
  var c = A.counts;
  var n = function(v){ return c ? v : '…'; };
  var review = D.guides.filter(needsReview).length;
  var flagged = c ? c.flaggedPosts + c.flaggedComments : 0;
  var stats = [
    ['전체 가이드', D.guides.length, false],
    ['검토 필요 가이드', review, review > 0],
    ['도우미 신청 대기', n(c && c.pendingApplications), c && c.pendingApplications > 0],
    ['신고·숨김 (글+댓글)', n(flagged), flagged > 0],
    ['답변 대기 질문', n(c && c.waitingQuestions), c && c.waitingQuestions > 0],
    ['도우미 / 직원 / 관리자', c ? c.helpers + ' / ' + c.staff + ' / ' + c.admins : '…', false]
  ];
  $('#stats').innerHTML = stats.map(function(s){
    return '<div class="stat"><span>' + esc(s[0]) + '</span><b' + (s[2] ? ' style="color:var(--warn-strong)"' : '') + '>' + esc(String(s[1])) + '</b></div>';
  }).join('');
  badge('#aHelpersBadge', c && c.pendingApplications);
  badge('#aReportsBadge', flagged);
}

function badge(sel, count){
  var el = $(sel);
  el.textContent = count ? String(count) : '';
  el.classList.toggle('hidden', !count);
}

function renderGuides(){
  $('#gtable').innerHTML = D.guides.map(function(g){
    var en = g.title_en && g.action_en;
    var rv = needsReview(g);
    return '<tr><td><b>' + esc(g.title_ko) + '</b><br><span class="muted small">' + esc(g.id) + '</span></td><td>' + esc(g.category) + '</td><td>' + esc(scopeLabelKo(g.scope)) + '</td>' +
      '<td>' + (en ? '한국어 · 영어' : '<span style="color:var(--warn-strong);font-weight:700">영어 번역 필요</span>') + '</td>' +
      '<td>' + ((g.source_ids || []).length) + '개</td><td>' + esc(g.reviewed_on || '미확인') + '</td>' +
      '<td><span class="chip ' + (rv ? 'st-wait">검토 필요' : 'st-solved">게시 중') + '</span></td></tr>';
  }).join('');
}

function loadingOr(list, empty){
  if (list === null) return '<p class="muted small" style="margin:0">' + (A.busy ? '불러오는 중…' : '불러오지 못했어요.') + '</p>';
  if (!list.length) return '<p class="muted small" style="margin:0">' + esc(empty) + '</p>';
  return '';
}

function renderApps(){
  $$('[data-act="aappview"]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.v === A.appView)); });
  var box = $('#aApps');
  var msg = loadingOr(A.apps, A.appView === 'pending' ? '대기 중인 신청이 없어요.' : '처리한 신청이 없어요.');
  if (msg) { box.innerHTML = msg; return; }
  box.innerHTML = A.apps.map(function(a){
    var head = '<b>계정 #' + a.userId + '</b> <span class="chip">' + esc(ROLE[a.role] || a.role) + '</span>' +
      (a.status === 'approved' ? ' <span class="chip st-solved">승인함</span>' : a.status === 'rejected' ? ' <span class="chip">거절함</span>' : '');
    var meta = '신청 ' + day(a.createdAt) + (a.decidedAt ? ' · 처리 ' + day(a.decidedAt) : '') + ' · 가입 ' + day(a.userSince).slice(0, 10) + ' · 답변 ' + a.answerCount + '개';
    var btns = a.status === 'pending'
      ? '<span class="aitem-btns"><button type="button" class="btn sm" data-act="adecide" data-id="' + a.id + '" data-v="1">승인</button>' +
        '<button type="button" class="btn sm neutral" data-act="adecide" data-id="' + a.id + '" data-v="0">거절</button></span>'
      : '';
    return '<article class="aitem"><div class="aitem-head"><span>' + head + '</span>' + btns + '</div>' +
      '<p class="muted small" style="margin:0">' + esc(meta) + '</p>' +
      '<p class="aitem-text"><b>사용 가능 언어</b> ' + esc(a.languages) + '</p>' +
      '<p class="aitem-text">' + esc(a.intro) + '</p></article>';
  }).join('');
}

function renderMembers(){
  var box = $('#aMembers');
  var msg = loadingOr(A.members, '도우미·직원 계정이 없어요.');
  if (msg) { box.innerHTML = msg; return; }
  box.innerHTML = A.members.map(function(m){
    var btn = m.me ? '<span class="muted small">나</span>'
      : HIGH[m.role] && !isAdmin() ? '<span class="muted small">관리자만 변경</span>'
      : '<button type="button" class="btn sm neutral" data-act="arole" data-id="' + m.id + '" data-role="student">권한 해제</button>';
    return '<div class="row"><span class="t"><b>계정 #' + m.id + ' <span class="chip role-' + esc(m.role) + '">' + esc(ROLE[m.role]) + '</span></b>' +
      '<span class="muted small">답변 ' + m.answerCount + '개 · 마지막 로그인 ' + esc(day(m.lastLoginAt)) + '</span></span>' + btn + '</div>';
  }).join('');
}

function renderQueue(){
  var box = $('#aQueue');
  var msg = loadingOr(A.queue, '신고되거나 숨겨진 글·댓글이 없어요.');
  if (msg) { box.innerHTML = msg; return; }
  box.innerHTML = A.queue.map(function(x){
    var reasons = Object.keys(x.reasons).map(function(k){ return esc(REASON[k] || k) + ' ' + x.reasons[k]; }).join(', ');
    var state = x.hidden
      ? '<span class="chip st-wait">숨김 (' + (x.hiddenBy === 'reports' ? '신고 누적' : '운영진') + ')</span>'
      : '<span class="chip">보이는 중</span>';
    var data = ' data-kind="' + x.kind + '" data-id="' + x.id + '"';
    var btns = '<span class="aitem-btns">' +
      (x.hidden ? '' : '<button type="button" class="btn sm" data-act="amod" data-action="hide"' + data + '>숨기기</button>') +
      '<button type="button" class="btn sm neutral" data-act="amod" data-action="restore"' + data + '>문제없음</button>' +
      '<button type="button" class="btn sm neutral danger" data-act="amod" data-action="delete"' + data + '>삭제</button></span>';
    var where = x.kind === 'post' ? '글' : '댓글 · 글 「' + esc(x.postTitle) + '」';
    return '<article class="aitem"><div class="aitem-head"><span><b>' + where + '</b> ' + state + ' <span class="chip warn">신고 ' + x.reportCount + '</span></span>' + btns + '</div>' +
      '<p class="muted small" style="margin:0">작성 ' + esc(day(x.createdAt)) + (reasons ? ' · 사유: ' + reasons : '') + '</p>' +
      (x.kind === 'post' ? '<p class="aitem-text"><b>' + esc(x.postTitle) + '</b></p>' : '') +
      '<p class="aitem-text">' + esc(x.body) + '</p></article>';
  }).join('');
}

// ----- 버튼 -----

export const adminActions = {
  // 상단 "보기": 학생 화면 / 관리자 화면 전환 (관리자 화면은 admin·staff 만)
  view: function(el){
    var v = el.dataset.view;
    if (v === 'admin' && !isStaff()) { toast('관리자·직원 계정으로 로그인해야 볼 수 있어요'); return; }
    showView(v);
    if (v === 'admin') loadAdmin(); else renderAdmin();
  },
  atab: function(el){ A.tab = el.dataset.tab; A.error = null; renderAdmin(); loadAdmin(); },
  areload: function(){ loadAdmin(); },
  aappview: function(el){ A.appView = el.dataset.v; A.apps = null; renderAdmin(); loadAdmin(); },
  adecide: async function(el){
    var approve = el.dataset.v === '1';
    if (!window.confirm(approve ? '이 학생을 도우미로 승인할까요? 답변 대기 질문에 답할 수 있게 돼요.' : '이 신청을 거절할까요?')) return;
    el.disabled = true;
    var d = await post('decide', { id: Number(el.dataset.id), approve: approve });
    if (d) toast(approve ? '도우미로 승인했어요' : '신청을 거절했어요');
    loadAdmin();
  },
  arole: async function(el){
    var role = el.dataset.role;
    if (!window.confirm('계정 #' + el.dataset.id + '을(를) ' + ROLE[role] + '(으)로 바꿀까요?')) return;
    el.disabled = true;
    var d = await post('role', { userId: Number(el.dataset.id), role: role });
    if (d) toast('역할을 바꿨어요: ' + ROLE[d.user.role]);
    loadAdmin();
  },
  amod: async function(el){
    var a = el.dataset.action;
    var what = el.dataset.kind === 'post' ? '글' : '댓글';
    var ask = { hide: '이 ' + what + '을(를) 숨길까요? 작성자와 운영진만 보게 돼요.',
      restore: '문제없음으로 처리할까요? 신고 기록이 지워지고 다시 모두에게 보여요.',
      delete: '이 ' + what + '을(를) 삭제할까요? 되돌릴 수 없어요.' }[a];
    if (!window.confirm(ask)) return;
    el.disabled = true;
    var d = await post('moderate', { kind: el.dataset.kind, id: Number(el.dataset.id), action: a });
    if (d) toast({ hide: '숨겼어요', restore: '문제없음으로 처리했어요', delete: '삭제했어요' }[a]);
    loadAdmin();
  }
};

export function initAdmin(){
  $('#roleForm').addEventListener('submit', async function(e){
    e.preventDefault();
    var email = $('#roleEmail').value.trim().toLowerCase();
    var role = $('#roleSel').value;
    if (!/^[a-z0-9._%+-]{1,64}@kangnam\.ac\.kr$/.test(email)) { toast('학교 이메일(@kangnam.ac.kr)을 입력해 주세요'); return; }
    if (!window.confirm(email + ' 계정을 ' + ROLE[role] + '(으)로 바꿀까요?')) return;
    var btn = $('#roleBtn');
    btn.disabled = true;
    var d = await post('role', { email: email, role: role });
    btn.disabled = false;
    if (d) { toast('역할을 바꿨어요: 계정 #' + d.user.id + ' → ' + ROLE[d.user.role]); $('#roleEmail').value = ''; }
    loadAdmin();
  });
}
