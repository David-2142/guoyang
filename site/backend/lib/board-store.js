// 자유게시판 SQL (parameterized only). community-store.js createPgStore spreads these methods in, so
// the board handlers use the same store object as Q&A (sessions, usage counters).
// Tests use the in-memory twin in test/board-fakes.mjs with the same methods and return shapes.
// specs/005-free-board/plan.md

const iso = (d) => new Date(d).toISOString();
const one = (rows) => rows[0] ?? null;

// $U = viewer user id (or null). Counts: comments the public sees, likes, reports.
const postCols = (u) => `p.id, p.author_id, p.title, p.body, p.category, p.created_at, p.edited_at, p.hidden_at, p.hidden_by,
  (SELECT count(*)::int FROM board_comments c
    LEFT JOIN board_comments parent ON parent.id = c.parent_comment_id
    WHERE c.post_id = p.id AND c.hidden_at IS NULL AND c.deleted_at IS NULL
      AND (c.parent_comment_id IS NULL OR parent.hidden_at IS NULL)) AS comment_count,
  (SELECT count(*)::int FROM board_likes l WHERE l.post_id = p.id) AS like_count,
  EXISTS (SELECT 1 FROM board_likes l WHERE l.post_id = p.id AND l.user_id = ${u}) AS liked_by_me,
  (SELECT count(*)::int FROM board_reports r WHERE r.post_id = p.id AND r.comment_id IS NULL) AS report_count,
  EXISTS (SELECT 1 FROM board_reports r WHERE r.post_id = p.id AND r.comment_id IS NULL AND r.user_id = ${u}) AS reported_by_me`;

const commentCols = (u) => `c.id, c.post_id, c.parent_comment_id, c.author_id, c.author_no, c.body, c.created_at, c.edited_at, c.hidden_at, c.hidden_by, c.deleted_at,
  (SELECT count(*)::int FROM board_reports r WHERE r.comment_id = c.id) AS report_count,
  EXISTS (SELECT 1 FROM board_reports r WHERE r.comment_id = c.id AND r.user_id = ${u}) AS reported_by_me`;

