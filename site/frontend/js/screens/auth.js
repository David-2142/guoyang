// 로그인: 학교 이메일 + 비밀번호. 메일 인증 코드는 회원가입(처음 한 번)과 비밀번호 재설정에만 쓴다.
// 로그인 상태는 서버 쿠키(HttpOnly)로 유지되고, 화면은 /api/me 로 역할만 안다 (이메일 주소는 받지 않는다).
// 화면 상태: mode = login | signup | reset,  signup·reset 은 step = email(코드 받기) → code(코드 + 새 비밀번호)

import { api, errorText } from '../api.js';
import { $, toast } from '../dom.js';
import { T } from '../i18n.js';
import { go } from '../nav.js';
import { render } from '../render.js';
import { S } from '../state.js';

const SCHOOL = /^[a-z0-9._%+-]{1,64}@kangnam\.ac\.kr$/;
var mode = 'login';
var step = 'email';
var resendTimer = null;
var resendAt = 0;      // 이 시각(ms) 뒤에 코드를 다시 받을 수 있다
var pendingEmail = ''; // 코드를 보낸 주소 (이 화면에만, 저장하지 않는다)

export function setUser(user){
  S.user = user || null;
  S.loggedIn = !!S.user;
}

export function isAnswerer(){ return !!S.user && (S.user.role === 'admin' || S.user.role === 'staff' || S.user.role === 'helper'); }

export function roleLabel(role){
  return role === 'admin' ? T('관리자', 'Admin') : role === 'staff' ? T('직원', 'Staff') : role === 'helper' ? T('학생 도우미', 'Student helper') : T('학생', 'Student');
}

/** 앱 시작 시: 쿠키가 있으면 로그인 상태를 불러온다 (실패해도 로그아웃 상태로 계속) */
export async function loadMe(){
  var r = await api('GET', '/api/me');
  setUser(r.ok && r.data ? r.data.user : null);
}

function defaultLoginMsg(){
  return T('로그인하면 질문을 올리고 내 질문을 볼 수 있어요.', 'Log in to post questions and see your own questions.');
}

export function renderAuth(){
  $('#authLink').textContent = S.loggedIn ? T('로그아웃', 'Log out') : T('로그인', 'Log in');
  $('#accState').textContent = S.loggedIn
    ? T('학교 이메일로 로그인됨', 'Logged in with school email') + ' · ' + roleLabel(S.user.role)
    : T('로그인하지 않았어요. 가이드와 카드는 로그인 없이 쓸 수 있어요.', 'Not logged in. Guides and cards work without logging in.');
  renderMode();
  renderResend();
}

function renderMode(){
  $('#authTitle').textContent = mode === 'signup' ? T('회원가입', 'Sign up') : mode === 'reset' ? T('비밀번호 재설정', 'Reset password') : T('로그인', 'Log in');
  var msg = $('#loginMsg');
  if (mode === 'signup') msg.textContent = T('학교 이메일(@kangnam.ac.kr)로 한 번만 가입하면, 다음부터는 이메일과 비밀번호로 로그인해요.', 'Sign up once with your school email (@kangnam.ac.kr). After that, log in with your email and password.');
  else if (mode === 'reset') msg.textContent = T('학교 메일로 받은 인증 코드로 새 비밀번호를 정해요.', 'Set a new password with a code sent to your school email.');
  else if (!msg.dataset.custom) msg.textContent = defaultLoginMsg();
  $('#loginForm').classList.toggle('hidden', mode !== 'login');
  $('#codeReqForm').classList.toggle('hidden', mode === 'login' || step !== 'email');
  $('#codeForm').classList.toggle('hidden', mode === 'login' || step !== 'code');
  $('#verifyBtn').textContent = mode === 'reset' ? T('비밀번호 바꾸기', 'Change password') : T('가입하기', 'Sign up');
}

function setMode(m, keepMsg){
  mode = m; step = 'email'; pendingEmail = ''; stopResendTimer();
  if (!keepMsg) delete $('#loginMsg').dataset.custom;
  ['#loginError', '#codeReqError', '#codeError'].forEach(function(id){ $(id).classList.add('hidden'); });
  renderMode();
}

// 로그인이 안 됐으면 로그인 화면으로 보내고, 로그인 뒤 target 화면으로 돌아오게 한다
export function requireLogin(target, msg){
  if (S.loggedIn) return true;
  S.afterLogin = target;
  setMode('login');
  $('#loginMsg').textContent = msg;
  $('#loginMsg').dataset.custom = '1';
  go('login');
  return false;
}

function showError(id, text){ var el = $(id); el.textContent = text; el.classList.remove('hidden'); }

function renderResend(){
  var b = $('#resendBtn');
  if (!b) return;
  var left = Math.ceil((resendAt - Date.now()) / 1000);
  b.disabled = left > 0;
  b.textContent = left > 0 ? T('코드 다시 받기 (초): ', 'Resend code in (s): ') + left : T('코드 다시 받기', 'Resend code');
}
function startResendTimer(sec){
  resendAt = Date.now() + sec * 1000;
  stopResendTimer();
  renderResend();
  resendTimer = setInterval(function(){ renderResend(); if (Date.now() >= resendAt) stopResendTimer(); }, 1000);
}
function stopResendTimer(){ if (resendTimer) clearInterval(resendTimer); resendTimer = null; }

