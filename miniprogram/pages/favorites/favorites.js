const api = require('../../services/member');
const articlesApi = require('../../services/articles');
const access = require('../../utils/member-page');
Page({
  data: { authStatus: 'checking', items: [], page: 0, total: 0, busy: false, loaded: false, error: '', retryFromStart: true,
    recommendations: [], recommendTotal: 0, recommendStatus: 'idle' },
  onLoad() { access.attach(this, { items: [], page: 0, total: 0, loaded: false, retryFromStart: true }); },
  async onShow() {
    if (await access.enter(this, 'favorites')) this.load(true);
    else if (this.data.authStatus === 'guest') this.loadRecommendations();
  },
  onUnload() { access.leave(this); }, login: access.login, discover: access.discover,
  onReachBottom() { if (!this.data.error && this.data.items.length < this.data.total) this.load(false); },
  async onPullDownRefresh() {
    try {
      if (this.data.authStatus === 'ready') await this.load(true);
      else if (this.data.authStatus === 'guest') { this.setData({ recommendStatus: 'idle' }); this.loadRecommendations(); }
    } finally { wx.stopPullDownRefresh(); }
  },
  loadRecommendations() {
    if (this.data.recommendStatus === 'loading' || this.data.recommendStatus === 'ready') return;
    this.setData({ recommendStatus: 'loading' });
    articlesApi.listArticles({ sort: 'recognized', page: 1, size: 3 }).promise
      .then((result) => {
        this.setData({ recommendations: (result.items || []).slice(0, 3), recommendTotal: result.total || 0, recommendStatus: 'ready' });
      })
      .catch(() => { this.setData({ recommendStatus: 'error' }); });
  },
  retryRecommendations() { this.setData({ recommendStatus: 'idle' }); this.loadRecommendations(); },
  openRecommendation(e) { wx.navigateTo({ url: `/pages/article-detail/article-detail?id=${e.detail.id}` }); },
  async load(reset, preserveError = false) {
    if (this.data.authStatus !== 'ready' || this.data.busy) return;
    const epoch = this._epoch;
    const firstPage = reset ? 1 : this.data.page + 1;
    const desiredPage = reset ? Math.max(1, this.data.page) : firstPage;
    const seen = new Map((reset ? [] : this.data.items).map((row) => [row.articleId, row]));
    this.setData({ busy: true, error: preserveError ? this.data.error : '' });
    try {
      let total = 0;
      let lastPage = firstPage;
      for (let page = firstPage; page <= desiredPage; page += 1) {
        const result = await api.favorites(page);
        if (epoch !== this._epoch) return;
        lastPage = page;
        total = result.total;
        result.items.forEach((row) => seen.set(row.articleId, row));
        if (!result.items.length || seen.size >= total) break;
      }
      const items = [...seen.values()];
      this.setData({ items, total, page: lastPage, loaded: true, retryFromStart: false });
      if (!items.length) this.loadRecommendations();
    } catch (error) {
      if (epoch === this._epoch) this.setData({ error: access.errorText(error), retryFromStart: reset });
    } finally {
      if (epoch === this._epoch) this.setData({ busy: false });
    }
  },
  retry() { this.load(!this.data.loaded || !!this.data.error && this.data.retryFromStart); },
  open(e) { wx.navigateTo({ url: `/pages/article-detail/article-detail?id=${e.detail.id}` }); },
  async remove(e) {
    if (this.data.busy) return; const articleId = Number(e.currentTarget.dataset.id); const epoch = this._epoch; this.setData({ busy: true, error: '' });
    try { await api.favorite(articleId, false); if (epoch === this._epoch) { this.setData({ items: this.data.items.filter((row) => row.articleId !== articleId), total: Math.max(0, this.data.total - 1) }); } }
    catch (error) { if (epoch === this._epoch) this.setData({ error: access.errorText(error) }); } finally { if (epoch === this._epoch) { this.setData({ busy: false }); this.load(true, true); } }
  }
});