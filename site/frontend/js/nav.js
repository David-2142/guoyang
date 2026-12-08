/* 화면 이동
   탭 화면(가이드·캠퍼스·홈·커뮤니티·My)으로 가면 기록을 비우고,
   하위 화면(가이드 상세, 보여주기, 알림, 설정 …)으로 가면 직전 화면을 기록해 뒤로 가기가 그곳으로 돌아간다.
   하단 탭은 마지막으로 머문 탭을 계속 강조한다. */

import { $, $$ } from './dom.js';
import { closeDrawer } from './drawer.js';
import { closeLangMenu } from './i18n.js';
import { render } from './render.js';
import { S } from './state.js';

const TABS = ['guides', 'campus', 'home', 'qlist', 'blist', 'my'];
// 커뮤니티 탭 = 질문(qlist) / 자유게시판(blist). 하단 탭 'community' 는 마지막으로 본 쪽으로 간다
const tabKey = (s) => (s === 'qlist' || s === 'blist' ? 'community' : s);

/** 화면에 들어갈 때 할 일 (서버에서 목록 불러오기 등). 화면 모듈이 등록한다: onEnter.qlist = fn */
export const onEnter = {};

export function go(screen, isBack){
  if (screen === 'community') screen = S.commTab === 'board' ? 'blist' : 'qlist';
  if (screen === 'qlist') S.commTab = 'qa';
  if (screen === 'blist') S.commTab = 'board';
  closeDrawer(false);
  closeLangMenu(false);
  if (S.screen !== screen) S.showOriginal = false;  // "한국어 원문 보기"는 그 화면에서만
  if (TABS.indexOf(screen) !== -1) { S.hist = []; S.navTab = screen; }
  else if (!isBack && S.screen && S.screen !== screen) S.hist.push(S.screen);
  S.screen = screen;
  $$('.screen').forEach(function(el){ el.classList.toggle('active', el.dataset.screen === screen); });
  $('#tabbar').classList.toggle('hidden', screen === 'login');
  $$('#tabbar button').forEach(function(b){
    if (b.dataset.go === tabKey(S.navTab)) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  $$('.segtabs button').forEach(function(b){ if (b.dataset.go === screen) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  render();
  var sc = document.querySelector('.screen.active .scroll'); if (sc) sc.scrollTop = 0;
  if (onEnter[screen]) onEnter[screen]();
}

export function back(){ go(S.hist.length ? S.hist.pop() : S.navTab, true); }

export function openGuide(id){
  S.guideId = id;
  go('guide');
}

export const navActions = {
  back: function(){ back(); },
  open: function(el){ go(el.dataset.screenTo); }
};
