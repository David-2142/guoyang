// 로그인 (목업): 아무 값이나 넣으면 로그인된다. 질문하기·알림처럼 로그인이 필요한 기능을 시연한다.

import { $, toast } from '../dom.js';
import { T, Z } from '../i18n.js';
import { go } from '../nav.js';
import { render } from '../render.js';
import { S } from '../state.js';

export function renderAuth(){
  $('#authLink').textContent = S.loggedIn ? T('로그아웃', 'Log out') : T('로그인', 'Log in');
  $('#accState').textContent = S.loggedIn ? T('학교 이메일로 로그인됨 (목업)', 'Logged in with school email (mockup)') : T('로그인하지 않았어요. 가이드와 카드는 로그인 없이 쓸 수 있어요.', 'Not logged in. Guides and cards work without logging in.');
}

// 로그인이 안 됐으면 로그인 화면으로 보내고, 로그인 뒤 target 화면으로 돌아오게 한다
export function requireLogin(target, msg){
  if (S.loggedIn) return true;
  S.afterLogin = target;
  $('#loginMsg').textContent = msg;
  go('login');
  return false;
}

export const authActions = {
  authlink: function(){
    if (S.loggedIn) { S.loggedIn = false; toast(Z('로그아웃했어요')); if (S.tab === 'mine') S.tab = 'all'; render(); return; }
    S.afterLogin = null;
    $('#loginMsg').textContent = Z('로그인하면 질문하기, 가이드 진행 저장, 알림 설정을 쓸 수 있어요.');
    go('login');
  }
};

export function initAuth(){
  $('#loginForm').addEventListener('submit', function(e){
    e.preventDefault();
    // 목업: 아무 값이나(빈 칸이어도) 로그인된다
    $('#loginError').classList.add('hidden');
    S.loggedIn = true;
    this.reset();
    var next = S.afterLogin || 'home'; S.afterLogin = null;
    go(next);
    toast(Z('로그인했어요 (목업)'));
  });
}
