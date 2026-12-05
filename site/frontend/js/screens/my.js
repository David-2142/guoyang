// My 탭: 내 상황(이 기기에만 저장) + 내 카드 + 내 질문·연락처·알림·설정 바로가기

import { CARD_INFO } from '../cards.js';
import { api, errorText } from '../api.js';
import { $, esc, toast } from '../dom.js';
import { T } from '../i18n.js';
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
