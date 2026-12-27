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
  claiming: '', claimError: '', notice: '',
  reasons: { login: '', loginShort: '', reading: '', readingShort: '' }
};
const loadArea = {
  balance: () => api.wallet(),
  rewards: () => api.rewards(),
  ledger: (page, snapshot) => api.ledger(page, snapshot)
};
const pendingField = (kind) => kind === 'login' ? 'pendingLogin' : 'pendingReading';
const durationText = (seconds) => {
  const total = Number(seconds) || 0;
  const minutes = total / 60;
  return Number.isInteger(minutes) && minutes > 0 ? minutes + ' 分钟' : total + ' 秒';
};
const remainingText = (seconds) => {
  const total = Math.max(0, Math.ceil(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes && rest) return minutes + ' 分 ' + rest + ' 秒';
  return minutes ? minutes + ' 分钟' : rest + ' 秒';
};
const emptyReasons = () => ({ login: '', loginShort: '', reading: '', readingShort: '' });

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
          this.setData({ rewards: { ...result, duration: durationText(result.rules.readingSeconds) } });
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
    } else {
      const now = Date.now() + (this.offset || 0);
      const nearest = rewards.readingSessions.reduce((earliest, row) =>
        !earliest || Date.parse(row.claimableAt) < Date.parse(earliest.claimableAt) ? row : earliest, null);
      const seconds = nearest ? Math.max(0, Math.ceil((Date.parse(nearest.claimableAt) - now) / 1000)) : null;
      const ready = seconds === 0 ? nearest : null;
      if (seconds !== this.data.readingSeconds || ready?.sessionId !== this.data.readySession?.sessionId) {
        this.setData({ readingSeconds: seconds, readySession: ready });
      }
    }
    this.syncReasons();
  },

  daySecondsLeft(rewards) {
    if (!rewards.businessDate || !/^\d{4}-\d{2}-\d{2}$/.test(rewards.businessDate)) return null;
    const end = Date.parse(rewards.businessDate + 'T00:00:00+08:00') + 86400000;
    if (!Number.isFinite(end)) return null;
    return Math.floor((end - (Date.now() + (this.offset || 0))) / 1000);
  },

  syncReasons() {
    const rewards = this.data.rewards;
    const next = emptyReasons();
    if (rewards) {
      const required = Number(rewards.rules && rewards.rules.readingSeconds) || 0;
      const duration = rewards.duration || durationText(required);
      const dayLeft = this.daySecondsLeft(rewards);
      const login = rewards.login || {};
      const reading = rewards.reading || {};
      const claimedText = '今天已领取，明天 0 点后可再领';
      const expired = '今天剩余时间不够读满 ' + duration + '，明天再来领取';
      if (this.data.pendingLogin) next.login = '';
      else if (login.claimed) next.login = claimedText;
      else if (!login.eligible) {
        next.login = '登录状态已失效，重新登录后即可领取';
        next.loginShort = '需重新登录';
      }
      if (this.data.pendingReading) next.reading = '';
      else if (reading.claimed) next.reading = claimedText;
      else if (!this.data.readySession) {
        const seconds = this.data.readingSeconds;
        const sessions = rewards.readingSessions || [];
        if (seconds > 0 && dayLeft !== null && seconds > dayLeft) {
          next.reading = expired;
          next.readingShort = '明天再来';
        } else if (seconds > 0) {
          next.reading = '继续阅读即可领取';
          next.readingShort = '还差 ' + remainingText(seconds);
        } else if (dayLeft !== null && dayLeft < required) {
          next.reading = expired;
          next.readingShort = '明天再来';
        } else if (!sessions.length) {
          next.reading = '今天还没有开始阅读，先读满 ' + duration;
          next.readingShort = '还没开始读';
        } else {
          next.reading = '今天的阅读时长还不够，读满 ' + duration + '即可领取';
          next.readingShort = '未读满';
        }
      }
    }
    const previous = this.data.reasons;
    if (!previous || Object.keys(next).some((key) => previous[key] !== next[key])) this.setData({ reasons: next });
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
      this.syncReasons();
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
