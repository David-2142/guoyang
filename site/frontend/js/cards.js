// 보여주기 카드 (내 주소 / 아플 때 / 못 먹는 음식): 골라서 만들고 이 기기에만 저장한다

import { CONTACTS } from './content.js';
import { $, $$, esc, toast } from './dom.js';
import { T } from './i18n.js';
import { go } from './nav.js';
import { S } from './state.js';

// 카드 선택지 [한국어, English, 中文] (flags 는 [값, 한국어, English, 中文])
const OPT = {
  part: [['머리','head','头'],['배','stomach','肚子'],['목','throat','喉咙'],['가슴','chest','胸口'],['허리','lower back','腰'],['치아','tooth','牙齿'],['피부','skin','皮肤'],['눈','eye','眼睛'],['귀','ear','耳朵']],
  when: [['오늘','today','今天'],['어제','yesterday','昨天'],['2~3일 전','2–3 days ago','2~3天前'],['일주일 이상','over a week','一周以上']],
  sym: [['열','fever','发烧'],['기침','cough','咳嗽'],['콧물','runny nose','流鼻涕'],['설사','diarrhea','腹泻'],['구토','vomiting','呕吐'],['어지러움','dizziness','头晕'],['두드러기','hives','荨麻疹'],['숨쉬기 힘듦','hard to breathe','呼吸困难']],
  preg: [['해당 없음','not applicable','不适用'],['가능성 있음','possible','有可能'],['모름',"don't know",'不清楚']],
  items: [['돼지고기','pork','猪肉'],['소고기','beef','牛肉'],['모든 고기','all meat','所有肉类'],['해산물','seafood','海鲜'],['새우·게','shrimp/crab','虾·蟹'],['견과류','tree nuts','坚果'],['땅콩','peanuts','花生'],['달걀','eggs','鸡蛋'],['우유·유제품','milk/dairy','牛奶·乳制品'],['밀가루','wheat','面粉（小麦）'],['술(알코올)','alcohol','酒（酒精）']],
  flags: [['allergy','알레르기라 조금도 안 돼요','Allergy — not even a little','过敏，一点都不能吃'],['halal','할랄만 먹어요','Halal only','只吃清真食品'],['vegan','비건이에요','Vegan','纯素食者']]
};

export const CARD_INFO = {
  addr: {ko:'내 주소', en:'My address', subKo:'택시·택배', subEn:'Taxi & delivery'},
  med:  {ko:'아플 때', en:'When sick', subKo:'병원·약국', subEn:'Clinic & pharmacy'},
  diet: {ko:'못 먹는 음식', en:'Food limits', subKo:'식당', subEn:'Restaurants'}
};

// 선택형 카드로 연결할 가이드
export const GUIDE_CARD = {'health.symptoms':'med', 'health.find':'med', 'food.diet':'diet', 'arrival.airport':'addr', 'daily.transit':'addr', 'daily.shopping':'addr'};

const CARD_KEY = 'knu_helper_cards_v1';

function defaultCards(){
  var k = CONTACTS['place.kangnam'] || {};
  return {
    addr: {addr: k.address_ko || '', bldg: '', room: '', zip: k.postal_code || ''},
    med:  {part: [], when: '', sym: [], meds: '', allergy: '', preg: ''},
    diet: {items: [], flags: []}
  };
}

export function loadCards(){
  var d = defaultCards();
  try {
    var s = JSON.parse(localStorage.getItem(CARD_KEY) || 'null');
    if (s) Object.keys(d).forEach(function(t){ if (s[t]) Object.keys(d[t]).forEach(function(f){ if (s[t][f] !== undefined) d[t][f] = s[t][f]; }); });
  } catch (e) {}
  return d;
}

export function saveCards(){ try { localStorage.setItem(CARD_KEY, JSON.stringify(S.cards)); } catch (e) {} }

