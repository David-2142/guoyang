// 관리자 SQL (parameterized only): 학생 도우미 신청, 역할 관리, 신고·숨김 목록. specs/007-admin
// community-store.js createPgStore spreads these in. Tests use the twin in test/admin-fakes.mjs.

const iso = (d) => new Date(d).toISOString();
const one = (rows) => rows[0] ?? null;

const APP_COLS = `a.id, a.user_id, a.languages, a.intro, a.status, a.created_at, a.decided_at,
  u.role AS user_role, u.created_at AS user_created_at,
  (SELECT count(*)::int FROM answers x WHERE x.author_id = a.user_id) AS answer_count`;

export function adminPgMethods(sql) {
  const query = (text, params = []) => sql.query(text, params);

  return {
    // ----- 도우미 신청 (학생) -----
    /** The user's latest application (any status), or null. */
    async myHelperApplication(userId) {
      return one(await query(
        `SELECT id, user_id, languages, intro, status, created_at, decided_at FROM helper_applications
         WHERE user_id = $1 ORDER BY id DESC LIMIT 1`, [userId]));
    },
    /** Returns { row, created }. A second pending application returns the first one. */
    async insertHelperApplication({ userId, languages, intro, now }) {
      const ins = await query(
        `INSERT INTO helper_applications (user_id, languages, intro, created_at)
         VALUES ($1, $2, $3, $4::timestamptz)
         ON CONFLICT (user_id) WHERE status = 'pending' DO NOTHING RETURNING id`,
        [userId, languages, intro, iso(now)]);
      return { row: await this.myHelperApplication(userId), created: ins.length > 0 };
    },
    /** Deletes the user's pending application. Returns true when there was one. */
    async cancelHelperApplication(userId) {
      const r = await query(`DELETE FROM helper_applications WHERE user_id = $1 AND status = 'pending' RETURNING id`, [userId]);
      return r.length > 0;
    },

    // ----- 도우미 신청 (직원) -----
    /** status: pending | decided (approved + rejected, newest decision first). */
    async listHelperApplications({ status, limit }) {
      const where = status === 'pending' ? `a.status = 'pending'` : `a.status <> 'pending'`;
      const order = status === 'pending' ? 'a.id' : 'a.decided_at DESC, a.id DESC';
      return query(
        `SELECT ${APP_COLS} FROM helper_applications a JOIN users u ON u.id = a.user_id
         WHERE ${where} ORDER BY ${order} LIMIT $1`, [limit]);
    },
    /**
     * Decides a pending application in one statement. Approval makes a student a helper
     * (helpers and staff keep their role). Returns the applicant's user id, or null when the
     * application is gone or was already decided.
     */
    async decideHelperApplication(id, approve, deciderId, now) {
      const r = one(await query(
        `WITH d AS (
           UPDATE helper_applications SET status = $2, decided_at = $3::timestamptz, decided_by = $4
           WHERE id = $1 AND status = 'pending' RETURNING user_id
         ), u AS (
           UPDATE users SET role = 'helper' WHERE $2 = 'approved' AND role = 'student' AND id IN (SELECT user_id FROM d) RETURNING id
         )
         SELECT (SELECT user_id FROM d) AS user_id`,
        [id, approve ? 'approved' : 'rejected', iso(now), deciderId]));
      return r?.user_id != null ? Number(r.user_id) : null;
    },

    // ----- 역할 -----
    /** Admins, staff and helpers, in that order. No email: only the hash is stored. */
    async listMembers() {
      return query(
        `SELECT u.id, u.role, u.created_at, u.last_login_at,
           (SELECT count(*)::int FROM answers x WHERE x.author_id = u.id) AS answer_count
         FROM users u WHERE u.role IN ('helper', 'staff', 'admin')
         ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'staff' THEN 1 ELSE 2 END, u.id`);
    },
    async userById(id) {
      return one(await query('SELECT id, role FROM users WHERE id = $1', [id]));
    },
    async setRoleById(id, role) {
      return one(await query('UPDATE users SET role = $2 WHERE id = $1 RETURNING id, role', [id, role]));
    },

    // ----- 요약 -----
    async adminCounts() {
      const r = one(await query(
        `SELECT
           (SELECT count(*)::int FROM helper_applications WHERE status = 'pending') AS pending_applications,
           (SELECT count(*)::int FROM users WHERE role = 'helper') AS helpers,
           (SELECT count(*)::int FROM users WHERE role = 'staff') AS staff,
           (SELECT count(*)::int FROM users WHERE role = 'admin') AS admins,
           (SELECT count(*)::int FROM board_posts p WHERE p.hidden_at IS NOT NULL
              OR EXISTS (SELECT 1 FROM board_reports r WHERE r.post_id = p.id AND r.comment_id IS NULL)) AS flagged_posts,
           (SELECT count(*)::int FROM board_comments c WHERE c.deleted_at IS NULL AND (c.hidden_at IS NOT NULL
              OR EXISTS (SELECT 1 FROM board_reports r WHERE r.comment_id = c.id))) AS flagged_comments,
           (SELECT count(*)::int FROM questions q WHERE NOT q.solved
              AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id)) AS waiting_questions`));
      return {
        pendingApplications: Number(r.pending_applications), helpers: Number(r.helpers), staff: Number(r.staff), admins: Number(r.admins),
        flaggedPosts: Number(r.flagged_posts), flaggedComments: Number(r.flagged_comments),
        waitingQuestions: Number(r.waiting_questions),
      };
    },

    // ----- 가이드 편집 (guide-edits.js) -----
    /** Seed guides (flat, display order), category names, sources and the admin edits. */
    async guideAdminData() {
      const [guides, categories, sources, edits] = await Promise.all([
        query(`SELECT id, category, title_ko, title_en, action_ko, action_en, show_phrase_ko, show_phrase_en, source_ids, scope,
                 to_char(reviewed_on, 'YYYY-MM-DD') AS reviewed_on, details FROM guides ORDER BY sort_order`),
        query('SELECT name_ko FROM guide_categories ORDER BY sort_order'),
        query('SELECT id, title, title_en FROM info_sources ORDER BY id'),
        query('SELECT id, deleted, guide, updated_at FROM guide_edits ORDER BY created_at, id'),
      ]);
      return {
        guides: guides.map(({ details, ...g }) => ({ ...details, ...g })),
        categories: categories.map((c) => c.name_ko),
        sources,
        edits,
      };
    },
    /** Saves a changed or new guide (guide = fields), or a deletion mark (deleted = true). */
    async saveGuideEdit({ id, guide, deleted, userId, now }) {
      await query(
        `INSERT INTO guide_edits (id, deleted, guide, created_at, updated_at, updated_by)
         VALUES ($1, $2, $3::jsonb, $4::timestamptz, $4::timestamptz, $5)
         ON CONFLICT (id) DO UPDATE SET deleted = EXCLUDED.deleted, guide = EXCLUDED.guide,
           updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
        [id, !!deleted, guide ? JSON.stringify(guide) : null, iso(now), userId]);
    },
    /** Forgets the edit: a seed guide is back to the file version, an added guide is gone. */
    async removeGuideEdit(id) {
      const r = await query('DELETE FROM guide_edits WHERE id = $1 RETURNING id', [id]);
      return r.length > 0;
    },

    // ----- 신고·숨김 -----
    /**
     * Posts and comments that are hidden or have reports, hidden first, then most reported.
     * reasons = every report's reason (the handler counts them).
     */
    async moderationQueue({ limit }) {
      return query(
        `SELECT * FROM (
           SELECT 'post' AS kind, p.id, p.id AS post_id, p.title AS post_title, p.body, p.created_at,
             p.hidden_at, p.hidden_by, NULL::timestamptz AS deleted_at,
             (SELECT count(*)::int FROM board_reports r WHERE r.post_id = p.id AND r.comment_id IS NULL) AS report_count,
             (SELECT coalesce(array_agg(r.reason), '{}') FROM board_reports r WHERE r.post_id = p.id AND r.comment_id IS NULL) AS reasons
           FROM board_posts p
           WHERE p.hidden_at IS NOT NULL OR EXISTS (SELECT 1 FROM board_reports r WHERE r.post_id = p.id AND r.comment_id IS NULL)
           UNION ALL
           SELECT 'comment', c.id, c.post_id, p.title, c.body, c.created_at, c.hidden_at, c.hidden_by, c.deleted_at,
             (SELECT count(*)::int FROM board_reports r WHERE r.comment_id = c.id),
             (SELECT coalesce(array_agg(r.reason), '{}') FROM board_reports r WHERE r.comment_id = c.id)
           FROM board_comments c JOIN board_posts p ON p.id = c.post_id
           WHERE c.deleted_at IS NULL AND (c.hidden_at IS NOT NULL OR EXISTS (SELECT 1 FROM board_reports r WHERE r.comment_id = c.id))
         ) q
         ORDER BY (q.hidden_at IS NOT NULL) DESC, q.report_count DESC, q.created_at DESC
         LIMIT $1`, [limit]);
    },
  };
}
