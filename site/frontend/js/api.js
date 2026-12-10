// 서버 API 호출 (Q&A·로그인). 로그인 쿠키는 브라우저가 알아서 붙인다 (HttpOnly, 이 사이트에만).
// api(method, path, body) → { ok, status, data, error }  — error = 서버의 { code, message, ... } 또는 { code:'network' }

import { T } from './i18n.js';

export async function api(method, path, body){
  var res;
  try {
    res = await fetch(path, {
      method: method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : {'Content-Type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (e) {
    return { ok: false, status: 0, data: null, error: { code: 'network' } };
  }
  var data = null;
  try { data = await res.json(); } catch (e) { /* 빈 응답 */ }
  if (res.ok) return { ok: true, status: res.status, data: data, error: null };
  return { ok: false, status: res.status, data: null, error: (data && data.error) || { code: 'http_' + res.status } };
}

/** 사용자 글은 UUID 로 한 번만 저장된다 (같은 요청을 다시 보내도 중복 없음) */
export function newRequestId(){
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  var b = new Uint8Array(16); crypto.getRandomValues(b);
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  var h = Array.prototype.map.call(b, function(x){ return (x + 256).toString(16).slice(1); }).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

/** 오류 코드 → 화면 문구 (3개 언어) */
export function errorText(err){
  var e = err || {};
  switch (e.code) {
    case 'network': return T('인터넷 연결을 확인하고 다시 시도해 주세요.', 'Check your internet connection and try again.');
    case 'school_email_only': return T('학교 이메일(@kangnam.ac.kr)만 쓸 수 있어요.', 'Only school email (@kangnam.ac.kr) can be used.');
    case 'resend_too_soon': return T('잠시 뒤에 다시 받아 주세요. 남은 시간(초): ', 'Please wait before asking again. Seconds left: ') + (e.retryAfterSec || 60);
    case 'too_many_codes': return T('이 주소로 코드를 너무 많이 받았어요. 1시간 뒤에 다시 시도해 주세요.', 'Too many codes for this address. Try again in an hour.');
    case 'mail_limit': return T('오늘 보낼 수 있는 메일 수를 넘었어요. 내일 다시 시도해 주세요.', 'The daily email limit was reached. Please try again tomorrow.');
    case 'mail_failed': return T('메일을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'Could not send the email. Please try again shortly.');
    case 'code_expired': return T('코드가 만료됐어요. 새 코드를 받아 주세요.', 'This code has expired. Please get a new code.');
    case 'code_wrong': return T('코드가 맞지 않아요. 남은 기회: ', 'Wrong code. Tries left: ') + (e.attemptsLeft != null ? e.attemptsLeft : '');
    case 'already_registered': return T('이미 가입한 이메일이에요. 로그인하거나 비밀번호를 재설정해 주세요.', 'This email already has an account. Log in or reset your password.');
    case 'not_registered': return T('가입하지 않은 이메일이에요. 먼저 회원가입해 주세요.', 'There is no account for this email yet. Please sign up first.');
    case 'invalid_login': return T('이메일 또는 비밀번호가 맞지 않아요.', 'The email or password is not correct.');
    case 'login_locked': return T('비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 시도하거나 비밀번호를 재설정해 주세요.', 'Too many wrong passwords. Try again in 15 minutes or reset your password.');
    case 'weak_password': return T('비밀번호는 영문과 숫자를 섞어 8자 이상으로 정해 주세요.', 'Use at least 8 characters with both letters and numbers.');
    case 'login_required': return T('로그인이 필요해요.', 'Please log in first.');
    case 'forbidden': return T('이 작업을 할 수 없어요.', 'You cannot do this.');
    case 'not_found': return T('볼 수 없는 질문이에요.', 'This question is not available.');
    case 'post_not_found': return T('볼 수 없는 글이에요. 삭제됐거나 숨겨진 글일 수 있어요.', 'This post is not available. It may have been deleted or hidden.');
    case 'comment_not_found': return T('볼 수 없는 댓글이에요.', 'This comment is not available.');
    case 'board_post_limit': return T('글은 하루 10개까지 올릴 수 있어요. 내일 다시 올려 주세요.', 'You can write up to 10 posts a day. Please try again tomorrow.');
    case 'board_comment_limit': return T('댓글은 하루 50개까지 쓸 수 있어요. 내일 다시 써 주세요.', 'You can write up to 50 comments a day. Please try again tomorrow.');
    case 'board_under_review': return T('숨겨진 글이나 댓글은 운영진이 확인하기 전까지 삭제할 수 없어요.', 'Hidden posts and comments cannot be deleted until a moderator has reviewed them.');
    case 'request_reused': return T('이미 다른 글이나 답글에 사용한 요청이에요. 다시 시도해 주세요.', 'This request was already used for another comment or reply. Please try again.');
    case 'own_content': return T('내가 쓴 글은 신고할 수 없어요.', 'You cannot report your own writing.');
    case 'question_limit': return T('질문은 하루 10개까지 올릴 수 있어요. 내일 다시 올려 주세요.', 'You can post up to 10 questions a day. Please try again tomorrow.');
    case 'already_helper': return T('이미 답변할 수 있는 계정이에요.', 'Your account can already answer questions.');
    case 'no_pending_application': return T('대기 중인 신청이 없어요.', 'There is no pending application.');
    case 'too_large': return T('내용이 너무 길어요.', 'The text is too long.');
    case 'bad_request': return T('입력 내용을 확인해 주세요.', 'Please check what you entered.');
    case 'server_misconfigured': return T('로그인 기능이 아직 준비되지 않았어요. 관리자에게 알려 주세요.', 'Login is not set up yet. Please tell the administrator.');
    case 'db_unavailable': return T('서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'Could not reach the server. Please try again shortly.');
    case 'bad_origin': return T('페이지를 새로고침한 뒤 다시 시도해 주세요.', 'Please reload the page and try again.');
    default: return T('문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.', 'Something went wrong. Please try again shortly.');
  }
}
