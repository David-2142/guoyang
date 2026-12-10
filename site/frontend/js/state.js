// 화면 상태 (한 곳에서 관리). profile·cards 는 데이터를 불러온 뒤 main.js 가 채운다.

import { initialLang } from './lang-pick.js';
import { MOCK_NOTIFS } from './mock.js';

// 저장된 언어 선택 (사생활 보호 모드 등으로 저장소를 못 쓰면 없음으로 본다)
function savedLang(){ try { return localStorage.getItem('lang'); } catch (e) { return null; } }

export const S = {
  screen:'home', afterLogin:null,
  user:null, loggedIn:false,   // 로그인: user = { role } (/api/me). loggedIn = !!user
  lang: initialLang(savedLang(), typeof navigator !== 'undefined' ? navigator.languages : []),
  showOriginal:false,  // 中文 화면에서 "한국어 원문 보기"를 켰는지 (화면을 옮기면 꺼진다)
  cat:null, guideId:null, hist:[], navTab:'home', profile:null,
  fill:{}, cards:null, cardType:null, showKind:'guide',
  wordOffset:0,
  // 커뮤니티 Q&A (서버 데이터)
  tab:'all', qCat:'', qQuery:'',
  qList:{ items:[], next:null, loading:false, error:null },
  currentQ:null, qDetail:null, editAnswer:null,
  ansDraft:{}, ansReq:{},      // 질문별 쓰던 답변과 그 requestId (다시 보내도 한 번만 저장)
  // 자유게시판 (서버 데이터, specs/005)
  commTab:'qa',                // 커뮤니티 탭에서 마지막으로 본 쪽: qa | board
  bScope:'all', bCat:'', bQuery:'',
  bList:{ items:[], next:null, loading:false, error:null },
  currentB:null, bDetail:null, bEditing:null, bEditComment:null, bReport:null,
  bcDraft:{}, bcReq:{},        // 글별 쓰던 댓글과 그 requestId
  bcReplyTo:null, bcReplyDraft:{}, bcReplyReq:{}, // 댓글별 답글 작성 상태
  helper:'pending',            // 관리자 화면 도우미 신청 목업
  notifs: MOCK_NOTIFS
};