/* ---------- 카드 내용 만들기 (미리보기와 크게 보여주기가 같이 씀) ---------- */
function optEn(list, v){ var f = OPT[list].filter(function(x){ return x[0] === v; })[0]; return f ? f[1] : v; }
function optZh(list, v){ var f = OPT[list].filter(function(x){ return x[0] === v; })[0]; return f ? f[2] : v; }
function optsZh(list, vs){ return vs.map(function(v){ return optZh(list, v); }).join('、'); }

export function cardData(type){
  // 직원에게 보여줄 한국어(headKo·rows.ko·linesKo)와 사용자 언어 번역(En / Zh)
  var c = S.cards[type], rows = [], linesKo = [], linesEn = [], linesZh = [], headKo, headEn, headZh;
  function row(ko, en, zh, v, vEn, vZh){ if (v) rows.push({ko: ko, en: en, zh: zh, v: v, vEn: vEn || v, vZh: vZh || v}); }
  if (type === 'addr') {
    headKo = '이 주소로 가 주세요. / 이 주소로 보내 주세요.';
    headEn = 'Please take me to this address. / Please deliver to this address.';
    headZh = '请送我到这个地址。/ 请寄到这个地址。';
    row('주소', 'Address', '地址', c.addr); row('건물', 'Building', '楼名', c.bldg); row('호실', 'Room', '房间号', c.room); row('우편번호', 'Postal code', '邮政编码', c.zip);
  } else if (type === 'med') {
    headKo = '진료를 받고 싶어요. 아래 내용을 봐 주세요.';
    headEn = 'I would like to see a doctor. Please read the details below.';
    headZh = '我想看病。请看下面的内容。';
    row('아픈 곳', 'Where it hurts', '不舒服的部位', c.part.join(', '), c.part.map(function(v){ return optEn('part', v); }).join(', '), optsZh('part', c.part));
    row('언제부터', 'Since', '从什么时候开始', c.when, optEn('when', c.when), optZh('when', c.when));
    row('증상', 'Symptoms', '症状', c.sym.join(', '), c.sym.map(function(v){ return optEn('sym', v); }).join(', '), optsZh('sym', c.sym));
    row('먹고 있는 약', 'Medicine I take', '正在服用的药', c.meds);
    row('약 알레르기', 'Drug allergy', '药物过敏', c.allergy);
    row('임신 가능성', 'Pregnancy', '怀孕可能性', c.preg, optEn('preg', c.preg), optZh('preg', c.preg));
  } else {
    headKo = '먹을 수 없는 음식이 있어요.';
    headEn = 'There is food I cannot eat.';
    headZh = '有我不能吃的食物。';
    row('못 먹는 것', 'I cannot eat', '不能吃的', c.items.join(', '), c.items.map(function(v){ return optEn('items', v); }).join(', '), optsZh('items', c.items));
    if (c.flags.indexOf('allergy') !== -1) { linesKo.push('알레르기가 있어서 아주 조금만 들어가도 위험해요.'); linesEn.push('I have an allergy. Even a small amount is dangerous.'); linesZh.push('我过敏，哪怕只放一点点也很危险。'); }
    if (c.flags.indexOf('halal') !== -1) { linesKo.push('할랄 음식만 먹어요.'); linesEn.push('I only eat halal food.'); linesZh.push('我只吃清真食品。'); }
    if (c.flags.indexOf('vegan') !== -1) { linesKo.push('비건이라 고기·생선·달걀·유제품을 먹지 않아요.'); linesEn.push('I am vegan: no meat, fish, eggs or dairy.'); linesZh.push('我是纯素食者，不吃肉、鱼、蛋和乳制品。'); }
    if (rows.length || linesKo.length) {
      linesKo.push('육수·소스·양념에도 들어가나요?', '같은 조리도구나 기름을 쓰나요?');
      linesEn.push('Is it in the broth, sauce or seasoning?', 'Do you use the same cooking tools or oil?');
      linesZh.push('高汤、酱汁或调料里也有吗？', '是否使用相同的厨具或油？');
    }
  }
  return {headKo: headKo, headEn: headEn, headZh: headZh, rows: rows, linesKo: linesKo, linesEn: linesEn, linesZh: linesZh, empty: !rows.length && !linesKo.length};
}

