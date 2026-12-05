// specs/004-qna-community/contracts/community-api.md
// One function for the five account endpoints: the Vercel Hobby plan allows at most 12 functions per deployment.
// vercel.json rewrites /api/auth-code, /api/auth-verify, /api/login, /api/logout and /api/me here with ?action=<name>,
// so the public URLs (and scripts/dev.mjs routes) stay the same.
import { handlers } from '../backend/lib/app.js';
import { fail, methodNotAllowed } from '../backend/lib/http.js';

const ACTIONS = {
  'auth-code': { methods: ['POST'], run: (r) => handlers.authCode(r) },
  'auth-verify': { methods: ['POST'], run: (r) => handlers.authVerify(r) },
  login: { methods: ['POST'], run: (r) => handlers.login(r) },
  logout: { methods: ['POST'], run: (r) => handlers.logout(r) },
  me: { methods: ['GET', 'DELETE'], run: (r) => handlers.me(r) },
};

function dispatch(request) {
  const url = new URL(request.url);
  const name = url.searchParams.get('action') || url.pathname.split('/').pop();
  const action = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
  if (!action) return fail(404, 'not_found', 'Not found.');
  if (!action.methods.includes(request.method)) return methodNotAllowed();
  return action.run(request);
}

export const GET = dispatch;
export const POST = dispatch;
export const DELETE = dispatch;
