// 화면 상태 (한 곳에서 관리). profile·cards 는 데이터를 불러온 뒤 main.js 가 채운다.

import { initialLang } from './lang-pick.js';
import { MOCK_NOTIFS, MOCK_QUESTIONS } from './mock.js';

// 저장된 언어 선택 (사생활 보호 모드 등으로 저장소를 못 쓰면 없음으로 본다)
function savedLang(){ try { return localStorage.getItem('lang'); } catch (e) { return null; } }

export const S = {
  screen:'home', loggedIn:false, afterLogin:null,
  lang: initialLang(savedLang(), typeof navigator !== 'undefined' ? navigator.languages : []),
  showOriginal:false,  // 中文 화면에서 "한국어 원문 보기"를 켰는지 (화면을 옮기면 꺼진다)
  cat:null, guideId:null, hist:[], navTab:'home', profile:null,
  fill:{}, cards:null, cardType:null, showKind:'guide',
  tab:'all', currentQ:1, translated:false, helpful:{},
  helper:'pending', nextId:5, wordOffset:0,
  questions: MOCK_QUESTIONS,
  notifs: MOCK_NOTIFS
};