function cardPreviewHtml(d){
  if (d.empty) return '<p class="muted" style="margin:0;font-size:14px">' + T('위에서 내용을 고르면 여기에 문장이 만들어져요.', 'Pick items above to build the card.') + '</p>';
  return '<p lang="ko" style="margin:0;font-weight:700">' + esc(d.headKo) + '</p>' +
    '<dl class="info" lang="ko">' + d.rows.map(function(r){ return '<dt>' + esc(r.ko) + '</dt><dd>' + esc(r.v) + '</dd>'; }).join('') + '</dl>' +
    d.linesKo.map(function(l){ return '<p lang="ko" style="margin:0;font-size:14px">' + esc(l) + '</p>'; }).join('');
}

export function renderCardPreview(){ var p = $('#cardPreview'); if (p && S.cardType) p.innerHTML = cardPreviewHtml(cardData(S.cardType)); }

/* ---------- 카드 만들기 화면 ---------- */
function pickGroup(field, list, multi, ariaKo, ariaEn){
  var cur = S.cards[S.cardType][field];
  return '<div class="pick" role="group" aria-label="' + esc(T(ariaKo, ariaEn)) + '">' + OPT[list].map(function(o){
    var v = o[0], label = list === 'flags' ? T(o[1], o[2], o[3]) : T(o[0], o[1] + ' · ' + o[0], o[2] + ' · ' + o[0]);
    var on = multi ? cur.indexOf(v) !== -1 : cur === v;
    return '<button type="button" data-act="pick" data-field="' + field + '" data-v="' + esc(v) + '"' + (multi ? ' data-multi="1"' : '') + ' aria-pressed="' + on + '">' + esc(label) + '</button>';
  }).join('') + '</div>';
}

function textField(field, ko, en, hintKo, hintEn){
  var id = 'cf_' + field;
  return '<div class="field"><label for="' + id + '">' + esc(T(ko, en)) + '</label>' +
    '<input id="' + id + '" class="input" type="text" data-card="' + field + '" value="' + esc(S.cards[S.cardType][field] || '') + '" autocomplete="off">' +
    (hintKo ? '<span class="muted small">' + esc(T(hintKo, hintEn)) + '</span>' : '') + '</div>';
}

