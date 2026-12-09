const config = require('../../config/env');
const articlesApi = require('../../services/articles');
const { normalizeExternalUrl } = require('../../utils/markdown');
const { createRequestGate } = require('../../utils/request-gate');
const member = require('../../services/member');
const account = require('../../services/account');
const session = require('../../services/session');
const access = require('../../utils/member-page');
const pending = require('../../utils/operation');
const { mapComment } = require('../../utils/comment-view');
const privateBlank = { authenticated: false, interaction: null, author: null, coinState: null, wallet: null, memberError: '', actionNotice: '', pendingCoin: null, busyAction: '', coinChoosing: false, privateLoading: false, commentPreview: null, commentPreviewError: '' };

Page({
  data: {
    articleId: 0,
    article: null,
    status: 'loading',
    errorMessage: '',
    traceId: '',
    tocDrawerVisible: false,
    hasToc: false,
    tocPinned: false,
    currentChapter: '',
    errorTitle: '文章加载失败',
    assetBaseUrl: config.apiBaseUrl,
    demoMode: config.demoMode,
    demoScenario: 'normal',
    ...privateBlank
  },

  onLoad(options) {
    if (this._unsubscribe) this._unsubscribe();
    this._unsubscribe = session.subscribe(() => { this.memberRound = (this.memberRound || 0) + 1; this.setData(privateBlank); });
    this.gate = createRequestGate();
    this.activeRequest = null;
    const id = Number(options && options.id);
    if (config.demoMode && options && options.scenario) articlesApi.setDemoScenario(options.scenario);
    this.setData({
      articleId: id,
      demoScenario: config.demoMode ? articlesApi.getDemoScenario() : 'normal'
    });
    if (!Number.isSafeInteger(id) || id <= 0) {
      this.setData({ status: 'unavailable', errorMessage: '文章链接不完整或格式无效' });
      return;
    }
    this.loadArticle();
  },

  onUnload() {
    if (this._unsubscribe) this._unsubscribe();
    this.memberRound = (this.memberRound || 0) + 1;
    if (this.activeRequest) this.activeRequest.abort();
    this.gate.next();
  },

  async onShow() {
    await this.refreshMember();
    if (this.data.status !== 'ready') return;
    const openDiscussion = this._openDiscussion;
    this._openDiscussion = false;
    if (!this._loginBookmark && !openDiscussion) return;
    const bookmark = this._loginBookmark;
    this._loginBookmark = null;
    wx.nextTick(() => {
      if (openDiscussion && this.data.authenticated) {
        wx.pageScrollTo({ selector: '#article-discussion', duration: 0 });
        return;
      }
      if (!bookmark) return;
      const reader = this.selectComponent('#article-reader');
      if (reader) reader.restorePosition(bookmark);
      else wx.pageScrollTo({ scrollTop: bookmark.scrollTop, duration: 0 });
    });
  },
  async refreshMember() {
    if (this.data.busyAction || this.data.coinChoosing) return;
    const round = this.memberRound = (this.memberRound || 0) + 1;
    if (!session.token() || config.demoMode) { this.setData(privateBlank); return; }
    this.setData({ privateLoading: true, memberError: '', author: null, interaction: null, coinState: null, wallet: null });
    try {
      await account.verify(); if (round !== this.memberRound) return;
      this.setData({ authenticated: true });
      if (this.data.status !== 'ready') return;
      const id = this.data.articleId;
      void this.loadCommentPreview();
      const state = await Promise.allSettled([
        member.interaction(id),
        member.articleAuthor(id).catch((e) => { if (e.status === 404) return null; throw e; }),
        member.coinState(id),
        member.wallet()
      ]);
      if (round !== this.memberRound) return;
      const value = (index) => state[index].status === 'fulfilled' ? state[index].value : null;
      const problem = state.find((task) => task.status === 'rejected');
      this.setData({
        interaction: value(0), author: value(1), coinState: value(2), wallet: value(3),
        pendingCoin: pending.read(`coin:${id}`), memberError: problem ? access.errorText(problem.reason) : ''
      });
      member.startReading(id).catch(() => {});
    } catch (error) { if (round === this.memberRound) this.setData({ memberError: access.errorText(error) }); }
    finally {
      if (round === this.memberRound) {
        await new Promise((resolve) => this.setData({ privateLoading: false }, resolve));
      }
    }
  },
  async loadCommentPreview() {
    if (!this.data.authenticated || this.data.status !== 'ready' || this.data.demoMode) return;
    const round = this.memberRound;
    const request = this._previewRequest = (this._previewRequest || 0) + 1;
    this.setData({ commentPreviewError: '' });
    try {
      const result = await member.comments(this.data.articleId, 1, 3);
      if (round !== this.memberRound || request !== this._previewRequest) return;
      this.setData({ commentPreview: { items: result.items.slice(0, 3).map(mapComment).filter((row) => row.available), total: result.total } });
    } catch (_) {
      if (round === this.memberRound && request === this._previewRequest) {
        this.setData({ commentPreview: null, commentPreviewError: '暂时无法读取评论预览' });
      }
    }
  },
  login() {
    if (this._loginBookmark) return;
    const scrollTop = this._scrollTop || 0;
    const reader = this.selectComponent('#article-reader');
    this._loginBookmark = reader ? reader.capturePosition(scrollTop) : { scrollTop };
    access.login.call(this, () => { this._loginBookmark = null; this._openDiscussion = false; });
  },
  async toggleInteraction(e) {
    if (!this.data.authenticated) { this.login(); return; }
    if (!this.data.interaction || this.data.busyAction || this.data.coinChoosing || this.data.privateLoading) return;
    const kind = e.currentTarget.dataset.kind; if (!['like', 'favorite'].includes(kind)) return;
    const round = this.memberRound; const target = kind === 'like' ? !this.data.interaction.liked : !this.data.interaction.favorited;
    const id = this.data.articleId;
    this.setData({ busyAction: kind, memberError: '', actionNotice: '' });
    try {
      const result = await member[kind](id, target);
      if (round !== this.memberRound) return;
      this.setData(kind === 'like'
        ? { 'interaction.liked': result.liked, 'article.effectiveLikes': result.effectiveLikes }
        : { 'interaction.favorited': result.favorited });
      this.setData({ actionNotice: kind === 'like' ? (result.liked ? '已点赞' : '已取消点赞') : (result.favorited ? '已收藏，可到收藏页查看' : '已取消收藏') });
    } catch (error) {
      if (round !== this.memberRound) return;
      this.setData({ memberError: access.errorText(error) });
    }
    try {
      const interaction = await member.interaction(id);
      if (round === this.memberRound) this.setData({ interaction });
    } catch (error) {
      if (round === this.memberRound && !this.data.memberError) this.setData({ memberError: `暂时无法重新核对状态。${access.errorText(error)}` });
    } finally {
      if (round === this.memberRound) this.setData({ busyAction: '' });
    }
  },
  report() {
    if (this.data.demoMode || this.data.status !== 'ready') return;
    wx.navigateTo({ url: `/pages/feedback-form/feedback-form?type=ARTICLE&id=${this.data.articleId}` });
  },
  comments() {
    if (this.data.demoMode || this.data.status !== 'ready') return;
    if (!this.data.authenticated) { this._openDiscussion = true; this.login(); return; }
    wx.navigateTo({ url: `/pages/comments/comments?id=${this.data.articleId}` });
  },
  goToDiscussion() { wx.pageScrollTo({ selector: '#article-discussion', duration: 250 }); },
  author() { if (this.data.author) wx.navigateTo({ url: `/pages/author/author?id=${this.data.author.authorId}` }); },
  coins() {
    if (!this.data.authenticated) { this.login(); return; }
    if (this.data.busyAction || this.data.coinChoosing || this.data.privateLoading) return;
    if (this.data.pendingCoin) { this.submitCoins(); return; }
    const state = this.data.coinState; const wallet = this.data.wallet;
    if (!state || !wallet) return;
    const reasons = { NO_REAL_AUTHOR: '该文章没有关联真实作者，不能投币。', SELF_ARTICLE: '不能给自己的文章投币。', ARTICLE_COIN_LIMIT: '已达到这篇文章的累计投币额度。' };
    if (!state.eligible) { this.setData({ memberError: reasons[state.reason] || '当前文章暂不可投币' }); return; }
    const max = Math.min(2, state.remaining, wallet.balance);
    if (max < 1) { this.setData({ memberError: '硬币余额不足，可在“我的 → 我的硬币”查看奖励。' }); return; }
    const amounts = max >= 2 ? [1, 2] : [1];
    const round = this.memberRound;
    const release = () => { if (round === this.memberRound) this.setData({ coinChoosing: false }); };
    this.setData({ coinChoosing: true, memberError: '', actionNotice: '' });
    wx.showActionSheet({ itemList: amounts.map((n) => `投 ${n} 枚硬币`), fail: release, success: (choice) => {
      if (round !== this.memberRound) return;
      const amount = amounts[choice.tapIndex];
      wx.showModal({ title: `确认投 ${amount} 枚硬币？`, content: '将从你的硬币余额中扣除，不能自行撤回。投币不会购买内容，全文始终免费。', fail: release, success: (r) => {
        if (round !== this.memberRound) return;
        release();
        if (!r.confirm || !this.data.authenticated) return;
        const value = { amount, requestId: pending.uuid() };
        try { pending.write(`coin:${this.data.articleId}`, value); this.setData({ pendingCoin: value }); this.submitCoins(); }
        catch (_) { this.setData({ memberError: '无法保留投币请求，请稍后重试' }); }
      } });
    } });
  },
  async submitCoins() {
    if (!this.data.pendingCoin || this.data.busyAction) return; const round = this.memberRound; this.setData({ busyAction: 'coin', memberError: '', actionNotice: '' });
    try { const value = this.data.pendingCoin; await member.coin(this.data.articleId, value.amount, value.requestId); if (round !== this.memberRound) return; pending.remove(`coin:${this.data.articleId}`); this.setData({ pendingCoin: null, busyAction: '', actionNotice: `已投 ${value.amount} 枚硬币` }); this.refreshMember(); const refreshedRound = this.memberRound; const article = await articlesApi.getArticle(this.data.articleId).promise; if (refreshedRound === this.memberRound && this.data.article) this.setData({ 'article.effectiveCoins': article.effectiveCoins }); }
    catch (error) { if (round === this.memberRound) { if (error.status === 400 || error.status === 409 && error.code !== 'REQUEST_KEY_REUSED') { pending.remove(`coin:${this.data.articleId}`); this.setData({ pendingCoin: null, memberError: access.errorText(error) }); } else this.setData({ memberError: `${access.errorText(error)}。未确认时重试会沿用原请求。` }); } }
    finally { if (round === this.memberRound) this.setData({ busyAction: '' }); }
  },

  onPullDownRefresh() {
    if (!Number.isSafeInteger(this.data.articleId) || this.data.articleId <= 0) {
      wx.stopPullDownRefresh();
      return;
    }
    this.loadArticle().catch(() => {}).then(() => wx.stopPullDownRefresh());
  },

  onPageScroll(event) {
    this._scrollTop = event.scrollTop;
    const tocPinned = this.data.hasToc && event.scrollTop >= (this._tocPinAt || 120);
    if (tocPinned !== this.data.tocPinned) this.setData({ tocPinned });
    const reader = this.selectComponent('#article-reader');
    if (reader) reader.updateReadingPosition(event.scrollTop);
  },

  handleDrawerChange(event) {
    if (event.detail.visible !== this.data.tocDrawerVisible) this.setData({ tocDrawerVisible: event.detail.visible });
  },

  handleHeadingsChange(event) {
    const hasToc = event.detail.count > 0;
    this.setData({ hasToc }, () => {
      if (!hasToc || this.data.tocPinned) return;
      wx.createSelectorQuery().select('.article-toc-slot').boundingClientRect((rect) => {
        if (rect) this._tocPinAt = Math.max(1, rect.top + (this._scrollTop || 0) - 8);
      }).exec();
    });
  },

  handleChapterChange(event) {
    this.setData({ currentChapter: event.detail.title });
  },

  openToc() {
    const reader = this.selectComponent('#article-reader');
    if (reader && this.data.hasToc) reader.openToc();
  },

  goToSources() {
    wx.createSelectorQuery().select('#article-sources').boundingClientRect((rect) => {
      if (!rect) return;
      wx.createSelectorQuery().selectViewport().scrollOffset((viewport) => {
        if (viewport) wx.pageScrollTo({ scrollTop: Math.max(0, viewport.scrollTop + rect.top - 20), duration: 250 });
      }).exec();
    }).exec();
  },

  loadArticle() {
    if (this.activeRequest) this.activeRequest.abort();
    this.memberRound = (this.memberRound || 0) + 1;
    this.setData(privateBlank);
    const token = this.gate.next();
    this._tocPinAt = 0;
    this.setData({ article: null, status: 'loading', errorMessage: '', traceId: '', tocDrawerVisible: false, hasToc: false, tocPinned: false, currentChapter: '' });
    const operation = articlesApi.getArticle(this.data.articleId);
    this.activeRequest = operation;
    return operation.promise.then((article) => {
      if (!this.gate.isCurrent(token) || this.activeRequest !== operation) return;
      this.activeRequest = null;
      this.setData({ article, status: 'ready' });
      this.refreshMember();
    }).catch((error) => {
      if (!this.gate.isCurrent(token) || this.activeRequest !== operation) return;
      this.activeRequest = null;
      this.setData({
        article: null,
        status: error.kind === 'UNAVAILABLE' ? 'unavailable' : error.kind === 'PERMISSION' ? 'permission' : 'error',
        errorTitle: error.kind === 'SERVICE' ? '服务暂时不可用' : '文章加载失败',
        errorMessage: error.message || '文章加载失败，请重试',
        traceId: error.traceId || ''
      });
    });
  },

  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.reLaunch({ url: '/pages/discover/discover' });
  },

  copySourceLink(event) {
    const url = normalizeExternalUrl(event.currentTarget.dataset.url);
    if (!url) {
      wx.showToast({ title: '该资料链接格式不支持', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: url,
      success: () => wx.showModal({
        title: '资料链接已复制',
        content: '外部资料由作者提供，请自行核验内容与访问权限。小程序不直接跳转任意外链，可粘贴到浏览器打开。',
        showCancel: false,
        confirmText: '知道了'
      }),
      fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' })
    });
  }
});
