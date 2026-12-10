// In-memory twin of lib/board-store.js boardPgMethods: same methods, same row shapes.
// createMemoryStore (fakes.mjs) spreads these in, sharing its `db` and id sequence. specs/005-free-board

/** Same matching as SQL ILIKE with backslash escapes (pattern from likePattern). */
function iLike(text, like) {
  const re = new RegExp('^' + like.replace(/\\(.)|([%_])|([.*+?^${}()|[\]])/g, (m, esc, wild, meta) =>
    esc !== undefined ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : wild === '%' ? '[\\s\\S]*' : wild === '_' ? '[\\s\\S]' : '\\' + meta) + '$', 'i');
  return re.test(text);
}

export function boardMemoryMethods(db, nextId) {
  db.boardPosts = [];
  db.boardComments = [];
  db.boardLikes = [];
  db.boardReports = [];
  db.boardAliases = []; // board_post_aliases { post_id, user_id, alias_no }

  const postReports = (pid) => db.boardReports.filter((r) => r.post_id === pid && r.comment_id == null);
  const pRow = (p, userId) => (p ? {
    ...p,
    comment_count: db.boardComments.filter((c) => {
      if (c.post_id !== p.id || c.hidden_at || c.deleted_at) return false;
      if (c.parent_comment_id == null) return true;
      const parent = db.boardComments.find((x) => x.id === c.parent_comment_id);
      return !!parent && !parent.hidden_at;
    }).length,
    like_count: db.boardLikes.filter((l) => l.post_id === p.id).length,
    liked_by_me: userId != null && db.boardLikes.some((l) => l.post_id === p.id && l.user_id === userId),
    report_count: postReports(p.id).length,
    reported_by_me: userId != null && postReports(p.id).some((r) => r.user_id === userId),
  } : null);
  const cRow = (c, userId) => (c ? {
    ...c,
    report_count: db.boardReports.filter((r) => r.comment_id === c.id).length,
    reported_by_me: userId != null && db.boardReports.some((r) => r.comment_id === c.id && r.user_id === userId),
  } : null);
  const removeComments = (ids) => {
    db.boardComments = db.boardComments.filter((c) => !ids.has(c.id));
    db.boardReports = db.boardReports.filter((r) => !ids.has(r.comment_id));
  };

  return {
    async listBoardPosts({ scope, userId, moderator, category, like, beforeId, limit }) {
      return db.boardPosts
        .filter((p) => moderator || !p.hidden_at || p.author_id === userId)
        .filter((p) => (scope === 'mine' ? p.author_id === userId
          : scope === 'moderation' ? !!p.hidden_at || db.boardReports.some((r) => r.post_id === p.id)
            || db.boardComments.some((c) => c.post_id === p.id && c.hidden_at)
            : true))
        .filter((p) => !category || p.category === category)
        .filter((p) => !like || iLike(p.title, like) || iLike(p.body, like))
        .filter((p) => !beforeId || p.id < beforeId)
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .map((p) => pRow(p, userId));
    },
    async getBoardPost(pid, userId = null) { return pRow(db.boardPosts.find((p) => p.id === pid), userId); },
    async findBoardPostByRequest(authorId, requestId, userId = authorId) {
      return pRow(db.boardPosts.find((p) => p.author_id === authorId && p.request_id === requestId), userId);
    },
    async insertBoardPost({ authorId, requestId, category, title, body, now }) {
      const ex = db.boardPosts.find((p) => p.author_id === authorId && p.request_id === requestId);
      if (ex) return { row: pRow(ex, authorId), created: false };
      const p = { id: nextId(), author_id: authorId, request_id: requestId, category, title, body, created_at: new Date(now), edited_at: null, hidden_at: null, hidden_by: null };
      db.boardPosts.push(p);
      return { row: pRow(p, authorId), created: true };
    },
    async updateBoardPost(pid, { title, body, category }, now, userId) {
      const p = db.boardPosts.find((x) => x.id === pid);
      if (title !== undefined) p.title = title;
      if (body !== undefined) p.body = body;
      if (category !== undefined) p.category = category;
      p.edited_at = new Date(now);
      return pRow(p, userId);
    },
    async setBoardPostHidden(pid, hidden, by, now, userId) {
      const p = db.boardPosts.find((x) => x.id === pid);
      if (hidden) { p.hidden_at = p.hidden_at || new Date(now); p.hidden_by = by; }
      else {
        db.boardReports = db.boardReports.filter((r) => !(r.post_id === pid && r.comment_id == null));
        p.hidden_at = null; p.hidden_by = null;
      }
      return pRow(p, userId);
    },
    async deleteBoardPost(pid) {
      removeComments(new Set(db.boardComments.filter((c) => c.post_id === pid).map((c) => c.id)));
      db.boardPosts = db.boardPosts.filter((p) => p.id !== pid);
      db.boardLikes = db.boardLikes.filter((l) => l.post_id !== pid);
      db.boardReports = db.boardReports.filter((r) => r.post_id !== pid);
      db.boardAliases = db.boardAliases.filter((a) => a.post_id !== pid);
    },

    async listBoardComments(pid, userId = null) {
      return db.boardComments.filter((c) => c.post_id === pid).sort((a, b) => a.id - b.id).map((c) => cRow(c, userId));
    },
    async getBoardComment(cid, userId = null) { return cRow(db.boardComments.find((c) => c.id === cid), userId); },
    async findBoardCommentByRequest(authorId, requestId, userId = authorId) {
      return cRow(db.boardComments.find((c) => c.author_id === authorId && c.request_id === requestId), userId);
    },
    async boardAuthorNo(postId, userId) {
      const p = db.boardPosts.find((x) => x.id === postId);
      if (p && p.author_id != null && p.author_id === userId) return 0;
      const ex = db.boardAliases.find((a) => a.post_id === postId && a.user_id === userId);
      if (ex) return ex.alias_no;
      const alias_no = Math.max(0, ...db.boardAliases.filter((a) => a.post_id === postId).map((a) => a.alias_no)) + 1;
      db.boardAliases.push({ post_id: postId, user_id: userId, alias_no });
      return alias_no;
    },
    async insertBoardComment({ postId, parentCommentId = null, authorId, requestId, body, now }) {
      const ex = db.boardComments.find((c) => c.author_id === authorId && c.request_id === requestId);
      if (ex) return { row: cRow(ex, authorId), created: false };
      if (!db.boardPosts.some((p) => p.id === postId)) throw new Error('foreign key: post');
      if (parentCommentId != null && !db.boardComments.some((c) => c.id === parentCommentId && c.post_id === postId)) throw new Error('foreign key: parent comment');
      const author_no = await this.boardAuthorNo(postId, authorId);
      const c = { id: nextId(), post_id: postId, parent_comment_id: parentCommentId, author_id: authorId, author_no, request_id: requestId, body, created_at: new Date(now), edited_at: null, hidden_at: null, hidden_by: null };
      db.boardComments.push(c);
      return { row: cRow(c, authorId), created: true };
    },
    async updateBoardComment(cid, body, now, userId) {
      const c = db.boardComments.find((x) => x.id === cid);
      c.body = body;
      c.edited_at = new Date(now);
      return cRow(c, userId);
    },
    async setBoardCommentHidden(cid, hidden, by, now, userId) {
      const c = db.boardComments.find((x) => x.id === cid);
      if (hidden) { c.hidden_at = c.hidden_at || new Date(now); c.hidden_by = by; }
      else {
        db.boardReports = db.boardReports.filter((r) => r.comment_id !== cid);
        c.hidden_at = null; c.hidden_by = null;
      }
      return cRow(c, userId);
    },
    async deleteBoardComment(cid) {
      const parent = db.boardComments.find((c) => c.id === cid);
      const hasReplies = db.boardComments.some((c) => c.parent_comment_id === cid);
      if (hasReplies) parent.deleted_at = parent.deleted_at || new Date();
      else removeComments(new Set([cid]));
    },

    async setBoardLike(postId, userId, on) {
      const has = db.boardLikes.some((l) => l.post_id === postId && l.user_id === userId);
      if (on && !has) db.boardLikes.push({ post_id: postId, user_id: userId });
      if (!on) db.boardLikes = db.boardLikes.filter((l) => !(l.post_id === postId && l.user_id === userId));
      return {
        likeCount: db.boardLikes.filter((l) => l.post_id === postId).length,
        likedByMe: db.boardLikes.some((l) => l.post_id === postId && l.user_id === userId),
      };
    },
    async addBoardReport({ postId, commentId, userId, reason, now }) {
      const same = (r) => r.user_id === userId && (commentId ? r.comment_id === commentId : r.post_id === postId && r.comment_id == null);
      const created = !db.boardReports.some(same);
      if (created) db.boardReports.push({ id: nextId(), post_id: postId, comment_id: commentId ?? null, user_id: userId, reason, created_at: new Date(now) });
      const count = commentId ? db.boardReports.filter((r) => r.comment_id === commentId).length : postReports(postId).length;
      return { created, count };
    },

    /** Withdrawal: like the foreign keys — writing stays (author unknown), likes and reports go. */
    boardForgetUser(userId) {
      for (const p of db.boardPosts) if (p.author_id === userId) p.author_id = null;
      for (const c of db.boardComments) if (c.author_id === userId) c.author_id = null; // author_no stays
      for (const a of db.boardAliases) if (a.user_id === userId) a.user_id = null; // number stays taken
      db.boardLikes = db.boardLikes.filter((l) => l.user_id !== userId);
      db.boardReports = db.boardReports.filter((r) => r.user_id !== userId);
    },
  };
}
