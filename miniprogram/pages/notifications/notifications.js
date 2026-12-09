const { call } = require('../../services/member');
const access = require('../../utils/member-page');
const { formatDateTime } = require('../../utils/format');
const { validId } = require('../../utils/community-view');
const blank = { items: [], page: 1, total: 0, unreadCount: 0, pageUnreadCount: 0, filter: 'all', loaded: false, error: '', retryPage: null, readingId: null, openingId: null, rowError: '', rowErrorId: null };
const groups = {
  COMMENT_REPLY: ['交流互动', 'comment'],
  CASE_DECISION: ['反馈进度', 'document'],
  ARTICLE_MODERATION: ['社区处理', 'document'],
  COMMENT_MODERATION: ['社区处理', 'comment'],
  CONTRIBUTION_INVALIDATED: ['贡献记录', 'coin']
};
const outcomes = {
  HIDDEN: '已隐藏', RESTORED: '已恢复', ANSWERED: '已答复', RECORDED: '已记录',
  NO_VIOLATION: '未发现违规', DUPLICATE: '重复案件', REQUIRES_GOVERNANCE: '待治理',
  GOVERNANCE_COMPLETED: '已完成治理', ENABLED: '限制已启用', DISABLED: '限制已解除',
  ACCEPTED: '申诉已接受', REJECTED: '申诉已驳回', INVALIDATED: '已标记失效'
};
const targetLabels = { CERTIFICATION: '查看校园认证', CASE: '查看反馈进度', ARTICLE: '阅读文章', RESTRICTION: '查看账号处理', APPEAL: '查看申诉答复', COMMENT: '查看评论' };

function destination(target) {
  if (!target) return '';
  const id = validId(target.id);
  const article = validId(target.articleId);
  const root = validId(target.rootCommentId);
  switch (target.type) {
    case 'CERTIFICATION': return '/pages/certification/certification';
    case 'CASE': return id ? `/pages/feedback/feedback?id=${id}` : '';
    case 'ARTICLE': return id ? `/pages/article-detail/article-detail?id=${id}` : '';
    case 'RESTRICTION': return '/pages/appeals/appeals';
    case 'APPEAL': return id ? `/pages/certification/certification?appealId=${id}` : '';
    case 'COMMENT': return article && root ? `/pages/comments/comments?id=${article}&root=${root}&comment=${id || root}` : '';
    default: return '';
  }
}

Page({
  data: Object.assign({ busy: false, authStatus: 'checking' }, blank),
  onLoad() { access.attach(this, blank); },
  onShow() {
    if (!access.enterPersonal(this)) return;
    if (this.data.readingId) this._refreshAfterRead = true;
    else this.load(this.data.page);
  },
  onUnload() { access.leave(this); },
  login: access.login,
  async load(page) {
    if (this.data.busy || this.data.readingId || this.data.authStatus !== 'ready') return;
    const epoch = this._epoch;
    this.setData({ busy: true, error: '', retryPage: null });
    try {
      const result = await call('/me/notifications', 'GET', { page, size: 20 });
      if (epoch !== this._epoch) return;
      const items = result.items.map((row) => {
        const group = groups[row.kind] || ['账号通知', 'bell'];
        return {
          id: row.id, message: row.message, readAt: row.readAt, time: formatDateTime(row.createdAt),
          category: group[0], icon: group[1], outcome: outcomes[row.outcome] || '',
          url: destination(row.target), action: row.target && targetLabels[row.target.type]
        };
      });
      this.setData({ items, page: result.page, total: result.total, unreadCount: result.unreadCount, pageUnreadCount: items.filter((row) => !row.readAt).length, loaded: true });
    } catch (e) {
      if (epoch === this._epoch) this.setData({ error: access.errorText(e), retryPage: page });
    } finally {
      if (epoch === this._epoch) this.setData({ busy: false });
    }
  },
  refresh() { return this.load(this.data.page); },
  retry() { return this.load(this.data.retryPage || this.data.page); },
  onPullDownRefresh() { this.refresh().finally(() => wx.stopPullDownRefresh()); },
  selectFilter(event) {
    const filter = event.currentTarget.dataset.filter;
    if (filter === 'all' || filter === 'unread') this.setData({ filter });
  },
  previous() { if (this.data.page > 1) this.load(this.data.page - 1); },
  next() { if (this.data.page * 20 < this.data.total) this.load(this.data.page + 1); },
  async markRead(id) {
    const row = this.data.items.find((item) => item.id === id);
    if (row && row.readAt) return { readAt: row.readAt };
    if (!row || this.data.readingId || this.data.busy || this.data.authStatus !== 'ready') return { error: '暂时无法更新已读状态，请重试。' };
    const epoch = this._epoch;
    this.setData({ readingId: id, rowError: '', rowErrorId: null });
    try {
      const receipt = await call(`/me/notifications/${id}/read`, 'PUT');
      if (epoch !== this._epoch) return;
      if (!receipt?.readAt) return { error: '未能确认已读状态，请重试。' };
      const items = this.data.items.map((row) => row.id === id ? Object.assign({}, row, { readAt: receipt.readAt }) : row);
      this.setData({ items, unreadCount: Math.max(0, this.data.unreadCount - 1), pageUnreadCount: items.filter((row) => !row.readAt).length });
      return { readAt: receipt.readAt };
    } catch (error) {
      if (epoch === this._epoch) return { error: access.errorText(error) };
    } finally {
      if (epoch === this._epoch) {
        this.setData({ readingId: null });
        if (this._refreshAfterRead) {
          this._refreshAfterRead = false;
          this.refresh();
        }
      }
    }
  },
  open(e) {
    const row = this.data.items.find((item) => item.id === validId(e.currentTarget.dataset.id));
    if (!row || this.data.authStatus !== 'ready' || this.data.openingId || this.data.busy || this.data.readingId) return;
    const epoch = this._epoch;
    this.setData({ openingId: row.id, rowError: '', rowErrorId: null });
    let channel;
    wx.navigateTo({
      url: '/pages/notification-detail/notification-detail',
      events: {
        markNotificationRead: async () => {
          if (epoch !== this._epoch) return;
          const result = await this.markRead(row.id);
          if (result && epoch === this._epoch) channel?.emit('notificationReadStatus', result);
        }
      },
      success: (result) => {
        channel = result.eventChannel;
        if (epoch === this._epoch) channel?.emit('notificationDetails', row);
      },
      fail: () => { if (epoch === this._epoch) this.setData({ rowErrorId: row.id, rowError: '暂时无法打开，请重试。' }); },
      complete: () => { if (epoch === this._epoch) this.setData({ openingId: null }); }
    });
  }
});
