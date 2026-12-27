const account = require('../../services/account');
const session = require('../../services/session');
const check = require('../../utils/validation');
const { errorText } = require('../../utils/member-page');
const tabs = ['/pages/discover/discover', '/pages/favorites/favorites', '/pages/workspace/workspace', '/pages/me/me'];
const returns = tabs.concat(['/pages/editor/editor', '/pages/profile/profile', '/pages/wallet/wallet', '/pages/article-detail/article-detail', '/pages/comments/comments', '/pages/author/author', '/pages/feedback-form/feedback-form', '/pages/feedback/feedback', '/pages/appeals/appeals', '/pages/settings/settings', '/pages/notifications/notifications', '/pages/certification/certification']);
const ROLE_OPTIONS = [
  { label: 'stu.hzcu.edu.cn（学生）', value: 'student', roleLabel: '学生', domain: 'stu.hzcu.edu.cn' },
  { label: 'hzcu.edu.cn（教师）', value: 'teacher', roleLabel: '教师', domain: 'hzcu.edu.cn' },
];
function roleState(index) {
  const chosen = ROLE_OPTIONS[index] || ROLE_OPTIONS[0];
  return { role: chosen.value, roleLabel: chosen.roleLabel, domain: chosen.domain, roleIndex: ROLE_OPTIONS.indexOf(chosen) };
}
Page({
  data: { mode: 'login', title: '登录城院帮', email: '', mailbox: '', role: 'student', roleLabel: '学生', domain: 'stu.hzcu.edu.cn', roleIndex: 0, roleOptions: ROLE_OPTIONS, password: '', confirmation: '', code: '', challenge: null, wait: 0, expired: false, busy: false, sending: false, error: '', errors: {}, notice: '', focusField: '', showPassword: false, emblemSpin: false },
  onLoad(options) { this.challenges = {}; try { this.returnTo = options.returnTo ? decodeURIComponent(options.returnTo) : '/pages/me/me'; } catch (_) { this.returnTo = '/pages/me/me'; } this.changeMode(options.mode || 'login'); this.offSession = session.subscribe(({ reason }) => { if (reason === 'logout') { this.challenges = {}; this.setData(Object.assign({ email: '', mailbox: '', password: '', confirmation: '', code: '', challenge: null }, roleState(0))); this.syncChallenge(); } }); },
  onShow() { this.tick(); clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 1000); },
  onHide() { clearInterval(this.timer); this.setData({ password: '', confirmation: '', code: '', focusField: '', showPassword: false }); },
  onUnload() { this.destroyed = true; clearInterval(this.timer); clearTimeout(this.spinTimer); if (this.offSession) this.offSession(); this.challenges = {}; },
  tick() { const challenge = this.data.challenge; this.setData({ wait: challenge ? Math.max(0, Math.ceil((Date.parse(challenge.resendAt) - Date.now()) / 1000)) : 0, expired: !!challenge && Date.parse(challenge.expiresAt) <= Date.now() }); },
  changeMode(mode) { const chosen = ['login', 'register', 'reset'].includes(mode) ? mode : 'login'; this.setData({ mode: chosen, title: chosen === 'login' ? '登录城院帮' : chosen === 'register' ? '校园邮箱注册' : '找回密码', password: '', confirmation: '', code: '', error: '', errors: {}, notice: '', challenge: null, focusField: '', showPassword: false }); wx.setNavigationBarTitle({ title: this.data.title }); this.syncChallenge(); },
  switchMode(e) { if (!this.data.busy && !this.data.sending) this.changeMode(e.currentTarget.dataset.mode); },
  spinEmblem() { if (this.data.emblemSpin) return; this.setData({ emblemSpin: true }); clearTimeout(this.spinTimer); this.spinTimer = setTimeout(() => { if (!this.destroyed) this.setData({ emblemSpin: false }); }, 950); },
  onFieldFocus(e) { const field = e.currentTarget.dataset.field; if (field) this.setData({ focusField: field }); },
  onFieldBlur(e) { if (this.data.focusField === e.currentTarget.dataset.field) this.setData({ focusField: '' }); },
  togglePassword() { this.setData({ showPassword: !this.data.showPassword }); },
  composeEmail(mailbox, domain) { const local = String(mailbox == null ? '' : mailbox).trim().toLowerCase(); return local && local.indexOf('@') < 0 ? local + '@' + (domain || this.data.domain) : ''; },
  emailPrompt() { return this.data.role === 'teacher' ? '请输入有效的教师校园邮箱（如 name@hzcu.edu.cn）' : '请输入有效的学生校园邮箱（如 name@stu.hzcu.edu.cn）'; },
  changeRole(e) {
    if (this.data.busy || this.data.sending) return;
    const index = Number(e.detail.value);
    const next = roleState(Number.isFinite(index) ? index : 0);
    const email = this.composeEmail(this.data.mailbox, next.domain);
    this.setData(Object.assign({ error: '', errors: {}, notice: '' }, next, { email }));
    this.syncChallenge();
  },
  input(e) {
    const field = e.currentTarget.dataset.field;
    if (!['mailbox', 'password', 'confirmation', 'code'].includes(field)) return;
    if (field === 'mailbox') {
      let mailbox = String(e.detail.value == null ? '' : e.detail.value);
      let role = {};
      const at = mailbox.indexOf('@');
      if (at > 0) {
        const domain = mailbox.slice(at + 1).trim().toLowerCase();
        const index = ROLE_OPTIONS.findIndex((option) => option.domain === domain);
        if (index >= 0) { mailbox = mailbox.slice(0, at); role = roleState(index); }
      }
      const email = this.composeEmail(mailbox, role.domain || this.data.domain);
      this.setData(Object.assign({ mailbox, email, errors: {}, error: '' }, role));
      this.syncChallenge();
      return;
    }
    this.setData({ [field]: e.detail.value, errors: {}, error: '' });
  },
  syncChallenge() { const key = `${this.data.mode}:${check.email(this.data.email)}`; this.setData({ challenge: this.challenges && this.challenges[key] || null }); this.tick(); },
  async sendCode() {
    if (this.data.sending || this.data.busy || this.data.wait) return;
    const email = check.email(this.data.email); if (!email) { this.setData({ errors: { email: this.emailPrompt() } }); return; }
    const mode = this.data.mode; this.setData({ sending: true, error: '', notice: '' });
    try { const result = await account.sendCode(mode, email); if (this.destroyed) return; this.challenges[`${mode}:${email}`] = result;
      if (mode === this.data.mode && email === check.email(this.data.email)) { this.setData({ challenge: result, notice: `${mode === 'register' ? '请查看校园邮箱的收件箱和垃圾邮件。' : '如果该邮箱可用于重置密码，你将收到验证码。'}\n有效期至 ${new Date(result.expiresAt).toLocaleTimeString()}。` }); this.tick(); }
    } catch (error) {
      if (this.destroyed) return;
      const message = error.code === 'REQUEST_TIMEOUT'
        ? '获取验证码超时，请稍等后重试。如已收到邮件，以重新获取的验证码为准。'
        : errorText(error);
      const supportCode = !error.status && error.code ? '（' + error.code + '）' : '';
      this.setData({ error: message + supportCode });
    } finally {
      if (!this.destroyed) this.setData({ sending: false });
    }
  },
  async submit() {
    if (this.data.busy || this.data.sending) return;
    const { mode, password, confirmation, code, challenge } = this.data;
    const email = check.email(this.data.email); const errors = {};
    if (!email) errors.email = this.emailPrompt();
    if (!check.password(password)) errors.password = '密码须为 8–64 个字符，UTF-8 不超过 72 字节';
    if (mode !== 'login') { if (password !== confirmation) errors.confirmation = '两次密码输入不一致'; if (!challenge || this.data.expired) errors.code = '请先获取当前有效的邮箱验证码'; else if (!/^\d{6}$/.test(code)) errors.code = '请输入 6 位数字验证码'; }
    this.setData({ errors, error: '', notice: '' }); if (Object.keys(errors).length) return;
    this.setData({ busy: true });
    try {
      if (mode === 'login') { const result = await account.login(email, password); if (!this.destroyed) this.finish(!!(result && result.limited)); }
      else { await account.complete(mode, { email, password, challengeId: challenge.challengeId, code }); if (this.destroyed) return; delete this.challenges[`${mode}:${email}`]; if (mode === 'reset') session.clear('password-reset'); this.changeMode('login'); this.setData({ email, mailbox: email.split('@')[0], notice: mode === 'register' ? '注册成功，校园邮箱已验证。请使用刚设置的密码登录。' : '密码已更新，所有旧会话已失效。请重新登录。' }); }
    } catch (error) { if (!this.destroyed) this.setData({ error: errorText(error), password: '', confirmation: '', code: '' }); } finally { if (!this.destroyed) this.setData({ busy: false }); }
  },
  finish(limited) {
    this.setData({ email: '', mailbox: '', password: '', confirmation: '', code: '' });
    let destination = this.returnTo; const route = destination.split('?')[0]; if (!returns.includes(route)) destination = '/pages/me/me';
    if (limited && !['/pages/notifications/notifications', '/pages/certification/certification'].includes(route)) {
      wx.redirectTo({ url: '/pages/certification/certification' });
      return;
    }
    if (tabs.includes(destination)) { wx.switchTab({ url: destination }); return; }
    const pages = getCurrentPages(); if (pages.length > 1 && `/${pages[pages.length - 2].route}` === route) wx.navigateBack(); else wx.redirectTo({ url: destination });
  },
  browse() { wx.switchTab({ url: '/pages/discover/discover' }); }
});