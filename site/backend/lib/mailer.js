// Login-code mail. Production sends through Gmail SMTP with an app password (research R1).
// Interface: { sendCode({ to, code, lang }) } — throws on failure. Tests inject a fake.

import nodemailer from 'nodemailer';

// what: [sign-up, password reset]
const TEXT = {
  ko: {
    what: ['회원가입', '비밀번호 재설정'],
    subject: (w, c) => `[유학생 도우미] ${w} 인증 코드 ${c}`,
    body: (w, c) => `유학생 도우미 ${w} 인증 코드입니다.\n\n${c}\n\n10분 안에 입력해 주세요. 직접 요청하지 않았다면 이 메일을 무시하세요.`,
  },
  en: {
    what: ['sign-up', 'password reset'],
    subject: (w, c) => `[Student Helper] Your ${w} code ${c}`,
    body: (w, c) => `Your Student Helper ${w} code:\n\n${c}\n\nEnter it within 10 minutes. If you did not ask for this, ignore this email.`,
  },
  zh: {
    what: ['注册', '重置密码'],
    subject: (w, c) => `[留学生助手] ${w}验证码 ${c}`,
    body: (w, c) => `留学生助手${w}验证码：\n\n${c}\n\n请在10分钟内输入。如果不是你本人申请，请忽略此邮件。`,
  },
};

/** { subject, text } for a language (ko when unknown) and purpose ('signup' | 'reset'). The code appears in both. */
export function mailText(lang, code, purpose = 'signup') {
  const t = TEXT[lang] || TEXT.ko;
  const w = t.what[purpose === 'reset' ? 1 : 0];
  return { subject: t.subject(w, code), text: t.body(w, code) };
}

export function gmailConfigured(env) {
  return Boolean(env.GMAIL_USER && env.GMAIL_APP_PASSWORD);
}

export function createGmailMailer({ user, pass }) {
  let transport;
  const get = () => (transport ??= nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass: String(pass).replace(/\s+/g, '') }, // Google shows app passwords in groups of 4
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  }));
  return {
    async sendCode({ to, code, lang, purpose }) {
      const { subject, text } = mailText(lang, code, purpose);
      await get().sendMail({ from: { name: 'Student Helper', address: user }, to, subject, text });
    },
  };
}

/** Local `npm run dev -- --fake` only: prints the code to the server console instead of mailing it. */
export function createConsoleMailer(log = console.log) {
  return {
    async sendCode({ to, code, purpose = 'signup' }) {
      log(`[fake mail] ${purpose} code for ${to}: ${code}`);
    },
  };
}
