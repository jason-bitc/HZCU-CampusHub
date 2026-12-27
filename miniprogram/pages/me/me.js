const api = require('../../services/member');
const articles = require('../../services/articles');
const access = require('../../utils/member-page');
const session = require('../../services/session');
const operation = require('../../utils/operation');

const emptyCounts = { articles: null, drafts: null, favorites: null };
const blank = {
  profile: null, profileInitial: '', profileSummary: '', longNickname: false, wallet: null,
  counts: emptyCounts, unreadCount: null, notificationPreview: '', notificationError: false,
  notificationLoading: false, rewardHint: '', rewardNeedsCheck: false, rewardUnavailable: false, walletUnavailable: false,
  overviewError: false
};
Page({
  data: Object.assign({ authStatus: 'checking', error: '' }, blank),
  onLoad() { access.attach(this, blank); },
  async onShow() {
    const refresh = this._refresh = (this._refresh || 0) + 1;
    const ready = await access.enter(this, 'me', { retainReady: true });
    if (refresh !== this._refresh) return;
    if (!ready) {
      await this.showLimited();
      return;
    }
    await Promise.all([this.loadUnread(), this.loadMoney(), this.loadOverview()]);
    if (refresh === this._refresh && this.data.authStatus !== 'ready') await this.showLimited();
  },
  async showLimited() {
    if (session.reason() !== 'restricted' || !session.personalToken()) return;
    this.setData(Object.assign({}, blank, { authStatus: 'limited' }));
    await this.loadUnread();
  },
  async loadOverview() {
    const epoch = this._epoch;
    this.setData({ overviewError: false });
    const results = await Promise.allSettled([
      api.profile(), articles.getCatalog().promise, api.owned(1, 100), api.favorites(1, 1)
    ]);
    if (epoch !== this._epoch) return;
    const value = (i) => results[i].status === 'fulfilled' ? results[i].value : null;
    const profile = value(0) || this.data.profile;
    const catalog = value(1), owned = value(2), favorites = value(3);
    const major = profile && catalog?.majors?.find((row) => row.id === profile.majorId);
    const stage = profile && ({ ENROLLED: '在校', GRADUATED: '毕业' })[profile.currentStage];
    const counts = Object.assign({}, emptyCounts);
    if (owned && owned.total <= owned.items.length) {
      counts.articles = owned.items.filter((row) => ['PUBLISHED', 'AUTHOR_OFFLINE', 'ADMIN_HIDDEN'].includes(row.state)).length;
      counts.drafts = owned.items.filter((row) => row.state === 'DRAFT').length;
    }
    if (favorites) counts.favorites = favorites.total;
    const nickname = Array.from(String(profile?.nickname || '').trim() || '城');
    const profileSummary = profile ? [
      major?.name || (!profile.majorId ? '未填写专业' : ''),
      stage || '阶段未设置'
    ].filter(Boolean).join(' · ') : '';
    this.setData({
      profile,
      profileInitial: nickname[0], profileSummary, longNickname: nickname.length > 12,
      counts, overviewError: results.some((row) => row.status === 'rejected')
    });
  },
  async loadMoney() {
    const epoch = this._epoch;
    const rewardNeedsCheck = !!(operation.read('reward:login') || operation.read('reward:reading'));
    const pendingHint = rewardNeedsCheck ? '有领取结果待核对' : '';
    this.setData({ rewardHint: pendingHint, rewardNeedsCheck, rewardUnavailable: false, walletUnavailable: false });
    await Promise.all([
      api.wallet().then((wallet) => {
        if (epoch === this._epoch) this.setData({ wallet, walletUnavailable: false });
      }, () => {
        if (epoch === this._epoch) this.setData({ wallet: null, walletUnavailable: true });
      }),
      api.rewards().then((rewards) => {
        if (epoch !== this._epoch) return;
        const { login, reading } = rewards || {};
        const loginReady = login?.eligible === true && login.claimed !== true;
        const readingReady = reading?.eligible === true && reading.claimed !== true;
        const rewardHint = loginReady && readingReady ? '登录和阅读奖励可领取'
          : loginReady ? '登录奖励可领取' : readingReady ? '阅读奖励可领取' : '';
        this.setData({ rewardHint: pendingHint || rewardHint, rewardUnavailable: false });
      }, () => {
        if (epoch === this._epoch) this.setData({ rewardHint: pendingHint, rewardUnavailable: true });
      })
    ]);
  },
  async loadUnread() {
    const epoch = this._epoch;
    const request = this._unreadRequest = (this._unreadRequest || 0) + 1;
    this.setData({ notificationLoading: true });
    try {
      const { items, unreadCount } = await api.call('/me/notifications', 'GET', { page: 1, size: 1 });
      if (epoch === this._epoch && request === this._unreadRequest) {
        const latestUnread = items.find((item) => !item.readAt);
        this.setData({ unreadCount, notificationPreview: unreadCount > 0 ? latestUnread?.message || '' : '', notificationError: false });
      }
    } catch (_) {
      if (epoch === this._epoch && request === this._unreadRequest) this.setData({ unreadCount: null, notificationPreview: '', notificationError: true });
    } finally {
      if (epoch === this._epoch && request === this._unreadRequest) this.setData({ notificationLoading: false });
    }
  },
  retryNotifications() {
    if (!this.data.notificationLoading && (this.data.authStatus === 'ready' || this.data.authStatus === 'limited')) return this.loadUnread();
  },
  onPullDownRefresh() { return this.onShow().finally(() => wx.stopPullDownRefresh()); },
  onUnload() { this._refresh = (this._refresh || 0) + 1; access.leave(this); },
  login: access.login, discover: access.discover,
  openIdentity() {
    if (this.data.authStatus === 'limited') this.certification();
    else if (this.data.authStatus === 'ready') this.profile();
  },
  profile() { wx.navigateTo({ url: '/pages/profile/profile' }); },
  wallet() { wx.navigateTo({ url: '/pages/wallet/wallet' }); },
  rewards() { wx.navigateTo({ url: '/pages/wallet/wallet?section=rewards' }); },
  workspace(e) {
    const filter = e.currentTarget.dataset.filter;
    const global = getApp().globalData;
    global.workspaceFilter = filter;
    wx.switchTab({ url: '/pages/workspace/workspace', fail: () => {
      if (global.workspaceFilter === filter) delete global.workspaceFilter;
      wx.showToast({ title: '暂时无法打开创作，请重试', icon: 'none' });
    } });
  },
  favorites() { wx.switchTab({ url: '/pages/favorites/favorites' }); },
  feedback() { wx.navigateTo({ url: '/pages/feedback/feedback' }); },
  notifications() { wx.navigateTo({ url: '/pages/notifications/notifications' }); },
  certification() { wx.navigateTo({ url: '/pages/certification/certification' }); },
  appeals() { wx.navigateTo({ url: '/pages/appeals/appeals' }); },
  settings() { wx.navigateTo({ url: '/pages/settings/settings' }); }
});
