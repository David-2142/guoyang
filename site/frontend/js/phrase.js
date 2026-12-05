// 가이드의 "한국어로 보여주기" 문장: [빈칸]을 찾고, 채운 값을 넣어 HTML로 만든다

import { $, esc } from './dom.js';
import { GUIDES } from './content.js';
import { S } from './state.js';

// 빈칸 이름(한→영). 어순이 달라서 순서가 아니라 이름으로 연결한다
const PH_EN = {
  '날짜':'date','언어':'language','재료':'ingredient','금액':'amount','시간':'time','자격':'status','주소':'address',
  '장소':'place','여권/외국인등록증':'passport/Residence Card','업무':'job','서류명':'document name','과목명':'course name',
  '이름/학번':'name/student ID','문제':'problem','상황':'situation','건물명':'building name','호실':'room number',
  '기관/가게':'office/shop','동·호실':'building/room','언제':'when','부위':'body part','약 이름':'medicine name',
  '성분':'ingredient','주소/건물명/층':'address/building name/floor','날짜/시간':'date/time',
  '장소/교통수단':'place/transportation','물건':'item','기간':'period'
};

// 문장의 빈칸 목록. 같은 이름이 두 번 나오면 금액#1, 금액#2 로 구분
export function tokens(s){
  var out = [], cnt = {};
  String(s).replace(/\[([^\]]+)\]/g, function(m, name){
    cnt[name] = (cnt[name] || 0) + 1;
    out.push({name: name, key: name + '#' + cnt[name], n: cnt[name]});
    return m;
  });
  out.forEach(function(t){ t.total = cnt[t.name]; });
  return out;
}

// 문장을 HTML로: 채운 빈칸은 파란색, 안 채운 빈칸은 주황색 [이름]
// toKo: 영어 문장의 [time] 같은 이름을 한국어 빈칸 이름으로 바꾸는 함수
export function fillHtml(s, vals, toKo){
  var cnt = {}, out = '', last = 0;
  s = String(s);
  s.replace(/\[([^\]]+)\]/g, function(m, name, idx){
    out += esc(s.slice(last, idx)); last = idx + m.length;
    var ko = toKo ? toKo(name) : name;
    var v = null;
    if (ko) { cnt[ko] = (cnt[ko] || 0) + 1; v = vals[ko + '#' + cnt[ko]]; }
    out += v ? '<span class="filled">' + esc(v) + '</span>' : '<span class="ph">' + esc(m) + '</span>';
    return m;
  });
  return out + esc(s.slice(last));
}

export function enToKoFor(g){
  var rev = {};
  tokens(g.show_phrase_ko).forEach(function(t){ if (PH_EN[t.name]) rev[PH_EN[t.name].toLowerCase()] = t.name; });
  return function(name){ return rev[name.toLowerCase()] || null; };
}

export function phLabel(t){
  var base = S.lang === 'en' ? (PH_EN[t.name] || t.name) : t.name;
  return base + (t.total > 1 ? ' ' + t.n : '');
}

// 입력 중에는 화면 전체를 다시 그리지 않고 문장 미리보기만 바꾼다 (커서가 튀지 않게)
export function updatePhrasePreview(){
  var g = GUIDES[S.guideId]; if (!g) return;
  var vals = S.fill[g.id] || {};
  var ko = $('#phKo'); if (ko) ko.innerHTML = fillHtml(g.show_phrase_ko, vals);
  var en = $('#phEn'); if (en) en.innerHTML = 'Meaning: ' + fillHtml(g.show_phrase_en, vals, enToKoFor(g));
}
