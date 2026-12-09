const access = require('../../utils/member-page');
const session = require('../../services/session');

Page({
  data: { notice: null, authStatus: 'checking', reading: false, opening: false, readError: '', openError: '' },
  onLoad() {
    access.attach(this, { notice: null, reading: false, opening: false, readError: '', openError: '' });
    if (!access.enterPersonal(this)) return;

    const channel = this.getOpenerEventChannel();
    if (!channel || typeof channel.on !== 'function') return;
    this._channel = channel;
    const generation = session.version();
    this._readStatus = (status) => {
      const notice = this.data.notice;
      if (!notice || !session.personalToken() || session.version() !== generation) return;
      this.setData({
        notice: status.readAt ? Object.assign({}, notice, { readAt: status.readAt }) : notice,
        reading: false, readError: status.error || ''
      });
    };
    this._details = (notice) => {
      if (!session.personalToken() || session.version() !== generation || this.data.notice) return;
      this.setData({ notice }, () => this.read());
    };
    channel.on('notificationReadStatus', this._readStatus);
    channel.on('notificationDetails', this._details);
  },
  onUnload() {
    if (this._channel) {
      this._channel.off('notificationDetails', this._details);
      this._channel.off('notificationReadStatus', this._readStatus);
      this._channel = null;
    }
    access.leave(this);
  },
  read() {
    const { notice, reading } = this.data;
    if (!notice || notice.readAt || reading || !this._channel || !session.personalToken()) return;
    this.setData({ reading: true, readError: '' });
    this._channel.emit('markNotificationRead');
  },
  open() {
    const { notice, opening } = this.data;
    if (!notice || !notice.url || !notice.action || opening || !session.personalToken()) return;
    const epoch = this._epoch;
    this.setData({ opening: true, openError: '' });
    wx.navigateTo({
      url: notice.url,
      fail: () => { if (epoch === this._epoch) this.setData({ openError: '暂时无法打开相关内容，请重试。' }); },
      complete: () => { if (epoch === this._epoch) this.setData({ opening: false }); }
    });
  },
  back() {
    wx.navigateBack({ fail: () => wx.redirectTo({ url: '/pages/notifications/notifications' }) });
  }
});
