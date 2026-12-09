const api = require('../../services/member');
const access = require('../../utils/member-page');
const local = require('../../utils/operation');
const { formatDateTime } = require('../../utils/format');

const areaNames = ['balance', 'rewards', 'ledger'];
const initialAreas = Object.fromEntries(areaNames.map((name) => [name, { loading: false, loaded: false, error: '' }]));
const settledFailures = ['REWARD_ALREADY_CLAIMED', 'READING_DAY_EXPIRED', 'LOGIN_REQUIRED_TODAY', 'READING_NOT_READY'];
const blank = {
  wallet: null, rewards: null, ledger: [], page: 0, total: 0, snapshot: null, areas: initialAreas,
  readingSeconds: null, readySession: null, pendingLogin: null, pendingReading: null,
  claiming: '', claimError: '', notice: ''
};
const loadArea = {
  balance: () => api.wallet(),
  rewards: () => api.rewards(),
  ledger: (page, snapshot) => api.ledger(page, snapshot)
};
const pendingField = (kind) => kind === 'login' ? 'pendingLogin' : 'pendingReading';

Page({
  data: Object.assign({ authStatus: 'checking', error: '', rewardsFirst: false }, blank),
  onLoad(options = {}) {
    this._requests = {};
    this.setData({ rewardsFirst: options.section === 'rewards' });
    access.attach(this, blank, () => this.stopClock());
  },
  async onShow() {
    const visit = this._visit = (this._visit || 0) + 1;
    this.stopClock();
    if (!await access.enter(this, null, { retainReady: true }) || visit !== this._visit) return;
    this.setData({
      pendingLogin: local.read('reward:login'), pendingReading: local.read('reward:reading'),
      claiming: ''
    });
    const epoch = this._epoch;
    await this.load();
    if (visit === this._visit && epoch === this._epoch) {
      this.timer = setInterval(() => this.tick(), 1000);
    }
  },
  onHide() { this._visit = (this._visit || 0) + 1; this.stopClock(); },
  onUnload() { this.onHide(); access.leave(this); },
  stopClock() { clearInterval(this.timer); this.timer = null; },
  login: access.login,
  load(replace = false) {
    return Promise.all(areaNames.map((area) => this.loadPanel(area, false, replace)));
  },
  onPullDownRefresh() { return this.load().finally(() => wx.stopPullDownRefresh()); },
  retry(e) {
    const area = e.currentTarget.dataset.area;
    if (areaNames.includes(area)) return this.loadPanel(area, this.data.areas[area].retryAppend === true);
  },
  more() { return this.loadPanel('ledger', true); },

  async loadPanel(area, append = false, replace = false) {
    if (this.data.authStatus !== 'ready' || (append && this.data.ledger.length >= this.data.total)) return;
    const epoch = this._epoch;
    const previous = this._requests[area];
    if (!replace && previous?.epoch === epoch) return previous.done;
    const request = { epoch };
    this._requests[area] = request;
    const isCurrent = () => epoch === this._epoch && this._requests[area] === request;
    const path = 'areas.' + area;
    this.setData({ [path]: { ...this.data.areas[area], loading: true, error: '' } });
    request.done = (async () => {
      try {
        const result = await loadArea[area](append ? this.data.page + 1 : 1, append ? this.data.snapshot : null);
        if (!isCurrent()) return;
        if (area === 'balance') this.setData({ wallet: result });
        if (area === 'rewards') {
          this.offset = Date.parse(result.serverTime) - Date.now();
          const minutes = result.rules.readingSeconds / 60;
          const duration = Number.isInteger(minutes) ? minutes + ' 分钟' : result.rules.readingSeconds + ' 秒';
          this.setData({ rewards: { ...result, duration } });
          this.tick();
        }
        if (area === 'ledger') {
          const rows = result.items.map((item) => ({ ...item, occurredText: formatDateTime(item.occurredAt) }));
          this.setData({
            ledger: append ? this.data.ledger.concat(rows) : rows,
            snapshot: result.snapshot, total: result.total, page: result.page
          });
        }
        this.setData({ [path]: { loading: false, loaded: true, error: '' } });
      } catch (error) {
        if (isCurrent()) this.setData({ [path]: { ...this.data.areas[area], loading: false, error: access.errorText(error), retryAppend: append } });
      } finally {
        if (this._requests[area] === request) delete this._requests[area];
      }
    })();
    return request.done;
  },

  tick() {
    const rewards = this.data.rewards;
    if (!rewards) return;
    if (rewards.reading.claimed) {
      if (this.data.readySession || this.data.readingSeconds !== null) this.setData({ readingSeconds: null, readySession: null });
      return;
    }
    const now = Date.now() + (this.offset || 0);
    const nearest = rewards.readingSessions.reduce((earliest, row) =>
      !earliest || Date.parse(row.claimableAt) < Date.parse(earliest.claimableAt) ? row : earliest, null);
    const seconds = nearest ? Math.max(0, Math.ceil((Date.parse(nearest.claimableAt) - now) / 1000)) : null;
    const ready = seconds === 0 ? nearest : null;
    if (seconds !== this.data.readingSeconds || ready?.sessionId !== this.data.readySession?.sessionId) {
      this.setData({ readingSeconds: seconds, readySession: ready });
    }
  },

  async claim(e) {
    const kind = e.currentTarget.dataset.kind;
    if (this.data.authStatus !== 'ready' || this.data.claiming || !['login', 'reading'].includes(kind)) return;
    const field = pendingField(kind);
    let operation = this.data[field];
    const recovering = !!operation;
    if (!operation) {
      const rewards = this.data.rewards;
      if (!rewards || this.data.areas.rewards.error || this.data.areas.rewards.loading ||
          rewards[kind].claimed || (kind === 'login' ? !rewards.login.eligible : !this.data.readySession)) return;
      operation = { requestId: local.uuid(), sessionId: kind === 'reading' ? this.data.readySession.sessionId : null };
      try { local.write('reward:' + kind, operation); }
      catch (_) {
        this.setData({ claimError: '无法保存领取请求，请稍后重试' });
        return;
      }
      this.setData({ [field]: operation });
    }
    const epoch = this._epoch;
    this.setData({ claiming: kind, claimError: '', notice: '' });
    try {
      const receipt = await (kind === 'login' ? api.claimLogin(operation.requestId) : api.claimReading(operation.sessionId, operation.requestId));
      if (epoch !== this._epoch) return;
      local.remove('reward:' + kind);
      const patch = { [field]: null, notice: '已确认领取 ' + receipt.delta + ' 币' };
      const rewards = this.data.rewards;
      if (rewards && receipt.businessDate === rewards.businessDate) {
        patch['rewards.' + kind] = { eligible: false, claimed: true };
        if (kind === 'reading') {
          patch.readySession = null;
          patch.readingSeconds = null;
        }
      }
      if (!recovering && this.data.wallet && Number.isFinite(receipt.balanceAfter)) {
        patch['wallet.balance'] = receipt.balanceAfter;
      }
      this.setData(patch);
    } catch (error) {
      if (epoch === this._epoch) {
        this.setData({ claimError: access.errorText(error) });
        if (settledFailures.includes(error.code)) {
          local.remove('reward:' + kind);
          this.setData({ [field]: null });
        }
      }
    } finally {
      if (epoch === this._epoch) {
        const refresh = this.load(true);
        this.setData({ claiming: '' });
        await refresh;
      }
    }
  }
});
