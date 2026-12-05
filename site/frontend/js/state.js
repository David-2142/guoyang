// 화면 상태 (한 곳에서 관리). profile·cards 는 데이터를 불러온 뒤 main.js 가 채운다.

import { MOCK_NOTIFS, MOCK_QUESTIONS } from './mock.js';

export const S = {
  screen:'home', loggedIn:false, afterLogin:null, lang:'ko',
  cat:null, guideId:null, hist:[], navTab:'home', profile:null,
  fill:{}, cards:null, cardType:null, showKind:'guide',
  tab:'all', currentQ:1, translated:false, helpful:{},
  helper:'pending', nextId:5, wordOffset:0,
  questions: MOCK_QUESTIONS,
  notifs: MOCK_NOTIFS
};
