// 앱 화면 언어 목록과 첫 언어 결정. DOM 을 쓰지 않아 node --test 에서 바로 검사한다 (backend/test/i18n.test.mjs).

export const LANGS = ['ko', 'en', 'zh'];

/** 저장된 선택(유효할 때) → 브라우저 언어 중 중국어(zh, zh-CN, zh-TW …) → 한국어 */
export function initialLang(stored, navLangs){
  if (LANGS.indexOf(stored) !== -1) return stored;
  var list = Array.isArray(navLangs) ? navLangs : [];
  for (var i = 0; i < list.length; i++) {
    if (/^zh\b/i.test(String(list[i]))) return 'zh';
  }
  return 'ko';
}

/** <html lang> 값 */
export function htmlLang(l){ return l === 'zh' ? 'zh-CN' : l === 'en' ? 'en' : 'ko'; }