export function boardPgMethods(sql) {
  const query = (text, params = []) => sql.query(text, params);

  return {
    /**
     * scope: all | mine | moderation. Hidden posts are listed only for their author and moderators.
     * like: escaped LIKE pattern or null. beforeId: cursor or null.
     */
    async listBoardPosts({ scope, userId, moderator, category, like, beforeId, limit }) {
      const params = [userId ?? null];
      const p = (v) => { params.push(v); return '$' + params.length; };
      const where = [];
      if (!moderator) where.push('(p.hidden_at IS NULL OR p.author_id = $1)');
      if (scope === 'mine') where.push('p.author_id = $1');
      else if (scope === 'moderation') {
        where.push(`(p.hidden_at IS NOT NULL OR EXISTS (SELECT 1 FROM board_reports r WHERE r.post_id = p.id)
          OR EXISTS (SELECT 1 FROM board_comments c WHERE c.post_id = p.id AND c.hidden_at IS NOT NULL))`);
      } else if (scope !== 'all') throw new Error('unknown scope');
      if (category) where.push('p.category = ' + p(category));
      if (like) { const l = p(like); where.push(`(p.title ILIKE ${l} OR p.body ILIKE ${l})`); }
      if (beforeId) where.push('p.id < ' + p(beforeId));
      const lim = p(limit);
      return query(
        `SELECT ${postCols('$1')} FROM board_posts p ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY p.id DESC LIMIT ${lim}`, params);
    },
    async getBoardPost(id, userId = null) {
      return one(await query(`SELECT ${postCols('$2')} FROM board_posts p WHERE p.id = $1`, [id, userId ?? null]));
    },
    async findBoardPostByRequest(authorId, requestId, userId = authorId) {
      const ex = one(await query('SELECT id FROM board_posts WHERE author_id = $1 AND request_id = $2', [authorId, requestId]));
      return ex ? this.getBoardPost(ex.id, userId) : null;
    },
    /** Returns { row, created }. The same (author, requestId) returns the first post again. */
    async insertBoardPost({ authorId, requestId, category, title, body, now }) {
      const ins = await query(
        `INSERT INTO board_posts (author_id, request_id, category, title, body, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
         ON CONFLICT (author_id, request_id) DO NOTHING RETURNING id`,
        [authorId, requestId, category, title, body, iso(now)]);
      if (ins.length) return { row: await this.getBoardPost(ins[0].id, authorId), created: true };
      return { row: await this.findBoardPostByRequest(authorId, requestId), created: false };
    },
    async updateBoardPost(id, { title, body, category }, now, userId) {
      await query(
        `UPDATE board_posts SET title = COALESCE($2, title), body = COALESCE($3, body),
           category = COALESCE($4, category), edited_at = $5::timestamptz WHERE id = $1`,
        [id, title ?? null, body ?? null, category ?? null, iso(now)]);
      return this.getBoardPost(id, userId);
    },
    /** hidden=false (moderator restore) also clears the reports, so the count starts again. */
    async setBoardPostHidden(id, hidden, by, now, userId) {
      if (hidden) {
        await query('UPDATE board_posts SET hidden_at = COALESCE(hidden_at, $2::timestamptz), hidden_by = $3 WHERE id = $1', [id, iso(now), by]);
      } else {
        await query('DELETE FROM board_reports WHERE post_id = $1 AND comment_id IS NULL', [id]);
        await query('UPDATE board_posts SET hidden_at = NULL, hidden_by = NULL WHERE id = $1', [id]);
      }
      return this.getBoardPost(id, userId);
    },
    async deleteBoardPost(id) {
      await query('DELETE FROM board_posts WHERE id = $1', [id]);
    },

    // ----- comments -----
    async listBoardComments(postId, userId = null) {
      return query(`SELECT ${commentCols('$2')} FROM board_comments c WHERE c.post_id = $1 ORDER BY c.id`, [postId, userId ?? null]);
    },
    async getBoardComment(id, userId = null) {
      return one(await query(`SELECT ${commentCols('$2')} FROM board_comments c WHERE c.id = $1`, [id, userId ?? null]));
    },
    /** The comment this author saved with this requestId (on any post), or null. */
    async findBoardCommentByRequest(authorId, requestId, userId = authorId) {
      const ex = one(await query('SELECT id FROM board_comments WHERE author_id = $1 AND request_id = $2', [authorId, requestId]));
      return ex ? this.getBoardComment(ex.id, userId) : null;
    },
    /**
     * The author's anonymous label on a post: 0 for the post author, otherwise the number they got
     * with their first comment there (board_post_aliases), or the next free one. Kept after their
     * comments are deleted or they withdraw, so nobody else's label shifts.
     */
    async boardAuthorNo(postId, userId) {
      const p = one(await query('SELECT author_id FROM board_posts WHERE id = $1', [postId]));
      if (p && p.author_id != null && String(p.author_id) === String(userId)) return 0;
      for (let attempt = 0; attempt < 5; attempt++) {
        const ex = one(await query('SELECT alias_no FROM board_post_aliases WHERE post_id = $1 AND user_id = $2', [postId, userId]));
        if (ex) return Number(ex.alias_no);
        // Two first-time commenters at once: one wins the number (UNIQUE post_id, alias_no), the other retries.
        const ins = await query(
          `INSERT INTO board_post_aliases (post_id, user_id, alias_no)
           SELECT $1, $2, COALESCE(max(alias_no), 0) + 1 FROM board_post_aliases WHERE post_id = $1
           ON CONFLICT DO NOTHING RETURNING alias_no`, [postId, userId]);
        if (ins.length) return Number(ins[0].alias_no);
      }
      throw new Error('could not assign a board alias');
    },
    /** Returns { row, created }. The same (author, requestId) returns the first comment again (maybe on another post). */
    async insertBoardComment({ postId, parentCommentId = null, authorId, requestId, body, now }) {
      const ex = await this.findBoardCommentByRequest(authorId, requestId);
      if (ex) return { row: ex, created: false };
      const authorNo = await this.boardAuthorNo(postId, authorId);
      const ins = await query(
        `INSERT INTO board_comments (post_id, parent_comment_id, author_id, author_no, request_id, body, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
         ON CONFLICT (author_id, request_id) DO NOTHING RETURNING id`,
        [postId, parentCommentId, authorId, authorNo, requestId, body, iso(now)]);
      if (ins.length) return { row: await this.getBoardComment(ins[0].id, authorId), created: true };
      return { row: await this.findBoardCommentByRequest(authorId, requestId), created: false };
    },
    async updateBoardComment(id, body, now, userId) {
      await query('UPDATE board_comments SET body = $2, edited_at = $3::timestamptz WHERE id = $1', [id, body, iso(now)]);
      return this.getBoardComment(id, userId);
    },
    async setBoardCommentHidden(id, hidden, by, now, userId) {
      if (hidden) {
        await query('UPDATE board_comments SET hidden_at = COALESCE(hidden_at, $2::timestamptz), hidden_by = $3 WHERE id = $1', [id, iso(now), by]);
      } else {
        await query('DELETE FROM board_reports WHERE comment_id = $1', [id]);
        await query('UPDATE board_comments SET hidden_at = NULL, hidden_by = NULL WHERE id = $1', [id]);
      }
      return this.getBoardComment(id, userId);
    },
    async deleteBoardComment(id) {
      const replies = await query('SELECT 1 FROM board_comments WHERE parent_comment_id = $1 LIMIT 1', [id]);
      if (replies.length) {
        await query('UPDATE board_comments SET deleted_at = COALESCE(deleted_at, now()) WHERE id = $1', [id]);
      } else {
        await query('DELETE FROM board_comments WHERE id = $1', [id]);
      }
    },

    // ----- likes and reports -----
    async setBoardLike(postId, userId, on) {
      if (on) await query('INSERT INTO board_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [postId, userId]);
      else await query('DELETE FROM board_likes WHERE post_id = $1 AND user_id = $2', [postId, userId]);
      const r = one(await query(
        `SELECT (SELECT count(*)::int FROM board_likes WHERE post_id = $1) AS like_count,
                EXISTS (SELECT 1 FROM board_likes WHERE post_id = $1 AND user_id = $2) AS liked_by_me`, [postId, userId]));
      return { likeCount: Number(r?.like_count || 0), likedByMe: !!r?.liked_by_me };
    },
    /**
     * One report per user and target. commentId null = report on the post itself.
     * Returns { created, count } where count = reports on that target now.
     */
    async addBoardReport({ postId, commentId, userId, reason, now }) {
      const ins = commentId
        ? await query(
          `INSERT INTO board_reports (post_id, comment_id, user_id, reason, created_at) VALUES ($1, $2, $3, $4, $5::timestamptz)
           ON CONFLICT (comment_id, user_id) WHERE comment_id IS NOT NULL DO NOTHING RETURNING id`,
          [postId, commentId, userId, reason, iso(now)])
        : await query(
          `INSERT INTO board_reports (post_id, comment_id, user_id, reason, created_at) VALUES ($1, NULL, $2, $3, $4::timestamptz)
           ON CONFLICT (post_id, user_id) WHERE comment_id IS NULL DO NOTHING RETURNING id`,
          [postId, userId, reason, iso(now)]);
      const r = one(commentId
        ? await query('SELECT count(*)::int AS n FROM board_reports WHERE comment_id = $1', [commentId])
        : await query('SELECT count(*)::int AS n FROM board_reports WHERE post_id = $1 AND comment_id IS NULL', [postId]));
      return { created: ins.length === 1, count: Number(r?.n || 0) };
    },
  };
}
