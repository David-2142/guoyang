// 웹앱 시작점: 데이터를 불러오고, 클릭·입력 이벤트를 각 화면 모듈로 보낸 뒤 홈 화면을 연다.
//
// 구조
//   content.js   서버에서 가이드·연락처 등 데이터 불러오기 (GET /api/content)
//   state.js     화면 상태          nav.js     화면 이동        render.js  전체 다시 그리기
//   i18n.js      한국어/영어        drawer.js  사이드 메뉴·MZ 단어
//   phrase.js    "한국어로 보여주기" 빈칸   cards.js  보여주기 카드
//   screens/*    화면별 그리기와 버튼 동작
//
// 버튼은 data-act="이름" 으로 동작을 고른다. 각 모듈의 *Actions 객체를 하나로 합쳐 쓴다.

import { cardActions, loadCards, onCardInput } from './cards.js';
import { loadContent } from './content.js';
import { closeDrawer, drawerActions } from './drawer.js';
import { $, toast } from './dom.js';
import { T, applyStatic, closeLangMenu, langActions } from './i18n.js';
import { go, navActions } from './nav.js';
import { updatePhrasePreview } from './phrase.js';
import { adminActions, initAdmin } from './screens/admin.js';
import { authActions, initAuth, loadMe } from './screens/auth.js';
import { busActions, initBus, onBusQuery } from './screens/bus.js';
import { M, mapActions, searchPlaces } from './screens/campus-map.js';
import { boardActions, initBoard } from './screens/board.js';
import { communityActions, initCommunity } from './screens/community.js';
import { guideActions, onFillInput } from './screens/guides.js';
import { homeActions, renderHome } from './screens/home.js';
import { initMy, myActions, loadProfile } from './screens/my.js';
import { PL, plLookup, plRenderSearchList, priceActions } from './screens/pricecheck.js';
import { S } from './state.js';

const actions = Object.assign({},
  navActions, langActions, drawerActions, homeActions, guideActions, cardActions,
  mapActions, busActions, communityActions, boardActions, authActions, myActions, adminActions, priceActions,
  { mock: function(el, e){ if (e) e.preventDefault(); toast(T(el.dataset.msg, el.dataset.enMsg || el.dataset.msg)); } }
);

// 설정 화면 알림 스위치 안내 [켬, 끔]
const SETTING_TOAST = {
  answer: [function(){ return T('답변 알림을 켰어요', 'Answer alerts on'); }, function(){ return T('답변 알림을 껐어요', 'Answer alerts off'); }],
  schedule: [function(){ return T('학사 일정 알림을 켰어요', 'Academic calendar alerts on'); }, function(){ return T('학사 일정 알림을 껐어요', 'Academic calendar alerts off'); }],
  email: [function(){ return T('이메일 알림을 켰어요', 'Email alerts on'); }, function(){ return T('이메일 알림을 껐어요', 'Email alerts off'); }]
};

function bindEvents(){
  document.addEventListener('click', function(e){
    if (!e.target.closest('#langToggle, #langMenu')) closeLangMenu(false);
    var g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); go(g.dataset.go); return; }
    var a = e.target.closest('[data-act]');
    if (a && actions[a.dataset.act]) actions[a.dataset.act](a, e);
  });

  document.addEventListener('change', function(e){
    var t = e.target;
    if (t.id === 'plCam' || t.id === 'plGal') {
      var f = t.files && t.files[0];
      t.value = '';
      plLookup(f);
      return;
    }
    if (t.name === 'vis') {
      $('#radPub').classList.toggle('on', t.value === 'public');
      $('#radPriv').classList.toggle('on', t.value === 'private');
      return;
    }
    if (t.dataset.set) {
      toast(SETTING_TOAST[t.dataset.set][t.checked ? 0 : 1]());
    }
  });

  $('#guideSearch').addEventListener('input', renderHome);

  // 장소 검색칸에서 Enter = 검색, Esc = 사이드 메뉴 닫기
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape') { closeDrawer(true); closeLangMenu(true); }
    if (e.key === 'Enter' && e.target.id === 'placeQ') { e.preventDefault(); searchPlaces(e.target.value); }
  });

  // 입력칸: 다시 그리지 않고 미리보기만 갱신 (입력 중 커서가 튀지 않게)
  document.addEventListener('input', function(e){
    var t = e.target;
    if (t.id === 'placeQ') { M.query = t.value; return; }
    if (t.id === 'plQ') { PL.query = t.value; plRenderSearchList(); return; }
    if (t.id === 'busQ') { onBusQuery(t.value); return; }
    if (t.dataset.fill) { onFillInput(t.dataset.fill, t.value); updatePhrasePreview(); }
    else if (t.dataset.card) onCardInput(t.dataset.card, t.value);
  });
}

async function start(){
  applyStatic();  // 데이터를 기다리는 동안에도 고른 언어로 (깜빡임 방지)
  try {
    await loadContent();
  } catch (e) {
    document.body.insertAdjacentHTML('afterbegin', '<p role="alert" style="margin:16px;padding:16px;background:#FDECEC;color:#A11B1B;border-radius:12px;font-weight:700">' +
      '가이드 정보를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요. / Could not load the guides. Check your connection and reload. / 无法加载指南，请检查网络连接后刷新。</p>');
    return;
  }
  S.profile = loadProfile();
  S.cards = loadCards();
  await loadMe();  // 로그인 쿠키가 있으면 역할을 불러온다 (실패해도 로그아웃 상태로 계속)
  initCommunity();
  initBoard();
  initBus();
  initAuth();
  initAdmin();
  initMy();
  bindEvents();
  go('home');
  // 바로 열기 링크 (데모·공유용): ?screen=bus → 캠퍼스 탭 위에 버스 화면 (뒤로 가면 캠퍼스)
  var to = new URLSearchParams(location.search).get('screen');
  if (to === 'bus') { go('campus'); go('bus'); }
}

start();
