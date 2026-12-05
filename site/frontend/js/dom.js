// DOM 도우미: 선택자, HTML 이스케이프, 토스트 알림

export const $ = (s) => document.querySelector(s);
export const $$ = (s) => Array.prototype.slice.call(document.querySelectorAll(s));

export function esc(s){
  return String(s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; });
}

let toastTimer;
export function toast(msg){
  var t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(function(){ t.classList.remove('show'); }, 2200);
}