async function requestCode(email, errorId, btn){
  btn.disabled = true;
  var r = await api('POST', '/api/auth-code', { email: email, lang: S.lang, purpose: mode });
  btn.disabled = false;
  if (!r.ok) {
    showError(errorId, errorText(r.error));
    if (r.error.code === 'resend_too_soon' && pendingEmail === email) startResendTimer(r.error.retryAfterSec || 60);
    return false;
  }
  pendingEmail = email;
  startResendTimer(r.data.resendAfterSec || 60);
  return true;
}

function loggedIn(user, msg){
  setUser(user);
  ['#loginEmail', '#loginPw', '#regEmail', '#loginCode', '#newPw', '#newPw2'].forEach(function(id){ $(id).value = ''; });
  setMode('login');
  var next = S.afterLogin || 'home'; S.afterLogin = null;
  go(next);
  toast(msg);
}

export async function logout(){
  var r = await api('POST', '/api/logout');
  if (!r.ok && r.status !== 0) { toast(errorText(r.error)); return; }
  setUser(null);
  if (S.tab !== 'all') S.tab = 'all';
  if (S.bScope !== 'all') S.bScope = 'all';
  toast(T('로그아웃했어요', 'Logged out'));
  render();
}

export const authActions = {
  authlink: function(){
    if (S.loggedIn) { logout(); return; }
    S.afterLogin = null;
    setMode('login');
    go('login');
  },
  authmode: function(el){
    var email = (mode === 'login' ? $('#loginEmail') : $('#regEmail')).value;
    setMode(el.dataset.mode, true);
    if (mode === 'login') $('#loginEmail').value = email; else $('#regEmail').value = email;
    (mode === 'login' ? $('#loginEmail') : $('#regEmail')).focus();
  },
  codeback: function(){ step = 'email'; pendingEmail = ''; stopResendTimer(); renderMode(); $('#regEmail').focus(); },
  coderesend: async function(el){
    if (!pendingEmail) { authActions.codeback(); return; }
    $('#codeError').classList.add('hidden');
    if (await requestCode(pendingEmail, '#codeError', el)) toast(T('새 코드를 보냈어요', 'A new code was sent'));
  }
};

export function initAuth(){
  // 로그인: 이메일 + 비밀번호
  $('#loginForm').addEventListener('submit', async function(e){
    e.preventDefault();
    $('#loginError').classList.add('hidden');
    var email = $('#loginEmail').value.trim().toLowerCase(), pw = $('#loginPw').value;
    if (!SCHOOL.test(email)) { showError('#loginError', errorText({ code: 'school_email_only' })); return; }
    if (!pw) { showError('#loginError', T('비밀번호를 입력해 주세요.', 'Please enter your password.')); return; }
    var btn = $('#loginBtn');
    btn.disabled = true;
    var r = await api('POST', '/api/login', { email: email, password: pw });
    btn.disabled = false;
    if (!r.ok) { $('#loginPw').value = ''; showError('#loginError', errorText(r.error)); return; }
    loggedIn(r.data.user, T('로그인했어요', 'Logged in'));
  });

  // 가입·재설정 1단계: 코드 받기
  $('#codeReqForm').addEventListener('submit', async function(e){
    e.preventDefault();
    $('#codeReqError').classList.add('hidden');
    var email = $('#regEmail').value.trim().toLowerCase();
    if (!SCHOOL.test(email)) { showError('#codeReqError', errorText({ code: 'school_email_only' })); return; }
    if (!(await requestCode(email, '#codeReqError', $('#codeBtn')))) return;
    $('#codeSentTo').textContent = T('코드를 보냈어요. 10분 안에 입력해 주세요: ', 'Code sent. Enter it within 10 minutes: ') + email;
    $('#loginCode').value = ''; $('#newPw').value = ''; $('#newPw2').value = '';
    $('#codeError').classList.add('hidden');
    step = 'code';
    renderMode();
    $('#loginCode').focus();
  });

  $('#loginCode').addEventListener('input', function(){ this.value = this.value.replace(/\D/g, '').slice(0, 6); });

  // 가입·재설정 2단계: 코드 + 새 비밀번호 → 로그인된 상태가 된다
  $('#codeForm').addEventListener('submit', async function(e){
    e.preventDefault();
    $('#codeError').classList.add('hidden');
    var code = $('#loginCode').value.trim(), pw = $('#newPw').value;
    if (!/^\d{6}$/.test(code)) { showError('#codeError', T('숫자 6자리를 입력해 주세요.', 'Enter the 6-digit code.')); return; }
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) { showError('#codeError', errorText({ code: 'weak_password' })); return; }
    if (pw !== $('#newPw2').value) { showError('#codeError', T('비밀번호 확인이 맞지 않아요.', 'The passwords do not match.')); return; }
    var btn = $('#verifyBtn');
    btn.disabled = true;
    var r = await api('POST', '/api/auth-verify', { email: pendingEmail, code: code, password: pw });
    btn.disabled = false;
    if (!r.ok) {
      if (r.error.code === 'code_expired') { step = 'email'; renderMode(); showError('#codeReqError', errorText(r.error)); }
      else showError('#codeError', errorText(r.error));
      return;
    }
    loggedIn(r.data.user, mode === 'reset' ? T('비밀번호를 바꾸고 로그인했어요', 'Password changed. You are logged in.') : T('가입하고 로그인했어요', 'Signed up and logged in'));
  });
}
