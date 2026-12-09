const { formatDateTime } = require('./format');
function mapComment(row) {
  const base = { commentId: row.commentId, articleId: row.articleId, rootCommentId: row.rootCommentId, replyToCommentId: row.replyToCommentId, available: row.available === true, canDelete: row.canDelete === true, replyCount: row.replyCount || 0 };
  if (!base.available) return base;
  const nickname = String(row.commenter && row.commenter.nickname || '校园用户');
  return Object.assign(base, { body: String(row.body || ''), images: Array.isArray(row.images) ? row.images : [], initial: Array.from(nickname.trim() || '城')[0], commenter: row.commenter ? { nickname, authorId: row.commenter.authorId || null } : null, createdAt: row.createdAt, createdText: formatDateTime(row.createdAt), replyTo: row.replyTo ? { commentId: row.replyTo.commentId, available: row.replyTo.available === true, commenter: row.replyTo.available && row.replyTo.commenter ? { nickname: String(row.replyTo.commenter.nickname || '城院同学') } : null } : null });
}
module.exports = { mapComment };
