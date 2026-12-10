// My 탭: 내 상황(이 기기에만 저장) + 학생 도우미 신청 + 내 카드 + 내 질문·연락처·알림·설정 바로가기

import { CARD_INFO } from '../cards.js';
import { api, errorText } from '../api.js';
import { $, esc, toast } from '../dom.js';
import { T } from '../i18n.js';
import { onEnter } from '../nav.js';
import { render } from '../render.js';
import { S } from '../state.js';
import { roleLabel, setUser } from './auth.js';

const PROFILE_OPT = {
  status: [['exchange', '교환학생', 'Exchange student'], ['degree', '학위과정', 'Degree student'], ['language', '어학연수', 'Korean language program']],
  housing: [['dorm', '기숙사', 'Dormitory'], ['offcampus', '자취', 'Off-campus']]
};
const PROFILE_KEY = 'knu_helper_profile_v1';

export function loadProfile(){ try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null') || {status: '', housing: ''}; } catch (e) { return {status: '', housing: ''}; } }
function saveProfile(){ try { localStorage.setItem(PROFILE_KEY, JSON.stringify(S.profile)); } catch (e) {} }

// ----- 학생 도우미 신청 (/api/helper-apply, specs/007) -----
// HA.user: 이 상태를 불러온 로그인 (로그인이 바뀌면 다시 불러온다). draft: 쓰던 내용 (다시 그려도 남게)
const HA = { user: null, loading: false, data: null, error: false, busy: false, draft: { languages: '', intro: '' } };

async function loadHelperApp(){
  if (!S.user) return;
  HA.user = S.user; HA.loading = true; HA.error = false;
  var r = await api('GET', '/api/helper-apply');
  if (HA.user !== S.user) return; // 그 사이 로그아웃·재로그인
  HA.loading = false;
  if (r.ok) { HA.data = r.data; if (S.user.role !== r.data.role) { S.user = { role: r.data.role }; HA.user = S.user; render(); return; } }
  else HA.error = true;
  renderMy();
}

function helperCard(){
  if (!S.loggedIn) return '';
  if (HA.user !== S.user && !HA.loading) { HA.data = null; loadHelperApp(); }
  if (S.user.role !== 'student') return '';
  var head = '<h2 class="sec">' + T('학생 도우미 신청', 'Apply to be a student helper') + '</h2>';
  if (HA.error) return '<section class="card">' + head + '<p class="muted" style="margin:0">' + T('신청 상태를 불러오지 못했어요.', 'Could not load your application.') + '</p></section>';
  if (!HA.data) return '<section class="card">' + head + '<p class="muted" style="margin:0">' + T('불러오는 중…', 'Loading…') + '</p></section>';
  var app = HA.data.application;
  if (app && app.status === 'pending') {
    return '<section class="card">' + head +
      '<p style="margin:0">' + esc(T('신청을 검토하고 있어요. 신청일: ', 'Your application is under review. Applied: ')) + esc((app.createdAt || '').slice(0, 10)) + '</p>' +
      '<p class="muted small" style="margin:0">' + esc(app.languages) + '</p>' +
      '<button type="button" class="btn sm neutral" style="align-self:flex-start" data-act="hacancel"' + (HA.busy ? ' disabled' : '') + '>' + T('신청 취소', 'Cancel application') + '</button></section>';
  }
  return '<section class="card">' + head +
    '<p class="muted" style="margin:0;line-height:1.6">' + T('학생 도우미는 유학생 질문에 답변하고 게시판 신고를 확인해요. 직원이 신청을 보고 승인해요.', 'Student helpers answer international students\' questions and check board reports. Staff review each application.') + '</p>' +
    (app && app.status === 'rejected' ? '<p class="notice" style="margin:0">' + T('지난 신청이 승인되지 않았어요. 내용을 고쳐 다시 신청할 수 있어요.', 'Your last application was not approved. You can edit it and apply again.') + '</p>' : '') +
    '<div class="haform">' +
      '<label class="legend" for="haLang">' + T('사용 가능 언어', 'Languages you can use') + '</label>' +
      '<input class="input" id="haLang" maxlength="100" autocomplete="off" placeholder="' + esc(T('예: 한국어, English, 中文', 'e.g. 한국어, English, 中文')) + '" value="' + esc(HA.draft.languages) + '">' +
      '<label class="legend" for="haIntro">' + T('자기소개 (학과·학년, 도울 수 있는 것)', 'About you (major, year, how you can help)') + '</label>' +
      '<textarea class="input" id="haIntro" rows="4" maxlength="500">' + esc(HA.draft.intro) + '</textarea>' +
      '<button type="button" class="btn" data-act="haapply"' + (HA.busy ? ' disabled' : '') + '>' + T('신청하기', 'Apply') + '</button>' +
    '</div></section>';
}

export function initMy(){
  onEnter.my = function(){ if (S.user && !HA.loading) loadHelperApp(); };
  document.addEventListener('input', function(e){
    if (e.target.id === 'haLang') HA.draft.languages = e.target.value;
    if (e.target.id === 'haIntro') HA.draft.intro = e.target.value;
  });
}

export function renderMy(){
  function seg(field){
    return '<div class="pick" role="group">' + PROFILE_OPT[field].map(function(o){
      return '<button type="button" data-act="profile" data-field="' + field + '" data-v="' + o[0] + '" aria-pressed="' + (S.profile[field] === o[0]) + '">' + esc(T(o[1], o[2])) + '</button>';
    }).join('') + '</div>';
  }
  var role = S.user && S.user.role !== 'student' ? ' <span class="chip role-' + esc(S.user.role) + '">' + esc(roleLabel(S.user.role)) + '</span>' : '';
  $('#myBody').innerHTML =
    '<section class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:16px">' +
      (S.loggedIn ? esc(T('학교 이메일로 로그인됨', 'Logged in with school email')) + role : esc(T('로그인하지 않음', 'Not logged in'))) + '</b>' +
      '<button type="button" class="btn sm ' + (S.loggedIn ? 'neutral' : '') + '" data-act="authlink">' + (S.loggedIn ? T('로그아웃', 'Log out') : T('로그인', 'Log in')) + '</button></div>' +
      (S.loggedIn ? '<button type="button" class="textlink" style="align-self:flex-start;color:var(--muted)" data-act="withdraw">' + esc(T('탈퇴하기', 'Delete my account')) + '</button>' : '') +
    '</section>' +
    helperCard() +
    '<section class="card"><h2 class="sec">' + T('내 상황', 'My situation') + '</h2>' +
      '<span class="legend">' + T('신분', 'Student type') + '</span>' + seg('status') +
      '<span class="legend">' + T('사는 곳', 'Housing') + '</span>' + seg('housing') +
      '<p class="srcnote" style="margin:0">' + T('다음 단계에서 이 정보로 나에게 맞는 가이드만 골라 보여줄 예정이에요. 이 기기에만 저장돼요.', 'Next step: this will filter guides for you. Saved on this device only.') + '</p></section>' +
    '<h2 class="sec">' + T('내 보여주기 카드', 'My show-to-staff cards') + '</h2><div class="quick">' +
      ['addr', 'med', 'diet'].map(function(t){ var i = CARD_INFO[t]; return '<button type="button" class="cat" data-act="mycard" data-type="' + t + '"><b>' + esc(T(i.ko, i.en)) + '</b><span>' + esc(T(i.subKo, i.subEn)) + '</span></button>'; }).join('') + '</div>' +
    '<div class="menu">' +
      '<button type="button" data-act="myq">' + T('내 질문', 'My questions') + '<span>›</span></button>' +
      '<button type="button" data-act="open" data-screen-to="contacts">' + T('전체 연락처', 'All contacts') + '<span>›</span></button>' +
      '<button type="button" data-act="open" data-screen-to="notif">' + T('알림', 'Notifications') + '<span>›</span></button>' +
      '<button type="button" data-act="open" data-screen-to="settings">' + T('설정', 'Settings') + '<span>›</span></button>' +
    '</div>';
}

export const myActions = {
  haapply: async function(){
    var body = { languages: HA.draft.languages.trim(), intro: HA.draft.intro.trim() };
    if (!body.languages || !body.intro) { toast(T('사용 가능 언어와 자기소개를 써 주세요.', 'Please fill in your languages and a short introduction.')); return; }
    HA.busy = true; renderMy();
    var r = await api('POST', '/api/helper-apply', body);
    HA.busy = false;
    if (!r.ok) { toast(errorText(r.error)); renderMy(); return; }
    HA.data = { role: S.user.role, application: r.data.application };
    HA.draft = { languages: '', intro: '' };
    toast(T('신청했어요. 직원이 확인하면 역할이 바뀌어요.', 'Applied. Your role changes once staff approve it.'));
    renderMy();
  },
  hacancel: async function(){
    if (!window.confirm(T('도우미 신청을 취소할까요?', 'Cancel your helper application?'))) return;
    HA.busy = true; renderMy();
    var r = await api('DELETE', '/api/helper-apply');
    HA.busy = false;
    if (!r.ok) { toast(errorText(r.error)); loadHelperApp(); return; }
    HA.data = { role: S.user.role, application: r.data.application };
    toast(T('신청을 취소했어요', 'Application cancelled'));
    renderMy();
  },
  profile: function(el){
    var f = el.dataset.field, v = el.dataset.v;
    S.profile[f] = S.profile[f] === v ? '' : v;
    saveProfile(); renderMy();
  },
  // 탈퇴 (FR-005b): 비공개 질문은 삭제, 공개 질문·답변은 작성자 정보 없이 남는다
  withdraw: async function(){
    if (!window.confirm(T('탈퇴할까요? 비공개 질문은 삭제되고, 공개 질문·답변은 작성자 정보 없이 남아요. 되돌릴 수 없어요.',
      'Delete your account? Private questions are deleted. Public questions and answers stay without any author information. This cannot be undone.'))) return;
    var r = await api('DELETE', '/api/me', { confirm: true });
    if (!r.ok) { toast(errorText(r.error)); return; }
    setUser(null);
    S.tab = 'all';
    toast(T('탈퇴했어요', 'Your account was deleted'));
    render();
  }
};
