// 가이드·연락처·출처·검색어·신조어 데이터. 서버 GET /api/content (DB)에서 한 번 불러온다.
// 다른 모듈은 아래 객체를 import 해서 쓴다. loadContent()가 내용을 채운다.

export const D = { guides: [], contacts: [], sources: [], search_terms: [], slang_words: [] };
export const CATS = [];          // 가이드가 있는 카테고리 (DB의 표시 순서)
export const QCATS = [];         // 질문에 고를 수 있는 카테고리 = DB의 모든 카테고리 (서버 검사와 같은 목록)
export const CAT_LABEL_EN = {};  // 카테고리 한국어 이름 → 영어 이름
export const CAT_LABEL_ZH = {};  // 카테고리 한국어 이름 → 중국어 이름 (번역이 있을 때만)
export const SOURCES = {};       // id → 출처
export const GUIDES = {};        // id → 가이드
export const CONTACTS = {};      // id → 연락처·장소

export async function loadContent(){
  var res = await fetch('/api/content');
  if (!res.ok) throw new Error('GET /api/content ' + res.status);
  var body = await res.json();
  D.guides = body.guides;
  D.contacts = body.contacts;
  D.sources = body.sources;
  D.search_terms = body.search_terms;
  D.slang_words = body.slang_words;
  body.categories.forEach(function(c){
    CAT_LABEL_EN[c.name_ko] = c.name_en;
    if (c.name_zh) CAT_LABEL_ZH[c.name_ko] = c.name_zh;
    QCATS.push(c.name_ko);
    if (body.guides.some(function(g){ return g.category === c.name_ko; })) CATS.push(c.name_ko);
  });
  body.sources.forEach(function(s){ SOURCES[s.id] = s; });
  body.guides.forEach(function(g){ GUIDES[g.id] = g; });
  body.contacts.forEach(function(c){ CONTACTS[c.id] = c; });
}
