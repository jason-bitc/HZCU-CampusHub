const api = require('../../services/member');
const access = require('../../utils/member-page');
const pending = require('../../utils/operation');
const { formatDateTime } = require('../../utils/format');

const states = { DRAFT: '草稿', PUBLISHED: '公开', AUTHOR_OFFLINE: '自主下架', ADMIN_HIDDEN: '管理员隐藏' };
const filters = [
  { id: 'ALL', label: '全部', icon: 'list' }, { id: 'DRAFT', label: '草稿', icon: 'document' }, { id: 'PUBLISHED', label: '已发布', icon: 'check' },
  { id: 'AUTHOR_OFFLINE', label: '已下架', icon: 'close' }, { id: 'ADMIN_HIDDEN', label: '已隐藏', icon: 'lock' }
];
const pageSize = 20;
const blank = { items: [], visibleItems: [], page: 0, hasMore: false, loaded: false, pendingCreate: false, notice: '', restricted: false };
const actionLabels = { unpublish: '下架', restore: '恢复原公开版本', delete: '删除' };

function visible(items, filter) {
  return items.filter((row) => row.state !== 'DELETED' && (filter === 'ALL' || (filter === 'EXPERIENCES' ? row.state !== 'DRAFT' : row.state === filter)));
}

function stateActions(row) {
  const actions = { PUBLISHED: ['unpublish'], AUTHOR_OFFLINE: ['restore', 'delete'], DRAFT: ['delete'], ADMIN_HIDDEN: ['delete'] };
  return (actions[row.state] || []).filter((action) => !row.allowedActions || row.allowedActions.includes(action.toUpperCase()));
}

