// In-memory twin of lib/admin-store.js adminPgMethods: same methods, same row shapes.
// createMemoryStore (fakes.mjs) spreads these in, sharing its `db` and id sequence. specs/007-admin

import { content } from './fakes.mjs';

export function adminMemoryMethods(db, nextId) {
  db.helperApps = [];
  db.guideEdits = []; // { id, deleted, guide, created_at, updated_at, updated_by }
  const RANK = { admin: 0, staff: 1, helper: 2 };
  const t = (d) => new Date(d).getTime();
  const answers = (uid) => db.answers.filter((a) => a.author_id === uid).length;
  const pub = (a) => (a ? { id: a.id, user_id: a.user_id, languages: a.languages, intro: a.intro, status: a.status, created_at: a.created_at, decided_at: a.decided_at } : null);
  const appRow = (a) => {
    const u = db.users.find((x) => x.id === a.user_id);
    return { ...pub(a), user_role: u?.role, user_created_at: u?.created_at, answer_count: answers(a.user_id) };
  };
  const postReports = (pid) => db.boardReports.filter((r) => r.post_id === pid && r.comment_id == null);
  const commentReports = (cid) => db.boardReports.filter((r) => r.comment_id === cid);

  return {
    async myHelperApplication(userId) {
      const mine = db.helperApps.filter((a) => a.user_id === userId).sort((a, b) => b.id - a.id);
      return pub(mine[0]);
    },
    async insertHelperApplication({ userId, languages, intro, now }) {
      if (db.helperApps.some((a) => a.user_id === userId && a.status === 'pending')) {
        return { row: await this.myHelperApplication(userId), created: false };
      }
      if (!db.users.some((u) => u.id === userId)) throw new Error('foreign key: user');
      db.helperApps.push({ id: nextId(), user_id: userId, languages, intro, status: 'pending', created_at: new Date(now), decided_at: null, decided_by: null });
      return { row: await this.myHelperApplication(userId), created: true };
    },
    async cancelHelperApplication(userId) {
      const before = db.helperApps.length;
      db.helperApps = db.helperApps.filter((a) => !(a.user_id === userId && a.status === 'pending'));
      return db.helperApps.length < before;
    },
    async listHelperApplications({ status, limit }) {
      const rows = db.helperApps.filter((a) => (status === 'pending' ? a.status === 'pending' : a.status !== 'pending'));
      rows.sort(status === 'pending' ? (a, b) => a.id - b.id : (a, b) => t(b.decided_at) - t(a.decided_at) || b.id - a.id);
      return rows.slice(0, limit).map(appRow);
    },
    async decideHelperApplication(id, approve, deciderId, now) {
      const a = db.helperApps.find((x) => x.id === id && x.status === 'pending');
      if (!a) return null;
      Object.assign(a, { status: approve ? 'approved' : 'rejected', decided_at: new Date(now), decided_by: deciderId });
      const u = db.users.find((x) => x.id === a.user_id);
      if (approve && u && u.role === 'student') u.role = 'helper';
      return a.user_id;
    },

    async listMembers() {
      return db.users
        .filter((u) => u.role === 'helper' || u.role === 'staff' || u.role === 'admin')
        .sort((a, b) => RANK[a.role] - RANK[b.role] || a.id - b.id)
        .map((u) => ({ id: u.id, role: u.role, created_at: u.created_at, last_login_at: u.last_login_at, answer_count: answers(u.id) }));
    },
    async userById(id) {
      const u = db.users.find((x) => x.id === id);
      return u ? { id: u.id, role: u.role } : null;
    },
    async setRoleById(id, role) {
      const u = db.users.find((x) => x.id === id);
      if (!u) return null;
      u.role = role;
      return { id: u.id, role: u.role };
    },

    async adminCounts() {
      return {
        pendingApplications: db.helperApps.filter((a) => a.status === 'pending').length,
        helpers: db.users.filter((u) => u.role === 'helper').length,
        staff: db.users.filter((u) => u.role === 'staff').length,
        admins: db.users.filter((u) => u.role === 'admin').length,
        flaggedPosts: db.boardPosts.filter((p) => p.hidden_at || postReports(p.id).length).length,
        flaggedComments: db.boardComments.filter((c) => !c.deleted_at && (c.hidden_at || commentReports(c.id).length)).length,
        waitingQuestions: db.questions.filter((q) => !q.solved && !db.answers.some((a) => a.question_id === q.id)).length,
      };
    },

    async guideAdminData() {
      return {
        guides: content.guides.map(({ sort_order, details, ...g }) => ({ ...details, ...g })),
        categories: content.guide_categories.map((c) => c.name_ko),
        sources: content.info_sources.map(({ id, title, title_en }) => ({ id, title, title_en })),
        edits: [...db.guideEdits].sort((a, b) => t(a.created_at) - t(b.created_at) || (a.id < b.id ? -1 : 1))
          .map(({ id, deleted, guide, updated_at }) => ({ id, deleted, guide: guide && structuredClone(guide), updated_at })),
      };
    },
    async saveGuideEdit({ id, guide, deleted, userId, now }) {
      const ex = db.guideEdits.find((e) => e.id === id);
      const row = { deleted: !!deleted, guide: guide ? structuredClone(guide) : null, updated_at: new Date(now), updated_by: userId };
      if (ex) Object.assign(ex, row);
      else db.guideEdits.push({ id, created_at: new Date(now), ...row });
    },
    async removeGuideEdit(id) {
      const before = db.guideEdits.length;
      db.guideEdits = db.guideEdits.filter((e) => e.id !== id);
      return db.guideEdits.length < before;
    },

    async moderationQueue({ limit }) {
      const posts = db.boardPosts
        .filter((p) => p.hidden_at || postReports(p.id).length)
        .map((p) => ({
          kind: 'post', id: p.id, post_id: p.id, post_title: p.title, body: p.body, created_at: p.created_at,
          hidden_at: p.hidden_at, hidden_by: p.hidden_by, deleted_at: null,
          report_count: postReports(p.id).length, reasons: postReports(p.id).map((r) => r.reason),
        }));
      const comments = db.boardComments
        .filter((c) => !c.deleted_at && (c.hidden_at || commentReports(c.id).length))
        .map((c) => ({
          kind: 'comment', id: c.id, post_id: c.post_id, post_title: db.boardPosts.find((p) => p.id === c.post_id)?.title ?? '',
          body: c.body, created_at: c.created_at, hidden_at: c.hidden_at, hidden_by: c.hidden_by, deleted_at: null,
          report_count: commentReports(c.id).length, reasons: commentReports(c.id).map((r) => r.reason),
        }));
      return [...posts, ...comments]
        .sort((a, b) => (!!b.hidden_at - !!a.hidden_at) || b.report_count - a.report_count || t(b.created_at) - t(a.created_at))
        .slice(0, limit);
    },
  };
}