export function renderMyCard(){
  var type = S.cardType; if (!type) return;
  var info = CARD_INFO[type];
  $('#mycardTitle').textContent = T(info.ko, info.en) + ' ' + T('카드', 'card');
  var h = '';
  if (type === 'addr') {
    h += textField('addr', '도로명 주소', 'Road-name address', '기본값은 강남대 주소예요. 자취하면 내 집 주소로 바꾸세요.', 'Defaults to Kangnam Univ. Change it if you live off campus.') +
      textField('bldg', '건물 이름', 'Building name', '예: 심전생활관 심전1관', 'e.g. Shimjeon Dormitory Hall 1') +
      textField('room', '호실', 'Room number', '예: 305호', 'e.g. 305호') +
      textField('zip', '우편번호', 'Postal code');
  } else if (type === 'med') {
    h += '<div class="notice"><p>' + T('숨쉬기 힘들거나, 의식이 흐리거나, 피가 많이 나면 지금 바로 ', 'If you cannot breathe, are losing consciousness or bleeding a lot, call ') +
      '<a href="tel:119" style="font-weight:700">119</a>' + T('에 전화하세요.', ' now.') + '</p></div>' +
      '<div class="field"><span class="legend">' + T('아픈 곳', 'Where it hurts') + '</span>' + pickGroup('part', 'part', true, '아픈 곳', 'Where it hurts') + '</div>' +
      '<div class="field"><span class="legend">' + T('언제부터', 'Since when') + '</span>' + pickGroup('when', 'when', false, '언제부터', 'Since when') + '</div>' +
      '<div class="field"><span class="legend">' + T('증상', 'Symptoms') + '</span>' + pickGroup('sym', 'sym', true, '증상', 'Symptoms') + '</div>' +
      textField('meds', '먹고 있는 약', 'Medicine I take', '약 이름은 영어로 써도 돼요. 성분명이면 더 좋아요.', 'English is OK. The ingredient name is even better.') +
      textField('allergy', '약 알레르기', 'Drug allergy', '없으면 "없음"이라고 쓰세요.', 'If none, write 없음 (none).') +
      '<div class="field"><span class="legend">' + T('임신 가능성', 'Pregnancy') + '</span>' + pickGroup('preg', 'preg', false, '임신 가능성', 'Pregnancy') + '</div>';
  } else {
    h += '<div class="field"><span class="legend">' + T('못 먹는 것', 'I cannot eat') + '</span>' + pickGroup('items', 'items', true, '못 먹는 것', 'I cannot eat') + '</div>' +
      '<div class="field"><span class="legend">' + T('해당하면 고르세요', 'Pick if true') + '</span>' + pickGroup('flags', 'flags', true, '추가 조건', 'Extra conditions') + '</div>';
  }
  h += '<section class="card" aria-labelledby="pvTitle"><h2 class="sec" id="pvTitle">' + T('미리보기', 'Preview') + '</h2><div id="cardPreview" style="display:flex;flex-direction:column;gap:8px"></div></section>' +
    '<button type="button" class="btn" data-act="showcard">' + T('직원에게 크게 보여주기', 'Show full screen to staff') + '</button>' +
    (type === 'addr' ? '<button type="button" class="btn ghost" data-act="copyaddr">' + T('주소 복사 (배달앱·지도에 붙여넣기)', 'Copy address (paste into delivery / map apps)') + '</button>' : '') +
    '<button type="button" class="textlink" style="align-self:center;color:var(--muted)" data-act="resetcard">' + T('입력 지우기', 'Clear') + '</button>' +
    '<p class="srcnote" style="margin:0">' + T('입력한 내용은 이 기기에만 저장돼요. 서버로 보내지 않아요.', 'Saved on this device only. Never sent to a server.') + '</p>';
  $('#mycardBody').innerHTML = h;
  renderCardPreview();
}

function addrOneLine(){ var c = S.cards.addr; return [c.addr, c.bldg, c.room].filter(Boolean).join(' ') + (c.zip ? ' (' + c.zip + ')' : ''); }

// 카드 입력칸: 다시 그리지 않고 미리보기만 갱신
export function onCardInput(field, value){
  S.cards[S.cardType][field] = value.trim(); saveCards(); renderCardPreview();
}

export const cardActions = {
  mycard: function(el){ S.cardType = el.dataset.type; go('mycard'); },
  showcard: function(){
    if (cardData(S.cardType).empty) { toast(T('내용을 하나 이상 골라 주세요', 'Pick at least one item')); return; }
    S.showKind = 'card'; go('show');
  },
  pick: function(el){
    var c = S.cards[S.cardType], f = el.dataset.field, v = el.dataset.v;
    if (el.dataset.multi) {
      var i = c[f].indexOf(v);
      if (i === -1) c[f].push(v); else c[f].splice(i, 1);
    } else c[f] = c[f] === v ? '' : v;
    $$('#mycardBody [data-act="pick"][data-field="' + f + '"]').forEach(function(b){
      b.setAttribute('aria-pressed', String(el.dataset.multi ? c[f].indexOf(b.dataset.v) !== -1 : c[f] === b.dataset.v));
    });
    saveCards(); renderCardPreview();
  },
  copyaddr: function(){
    var text = addrOneLine();
    var done = function(){ toast(T('주소를 복사했어요', 'Address copied')); };
    var fail = function(){ toast(T('복사가 안 되면 미리보기의 주소를 길게 눌러 복사하세요', 'If copy fails, long-press the address in the preview')); };
    try { navigator.clipboard.writeText(text).then(done, fail); } catch (e) { fail(); }
  },
  resetcard: function(){
    S.cards[S.cardType] = defaultCards()[S.cardType];
    saveCards(); renderMyCard(); toast(T('입력을 지웠어요', 'Cleared'));
  }
};