// 卡片只保留「···」入口，编辑、查看与状态操作都收进这个菜单。
function menuItems(row) {
  if (row.state === 'DELETED') return [];
  const items = [{ key: 'edit', label: row.state === 'ADMIN_HIDDEN' ? '查看草稿' : '继续编辑' }];
  if (row.canRead) items.push({ key: 'read', label: '查看公开文章' });
  for (const action of stateActions(row)) items.push({ key: action, label: actionLabels[action] });
  return items;
}
Page({
  data: Object.assign({ authStatus: 'checking', busy: false, error: '', filter: 'ALL', filters }, blank),
  onLoad() { access.attach(this, blank); },
  async onShow() {
    if (this.data.busy && this.data.authStatus === 'ready') return;
    if (!await access.enter(this, 'workspace')) return;
    const global = getApp().globalData;
    if (global.workspaceFilter) {
      const filter = global.workspaceFilter;
      delete global.workspaceFilter;
      this.setData({ filter: filter === 'EXPERIENCES' || filters.some((row) => row.id === filter) ? filter : 'ALL' });
    }
    this.setData({ pendingCreate: !!pending.read('create') });
    await this.load(true);
  },
  onUnload() { access.leave(this); }, login: access.login,
  onReachBottom() { this.more(); },
  onPullDownRefresh() { this.load(true).finally(() => wx.stopPullDownRefresh()); },
  filter(e) {
    const filter = e.currentTarget.dataset.filter;
    if (this.data.busy || !filters.some((row) => row.id === filter)) return;
    if (filter === this.data.filter) return;
    this.setData({ filter, items: [], visibleItems: [], page: 0, hasMore: false, loaded: false, notice: '' });
    return this.load(true);
  },
  async load(reset, preserveError = false) {
    if (this.data.authStatus !== 'ready' || this.data.busy) return;
    const epoch = this._epoch;
    const page = reset ? 1 : this.data.page + 1;
    this.setData({ busy: true, error: preserveError ? this.data.error : '' });
    try {
      const state = states[this.data.filter] ? this.data.filter : undefined;
      const result = await api.owned(page, pageSize, state);
      if (epoch !== this._epoch) return;
      const rows = new Map((reset ? [] : this.data.items).map((row) => [row.articleId, row]));
      for (const row of result.items) {
        const local = row.state === 'DELETED' ? null : pending.read(`draft:${row.articleId}`);
        const merged = Object.assign({}, row, {
          stateText: states[row.state] || '状态待核对', updatedText: formatDateTime(row.updatedAt),
          canRead: row.state === 'PUBLISHED' && (!row.allowedActions || row.allowedActions.includes('VIEW_PUBLIC')),
          localCopy: !!(local && (local.dirty || local.pendingPublish || local.baseRevision !== row.revision || (local.uploads || []).some((file) => file.state !== 'done')))
        });
        merged.menuItems = menuItems(merged);
        rows.set(row.articleId, merged);
      }
      const items = [...rows.values()];
      const currentPage = result.page || page;
      this.setData({ items, visibleItems: visible(items, this.data.filter), page: currentPage, hasMore: currentPage * (result.size || pageSize) < result.total, loaded: true, restricted: !!result.publishingRestricted || preserveError && this.data.restricted });
    } catch (error) { if (epoch === this._epoch) this.setData({ error: access.errorText(error) }); }
    finally { if (epoch === this._epoch) this.setData({ busy: false }); }
  },
  refresh() { return this.load(true); },
  more() { if (this.data.hasMore) return this.load(false); },
  async create() {
    if (this.data.busy || this.data.authStatus !== 'ready') return;
    this.setData({ busy: true, error: '' });
    const epoch = this._epoch;
    try {
      const requestId = pending.read('create') || pending.uuid();
      pending.write('create', requestId);
      this.setData({ pendingCreate: true });
      const created = await api.create(requestId);
      if (epoch !== this._epoch) return;
      pending.remove('create');
      this.setData({ pendingCreate: false });
      wx.navigateTo({ url: `/pages/editor/editor?id=${created.articleId}` });
    } catch (error) { if (epoch === this._epoch) this.setData({ error: access.errorText(error) }); }
    finally { if (epoch === this._epoch) this.setData({ busy: false }); }
  },
  appeals() { wx.navigateTo({ url: '/pages/appeals/appeals?scope=PUBLISH' }); },
  openActions(e) {
    const id = Number(e.currentTarget.dataset.id);
    const row = this.data.items.find((item) => item.articleId === id);
    if (!row || this.data.busy || this.data.authStatus !== 'ready') return;
    const items = row.menuItems || [];
    if (!items.length) return;
    const epoch = this._epoch;
    wx.showActionSheet({ itemList: items.map((item) => item.label), success: ({ tapIndex }) => {
      if (epoch !== this._epoch) return;
      const picked = items[tapIndex];
      if (!picked) return;
      if (picked.key === 'edit') wx.navigateTo({ url: `/pages/editor/editor?id=${id}` });
      else if (picked.key === 'read') wx.navigateTo({ url: `/pages/article-detail/article-detail?id=${id}` });
      else this.changeState(id, picked.key);
    } });
  },
  changeState(id, action) {
    const row = this.data.items.find((item) => item.articleId === id);
    if (!row || !stateActions(row).includes(action) || this.data.busy || this.data.authStatus !== 'ready') return;
    const epoch = this._epoch;
    const messages = {
      restore: ['恢复原公开版本？', '恢复的是上次发布的内容。草稿中的新修改需再次发布才会公开。'],
      unpublish: ['下架这篇经验？', '下架后将无法通过公开入口阅读，草稿仍保留。'],
      delete: ['删除这条记录？', '删除后不能继续编辑或恢复。此文章的本机编辑副本也会清理。']
    };
    wx.showModal({ title: messages[action][0], content: messages[action][1], confirmText: action === 'delete' ? '确认删除' : '确认', success: async (result) => {
      if (!result.confirm || epoch !== this._epoch || this.data.busy || this.data.authStatus !== 'ready') return;
      this.setData({ busy: true, error: '', notice: '', restricted: false });
      try {
        const receipt = await (action === 'delete' ? api.deleteArticle(row.articleId, row.revision) : api.articleState(row.articleId, action, row.revision));
        if (epoch !== this._epoch) return;
        if (action === 'delete' && receipt.state === 'DELETED') {
          pending.remove(`draft:${row.articleId}`, this._ownerId);
          pending.remove(`backup:${row.articleId}`, this._ownerId);
        }
        const items = this.data.items.map((item) => {
          if (item.articleId !== row.articleId) return item;
          const next = Object.assign({}, item, { state: receipt.state, revision: receipt.revision, stateText: states[receipt.state] || '已删除', canRead: receipt.state === 'PUBLISHED' });
          next.menuItems = menuItems(next);
          return next;
        });
        this.setData({ items, visibleItems: visible(items, this.data.filter), notice: action === 'delete' ? '已确认删除。' : action === 'restore' ? '上次公开版本已恢复。' : '已下架，草稿已保留。' });
      } catch (error) {
        if (epoch === this._epoch) this.setData({ error: access.errorText(error), restricted: error.code === 'BEHAVIOR_RESTRICTED' });
      } finally {
        if (epoch === this._epoch) { this.setData({ busy: false }); await this.load(true, true); }
      }
    } });
  }
});
