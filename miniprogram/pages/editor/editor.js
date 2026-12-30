const api = require('../../services/member');
const media = require('../../services/media');
const access = require('../../utils/member-page');
const local = require('../../utils/operation');
const content = require('../../utils/editor-content');
const { bytes } = require('../../utils/validation');
const config = require('../../config/env');
const sourceTypes = [null, 'FIRST_HAND', 'CURATED'];
const tagFields = [
  { name: 'jobs', field: 'jobIds', kind: 'JOB', label: '目标岗位', hint: '请至少选择一个目标岗位' },
  { name: 'majors', field: 'majorIds', kind: 'MAJOR', label: '文章适用专业', hint: '请至少选择一个适用专业' },
  { name: 'companies', field: 'companyIds', kind: 'COMPANY', label: '公司', optional: true },
  { name: 'topics', field: 'topicIds', kind: 'TOPIC', label: '主题', optional: true }
];
const stateNames = { DRAFT: '草稿', PUBLISHED: '已发布', AUTHOR_OFFLINE: '作者已下架', ADMIN_HIDDEN: '管理员已隐藏', DELETED: '已删除' };
const blank = { form: null, revision: 0, articleState: '', stateText: '', readOnly: false, complexSource: false, uploads: [], uploading: false, recovery: null, conflict: null, pendingPublish: null, reconciled: null, preview: false, blocks: [], blockSupported: true, dirty: false, saving: false, confirmingPublish: false, tagGroups: [], sourceIndex: 0, tocDrawerVisible: false, hasBackup: false, publishRestricted: false, prompts: null, promptsError: '', loadingPrompts: false, detailsOpen: false, publishIssues: [], invalidFields: {}, shakeClass: 'shake-a' };
Object.assign(blank, { checkingPublish: false, moreDetailsOpen: false, publicationTags: '', localSaved: false, cloudSaved: false, showAllDifferences: false, keyboardVisible: false, publishReceipt: null, customTagDrafts: {}, tagBusy: {}, tagErrors: {}, tagExpanded: {} });
Page({
  data: Object.assign({ authStatus: 'checking', articleId: 0, busy: false, cloudSaved: false, error: '', notice: '', catalog: null, tagGroups: [], assetBaseUrl: config.apiBaseUrl, webHandoff: !!config.webBaseUrl, tocDrawerVisible: false, sourceNames: ['请选择来源', '亲历分享', '资料整理'], sourceIndex: 0, hintsVisible: false, orderVisible: false }, blank),
  onLoad(options) {
    const articleId = Number(options.id); this.setData({ articleId });
    access.attach(this, blank, (reason) => { if (reason && reason !== 'logout') this.checkpoint(); this.saved = null; this.syncLeaveAlert(false); });
  },
  async onShow() {
    if ((this._choosingMedia || this.data.busy || this.data.confirmingPublish) && this.data.authStatus === 'ready') return;
    if (!Number.isSafeInteger(this.data.articleId) || this.data.articleId <= 0) { this.setData({ authStatus: 'error', error: '草稿编号无效，请返回创作页' }); return; }
    if (!await access.enter(this)) return;
    if (!this.data.form) await this.load();
    this.syncNavigationTitle();
  },
  onHide() { this.checkpoint(); if (this.data.keyboardVisible) this.setData({ keyboardVisible: false }); },
  onUnload() { this.checkpoint(); access.leave(this); }, login: access.login,
  onPageScroll({ scrollTop }) {
    if (this.data.detailsOpen || this.data.checkingPublish || this.data.publishReceipt || this.data.conflict || this.data.pendingPublish) return;
    if (this.data.preview) this._readingScroll = scrollTop;
    else this._writingScroll = scrollTop;
  },
  syncNavigationTitle() {
    const { publishReceipt, pendingPublish, detailsOpen } = this.data;
    const title = publishReceipt ? '发布结果' : pendingPublish ? '核对发布' : detailsOpen ? '发布文章' : '编辑经验';
    if (this._navigationTitle === title) return;
    this._navigationTitle = title;
    wx.setNavigationBarTitle({ title });
  },
  keyboard({ detail }) {
    const keyboardVisible = detail.height > 0;
    if (keyboardVisible !== this.data.keyboardVisible) this.setData({ keyboardVisible });
  },
  checkpoint() {
    if (!this.data.form || !this._ownerId || this.data.recovery || !this.hasUnsavedChanges()) return false;
    try {
      local.write(`draft:${this.data.articleId}`, { form: this.data.form, baseRevision: this.data.revision, uploads: this.data.uploads, pendingPublish: this.data.pendingPublish, dirty: this.data.dirty, savedAt: new Date().toISOString() }, this._ownerId);
      if (!this.data.localSaved) this.setData({ localSaved: true });
      return true;
    } catch (_) {
      this.setData({ localSaved: false, notice: '本机副本存储失败，请保持当前页面并先复制正文。' });
      return false;
    }
  },
  hasUnsavedChanges() { return this.data.dirty || !!this.data.pendingPublish || this.data.uploads.some((file) => file.state !== 'done'); },
  syncLeaveAlert(active = this.hasUnsavedChanges()) {
    if (this._leaveAlert === active) return;
    this._leaveAlert = active;
    if (active && wx.enableAlertBeforeUnload) wx.enableAlertBeforeUnload({ message: '草稿还有未保存或待确认的内容。离开前可先保存草稿。' });
    if (!active && wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
  },
  async load() {
    const epoch = this._epoch; this.setData({ busy: true, error: '' });
    try {
      const result = await Promise.all([api.draft(this.data.articleId), api.call('/catalog'), api.profile()]);
      if (epoch !== this._epoch) return;
      const draft = result[0];
      const catalog = result[1];
      const profile = result[2];
      this.setData({ catalog }); this.applyDraft(draft);
      const recovery = local.read(`draft:${this.data.articleId}`); this.setData({ hasBackup: !!local.read(`backup:${this.data.articleId}`) }); if (recovery && (JSON.stringify(recovery.form) !== this.saved || recovery.pendingPublish || (recovery.uploads || []).some((f) => f.state !== 'done'))) this.setData({ recovery });
      else if (draft.revision === 0 && !this.data.form.majorIds.length && profile.majorId && catalog.majors.some((m) => m.id === profile.majorId)) this.updateForm(Object.assign({}, this.data.form, { majorIds: [profile.majorId] }));
    } catch (error) { if (epoch === this._epoch) this.setData({ error: access.errorText(error) }); } finally { if (epoch === this._epoch) this.setData({ busy: false }); }
  },
  applyDraft(draft) { const form = content.formFromDraft(draft); const complexSource = content.blocks(form.body) === null; this.saved = JSON.stringify(form); this.setData({ revision: draft.revision, articleState: draft.state, stateText: stateNames[draft.state] || '状态待核对', complexSource, preview: complexSource || this.data.preview, readOnly: complexSource || draft.state === 'ADMIN_HIDDEN' || draft.state === 'DELETED', dirty: false, cloudSaved: false, localSaved: false, customTagDrafts: {}, tagBusy: {}, tagErrors: {}, tagExpanded: {} }); this.updateForm(form, false); },
  buildTagGroups(form, invalidFields = this.data.invalidFields) {
    if (!this.data.catalog || !form) return [];
    const drafts = this.data.customTagDrafts || {};
    const busy = this.data.tagBusy || {};
    const errors = this.data.tagErrors || {};
    const expanded = this.data.tagExpanded || {};
    return tagFields.map(({ name, field, kind, label, hint, optional = false }) => {
      const draft = drafts[field] || '';
      const query = draft.trim().toLowerCase();
      const all = this.data.catalog[name] || [];
      const selected = form[field] || [];
      const chosen = selected.map((id) => all.find((tag) => tag.id === id) || { id, name: '已停用标签 ' + id });
      const available = all.filter((tag) => !selected.includes(tag.id));
      const matches = query ? available.filter((tag) => tag.name.toLowerCase().includes(query)) : available;
      const isExpanded = !!expanded[field];
      const exact = !!query && all.some((tag) => tag.name.toLowerCase() === query);
      return {
        name, field, kind, label, hint, optional,
        invalid: !!invalidFields[`draft-tags-${field}`],
        draft, busy: !!busy[field], error: errors[field] || '',
        chosen,
        suggestions: isExpanded ? matches : matches.slice(0, 4),
        suggestionCount: matches.length,
        expanded: isExpanded,
        hasQuery: !!query,
        exact,
        actionLabel: busy[field] ? '添加中…' : query && !exact ? '＋ 创建' : '＋ 添加',
        canCreate: !!query && !exact
      };
    });
  },
  refreshTagGroups() {
    if (!this.data.catalog || !this.data.form) return;
    this.setData({ tagGroups: this.buildTagGroups(this.data.form, this.data.invalidFields) });
  },
  updateForm(form, dirty = true) {
    // 发布信息步骤里实时刷新缺项：补齐一项就少一项，标红也随之摘掉；没点过发布的字段不会突然变红。
    let invalidFields = this.data.invalidFields;
    let issues = this.data.publishIssues;
    if (this.data.detailsOpen) {
      issues = this.publishIssues(form);
      if (Object.keys(invalidFields).length) {
        const still = {};
        for (const issue of issues) still[issue.target] = true;
        invalidFields = {};
        for (const target of Object.keys(this.data.invalidFields)) if (still[target]) invalidFields[target] = true;
      }
    }
    const groups = this.buildTagGroups(form, invalidFields);
    const blocks = content.blocks(form.body);
    const next = { form, tagGroups: groups, dirty: dirty && JSON.stringify(form) !== this.saved, blocks: blocks || [], blockSupported: !!blocks, sourceIndex: Math.max(0, sourceTypes.indexOf(form.sourceType)) };
    if (this.data.detailsOpen) { next.publishIssues = issues; next.invalidFields = invalidFields; }
    this.setData(next);
    if (dirty) {
      if (this.hasUnsavedChanges()) this.checkpoint();
      else if (this._ownerId) {
        local.remove(`draft:${this.data.articleId}`, this._ownerId);
        if (this.data.localSaved) this.setData({ localSaved: false });
      }
    }
    this.syncLeaveAlert();
  },
  // 发布前的缺项清单：字段缺项 + 尚未上传成功的图片。
  publishIssues(form = this.data.form) {
    const issues = content.publishChecklist(form);
    if (this.data.uploads.some((file) => file.state !== 'done')) issues.push({ target: 'draft-images', label: '重试或移除尚未上传成功的图片' });
    return issues;
  },
  input(e) {
    if (!this.editable()) return;
    const field = e.currentTarget.dataset.field;
    if (!['title', 'summary', 'body', 'experienceStage', 'sourceNote'].includes(field)) return;
    if (field === 'body') this.rememberBodyCursor(e);
    this.updateForm(Object.assign({}, this.data.form, { [field]: e.detail.value }));
  },
  rememberBodyCursor({ detail }) {
    this._bodyCursor = Number.isInteger(detail.cursor) && detail.cursor >= 0 ? detail.cursor : undefined;
  },
  editable() { return this.data.authStatus === 'ready' && !!this.data.form && !this.data.readOnly && !this.data.busy && !this.data.conflict && !this.data.pendingPublish && !this.data.recovery && !this.data.publishReceipt && !Object.values(this.data.tagBusy || {}).some(Boolean); },
  customTagInput(e) {
    if (!this.editable()) return;
    const field = e.currentTarget.dataset.field;
    if (!tagFields.some((item) => item.field === field)) return;
    const value = e.detail.value || '';
    const errors = Object.assign({}, this.data.tagErrors); delete errors[field];
    const expanded = Object.assign({}, this.data.tagExpanded); delete expanded[field];
    this.setData({ customTagDrafts: Object.assign({}, this.data.customTagDrafts, { [field]: value }), tagErrors: errors, tagExpanded: expanded });
    this.refreshTagGroups();
  },
  async submitCustomTag(e) {
    const field = e.currentTarget.dataset.field;
    const fieldDef = tagFields.find((item) => item.field === field);
    if (!fieldDef || !this.editable()) return;
    const name = ((this.data.customTagDrafts || {})[field] || '').trim();
    const showError = (text) => {
      const nextErrors = Object.assign({}, this.data.tagErrors, { [field]: text });
      this.setData({ tagErrors: nextErrors });
      this.refreshTagGroups();
    };
    if (!name) { showError('请输入标签名称'); return; }
    if (Array.from(name).length > 30) { showError('标签名称最多 30 个字'); return; }
    if (/[,，、]/.test(name)) { showError('标签名称不能包含逗号或顿号'); return; }
    const catalog = this.data.catalog;
    if (!catalog || !this.data.form) return;
    const existing = (catalog[fieldDef.name] || []).find((tag) => tag.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) {
      const current = this.data.form[field];
      const form = Object.assign({}, this.data.form, { [field]: current.includes(existing.id) ? current : current.concat(existing.id) });
      const nextErrors = Object.assign({}, this.data.tagErrors); delete nextErrors[field];
      const nextExpanded = Object.assign({}, this.data.tagExpanded); delete nextExpanded[field];
      this.setData({ customTagDrafts: Object.assign({}, this.data.customTagDrafts, { [field]: '' }), tagErrors: nextErrors, tagExpanded: nextExpanded });
      this.updateForm(form);
      return;
    }
    const nextErrors = Object.assign({}, this.data.tagErrors); delete nextErrors[field];
    const nextExpanded = Object.assign({}, this.data.tagExpanded); delete nextExpanded[field];
    this.setData({
      tagBusy: Object.assign({}, this.data.tagBusy, { [field]: true }),
      tagErrors: nextErrors,
      tagExpanded: nextExpanded
    });
    this.refreshTagGroups();
    const epoch = this._epoch;
    try {
      const created = await api.call('/me/tags', 'POST', { kind: fieldDef.kind, name });
      if (epoch !== this._epoch) return;
      const currentCatalog = this.data.catalog;
      if (!currentCatalog || !this.data.form) return;
      const items = currentCatalog[fieldDef.name] || [];
      const nextCatalog = Object.assign({}, currentCatalog, { [fieldDef.name]: items.some((tag) => tag.id === created.id) ? items : items.concat(created) });
      const current = this.data.form[field];
      const form = Object.assign({}, this.data.form, { [field]: current.includes(created.id) ? current : current.concat(created.id) });
      const nextBusy = Object.assign({}, this.data.tagBusy, { [field]: false });
      const clearedErrors = Object.assign({}, this.data.tagErrors); delete clearedErrors[field];
      this.setData({
        catalog: nextCatalog,
        customTagDrafts: Object.assign({}, this.data.customTagDrafts, { [field]: '' }),
        tagBusy: nextBusy,
        tagErrors: clearedErrors
      });
      this.updateForm(form);
    } catch (error) {
      if (epoch !== this._epoch) return;
      const message = access.errorText(error);
      const nextBusy = Object.assign({}, this.data.tagBusy, { [field]: false });
      const failedErrors = Object.assign({}, this.data.tagErrors, { [field]: message });
      this.setData({ tagBusy: nextBusy, tagErrors: failedErrors });
      this.refreshTagGroups();
    }
  },
  selectTag(e) {
    if (!this.editable()) return;
    const field = e.currentTarget.dataset.field;
    if (!tagFields.some((item) => item.field === field)) return;
    const id = Number(e.currentTarget.dataset.id);
    const ids = this.data.form[field];
    if (!Number.isSafeInteger(id) || ids.includes(id)) return;
    const drafts = Object.assign({}, this.data.customTagDrafts, { [field]: '' });
    const errors = Object.assign({}, this.data.tagErrors); delete errors[field];
    const expanded = Object.assign({}, this.data.tagExpanded); delete expanded[field];
    this.setData({ customTagDrafts: drafts, tagErrors: errors, tagExpanded: expanded });
    this.updateForm(Object.assign({}, this.data.form, { [field]: ids.concat(id) }));
  },
  removeTag(e) {
    if (!this.editable()) return;
    const field = e.currentTarget.dataset.field;
    if (!tagFields.some((item) => item.field === field)) return;
    const id = Number(e.currentTarget.dataset.id);
    const ids = this.data.form[field];
    if (!ids.includes(id)) return;
    const errors = Object.assign({}, this.data.tagErrors); delete errors[field];
    this.setData({ tagErrors: errors });
    this.updateForm(Object.assign({}, this.data.form, { [field]: ids.filter((n) => n !== id) }));
  },
  toggleTagExpanded(e) {
    if (!this.editable()) return;
    const field = e.currentTarget.dataset.field;
    if (!tagFields.some((item) => item.field === field)) return;
    this.setData({ tagExpanded: Object.assign({}, this.data.tagExpanded, { [field]: !this.data.tagExpanded[field] }) });
    this.refreshTagGroups();
  },
  chooseSource(e) { if (!this.editable()) return; const type = e.currentTarget.dataset.type; if (!['FIRST_HAND', 'CURATED'].includes(type)) return; this.updateForm(Object.assign({}, this.data.form, { sourceType: type })); },
  linkInput(e) { if (!this.editable()) return; const index = Number(e.currentTarget.dataset.index); const field = e.currentTarget.dataset.field; if (!['label', 'url'].includes(field)) return; const links = this.data.form.sourceLinks.map((row) => Object.assign({}, row)); links[index][field] = e.detail.value; this.updateForm(Object.assign({}, this.data.form, { sourceLinks: links })); },
  addLink() { if (this.editable()) this.updateForm(Object.assign({}, this.data.form, { sourceLinks: this.data.form.sourceLinks.concat({ label: '', url: '' }) })); },
  removeLink(e) { if (this.editable()) this.updateForm(Object.assign({}, this.data.form, { sourceLinks: this.data.form.sourceLinks.filter((_, i) => i !== Number(e.currentTarget.dataset.index)) })); },
  async toggleHints() {
    const show = !this.data.hintsVisible;
    this.setData({ hintsVisible: show });
    if (!show || this.data.prompts || this.data.loadingPrompts) return;
    const epoch = this._epoch;
    this.setData({ loadingPrompts: true, promptsError: '' });
    try {
      const result = await api.call('/me/writing-prompts');
      if (epoch === this._epoch) this.setData({ prompts: result.items });
    } catch (e) {
      if (epoch === this._epoch) this.setData({ promptsError: access.errorText(e) });
    } finally {
      if (epoch === this._epoch) this.setData({ loadingPrompts: false });
    }
  },
  toggleOrder() { this.setData({ orderVisible: !this.data.orderVisible }); },
  move(e) { if (!this.editable()) return; this.updateForm(Object.assign({}, this.data.form, { body: content.moveBlock(this.data.form.body, Number(e.currentTarget.dataset.index), Number(e.currentTarget.dataset.delta)) })); },
  removeBlock(e) { if (!this.editable()) return; const index = Number(e.currentTarget.dataset.index); wx.showModal({ title: '移除这一段？', content: '只移除草稿中的文字或图片引用，保存前可通过本机副本核对。', success: (r) => { if (r.confirm && this.editable()) this.updateForm(Object.assign({}, this.data.form, { body: content.removeBlock(this.data.form.body, index) })); } }); },
  async chooseImages() {
    if (!this.editable() || this.data.uploading || this._choosingMedia) return;
    const epoch = this._epoch;
    this._choosingMedia = true;
    try { const selected = await media.choose(); if (epoch !== this._epoch) return; for (const file of selected) { try { await media.validate(file); if (epoch !== this._epoch) return; const entry = { filePath: file.tempFilePath, requestId: local.uuid(), state: 'waiting', error: '', image: null }; this.setData({ uploads: this.data.uploads.concat(entry) }); this.checkpoint(); } catch (error) { this.setData({ error: error.message }); } } await this.uploadWaiting(); }
    catch (error) { if (epoch === this._epoch) this.setData({ error: access.errorText(error) }); }
    finally { this._choosingMedia = false; }
  },
  async uploadWaiting() {
    if (!this.editable() || this.data.uploading) return;
    const epoch = this._epoch;
    this.setData({ uploading: true });
    try {
      for (let index = 0; index < this.data.uploads.length; index += 1) {
        const file = this.data.uploads[index];
        if (file.state !== 'waiting') continue;
        this.setData({ [`uploads[${index}].state`]: 'uploading' });
        this.checkpoint();
        try {
          const image = await api.uploadArticle(this.data.articleId, file.filePath, file.requestId);
          if (epoch !== this._epoch) return;
          this.setData({ [`uploads[${index}].state`]: 'done', [`uploads[${index}].image`]: image, [`uploads[${index}].error`]: '' });
          const body = this.data.form.body;
          const imageRef = `![图片](${image.url})`;
          if (!body.includes('](' + image.url + ')')) {
            const position = Math.min(this._bodyCursor ?? body.length, body.length);
            const before = body.slice(0, position);
            const after = body.slice(position);
            const inserted = `${before && !before.endsWith('\n\n') ? '\n\n' : ''}${imageRef}${after && !after.startsWith('\n\n') ? '\n\n' : ''}`;
            this._bodyCursor = position + inserted.length;
            this.updateForm(Object.assign({}, this.data.form, { body: before + inserted + after }));
          }
          wx.showToast({ title: '图片已插入正文', icon: 'success', duration: 1500 });
        } catch (error) {
          if (epoch !== this._epoch) return;
          this.setData({ [`uploads[${index}].state`]: 'failed', [`uploads[${index}].error`]: access.errorText(error) });
        }
        this.checkpoint();
      }
    } finally {
      if (epoch === this._epoch) {
        this.setData({ uploading: false });
        this.checkpoint();
        this.syncLeaveAlert();
      }
    }
  },
  retryUpload(e) {
    if (!this.editable() || this.data.uploading) return;
    const index = Number(e.currentTarget.dataset.index);
    const file = this.data.uploads[index];
    if (!file || file.state !== 'failed') return;
    this.setData({ [`uploads[${index}].state`]: 'waiting' });
    return this.uploadWaiting();
  },
  removeUpload(e) {
    if (!this.editable() || this.data.uploading) return;
    this.setData({ uploads: this.data.uploads.filter((_, i) => i !== Number(e.currentTarget.dataset.index)) });
    if (!this.hasUnsavedChanges()) {
      local.remove(`draft:${this.data.articleId}`, this._ownerId);
      this.setData({ localSaved: false });
    }
    this.checkpoint();
    this.syncLeaveAlert();
  },
  async save() {
    if (!this.editable() || this.data.uploading) return false;
    const form = this.data.form; if (bytes(form.body) > 1048576) { this.setData({ error: '正文超过 1MiB，请保留副本后缩短内容' }); return false; }
    const epoch = this._epoch; const stored = this.checkpoint(); this.setData({ busy: true, saving: true, error: '', notice: '' });
    try { const draft = await api.saveDraft(this.data.articleId, Object.assign({ expectedRevision: this.data.revision }, form)); if (epoch !== this._epoch) return false; this.applyDraft(draft); this.setData({ notice: `已保存到云端 · 修订 ${draft.revision}`, cloudSaved: true }); local.remove(`draft:${this.data.articleId}`); this.checkpoint(); return true; }
    catch (error) { if (epoch !== this._epoch) return false; this.setData({ error: access.errorText(error), notice: stored ? '云端保存未确认，本机副本已保留。' : '云端保存未确认，请保留当前页面。' }); if (error.code === 'REVISION_CONFLICT') await this.readConflict(); return false; }
    finally { if (epoch === this._epoch) this.setData({ busy: false, saving: false }); }
  },
  async readConflict() {
    const epoch = this._epoch;
    try {
      const latest = await api.draft(this.data.articleId);
      if (epoch !== this._epoch) return;
      const serverRows = content.describe(content.formFromDraft(latest), this.data.catalog);
      const localRows = content.describe(this.data.form, this.data.catalog);
      const changedRows = localRows.map(({ label, value }, index) => ({ label, local: value, cloud: serverRows[index].value }))
        .filter((row) => row.local !== row.cloud);
      this.setData({ conflict: { latest, serverRows, localRows, changedRows }, checkingPublish: false, showAllDifferences: false }, () => {
        if (wx.pageScrollTo) wx.pageScrollTo({ selector: '#draft-conflict', duration: 0 });
      });
      this.syncNavigationTitle();
    } catch (e) { if (epoch === this._epoch) this.setData({ error: access.errorText(e) }); }
  },
  toggleDifferences() { this.setData({ showAllDifferences: !this.data.showAllDifferences }); },
  recover() { const r = this.data.recovery; if (!r || this.data.readOnly) return; this.setData({ uploads: (r.uploads || []).map((f) => Object.assign({}, f, { state: f.state === 'uploading' ? 'failed' : f.state })), pendingPublish: r.pendingPublish || null, recovery: null }); const revision = this.data.revision; this.setData({ revision: r.baseRevision }); this.updateForm(r.form); this.syncNavigationTitle(); if (revision !== r.baseRevision && !r.pendingPublish) this.readConflict(); },
  backup() { const recovery = local.read(`backup:${this.data.articleId}`); if (recovery) this.setData({ recovery }); },
  keepServer() {
    if (!this.data.recovery) return;
    try { local.write(`backup:${this.data.articleId}`, this.data.recovery, this._ownerId); }
    catch (_) { this.setData({ error: '本机副本暂时无法另外保存，请先复制副本。' }); return; }
    local.remove(`draft:${this.data.articleId}`, this._ownerId);
    this.setData({ recovery: null, hasBackup: true });
  },
  resolve(e) {
    const conflict = this.data.conflict; if (!conflict) return;
    this.checkpoint();
    try { local.write(`backup:${this.data.articleId}`, { form: this.data.form, baseRevision: this.data.revision, uploads: this.data.uploads, pendingPublish: this.data.pendingPublish, dirty: this.data.dirty, savedAt: new Date().toISOString() }, this._ownerId); }
    catch (_) { this.setData({ error: '本机副本暂时无法另外保存，请先复制副本。' }); return; }
    this.setData({ hasBackup: true });
    if (e.currentTarget.dataset.keep === 'local' && content.blocks(conflict.latest.content.body) === null) { this.setData({ error: '云端新版本含复杂 Markdown。本机副本已保留，请复制后在完整编辑器中比较合并。' }); return; }
    if (e.currentTarget.dataset.keep === 'local') { this.setData({ revision: conflict.latest.revision, articleState: conflict.latest.state, stateText: stateNames[conflict.latest.state] || '状态待核对', readOnly: conflict.latest.state === 'ADMIN_HIDDEN' || conflict.latest.state === 'DELETED', conflict: null, notice: '已保留本机内容，请比较修改后再次保存。尚未写入云端。' }); this.checkpoint(); }
    else { this.setData({ uploads: [] }); this.applyDraft(conflict.latest); local.remove(`draft:${this.data.articleId}`, this._ownerId); this.setData({ conflict: null, notice: '已载入云端版本，原本机副本仍保留。' }); }
  },
  copy() { if (this.data.form) wx.setClipboardData({ data: JSON.stringify(this.data.form, null, 2) }); },
  copyBody() { if (this.data.form) wx.setClipboardData({ data: this.data.form.body }); },
  copyRecovery() { if (this.data.recovery) wx.setClipboardData({ data: JSON.stringify(this.data.recovery.form, null, 2) }); },
  showWriting() {
    if (this.data.complexSource) return;
    this.showEditorMode(false);
  },
  showPreview() { this.showEditorMode(true); },
  showEditorMode(preview) {
    if (!this.data.form || this.data.busy || (!this.data.detailsOpen && !this.data.checkingPublish && this.data.preview === preview)) return;
    const scrollTop = (preview ? this._readingScroll : this._writingScroll) || 0;
    this.setData({ preview, checkingPublish: false, detailsOpen: false, tocDrawerVisible: false, keyboardVisible: false }, () => wx.pageScrollTo({ scrollTop, duration: 0 }));
    this.syncNavigationTitle();
  },
  // 「发布」入口：先进发布信息步骤，最终发布按钮始终可见，信息不全也能看到表单。
  openPublish() {
    if (!this.editable()) return;
    const publicationTags = ['jobIds', 'majorIds'].flatMap((field) => {
      const group = this.data.tagGroups.find((item) => item.field === field);
      const chosen = (group && group.chosen) || [];
      return chosen.map((tag) => tag.name);
    }).join(' · ');
    this.setData({ detailsOpen: true, preview: false, checkingPublish: false, publishIssues: this.publishIssues(), invalidFields: {}, tagGroups: this.data.tagGroups.map((group) => Object.assign({}, group, { invalid: false })), publicationTags, keyboardVisible: false, tocDrawerVisible: false, error: '' }, () => wx.pageScrollTo({ scrollTop: 0, duration: 0 }));
    this.syncNavigationTitle();
  },
  // 点「发布文章」才校验：未达要求的行标红并抖动，同时滚到第一项；补齐后自动摘掉。
  markPublishIssues(issues) {
    const invalidFields = {};
    for (const issue of issues) invalidFields[issue.target] = true;
    const tagGroups = this.data.tagGroups.map((group) => Object.assign({}, group, { invalid: !!invalidFields[`draft-tags-${group.field}`] }));
    const first = issues[0].target;
    const selector = first === 'draft-title' || first === 'draft-body' ? '#row-content' : first === 'draft-images' ? '#row-images' : `#${first}`;
    this.setData({ invalidFields, tagGroups, publishIssues: issues, shakeClass: this.data.shakeClass === 'shake-a' ? 'shake-b' : 'shake-a', error: `还有 ${issues.length} 项未达到要求，已在下方标红。` }, () => wx.pageScrollTo({ selector, duration: 200 }));
  },
  toggleMoreDetails() { this.setData({ moreDetailsOpen: !this.data.moreDetailsOpen }); },
  completePublishDetails(event) {
    const target = event && event.currentTarget.dataset.target;
    if (!this.data.publishIssues.some((issue) => issue.target === target)) return;
    const detailsOpen = !['draft-title', 'draft-body', 'draft-images'].includes(target);
    this.setData({ preview: false, checkingPublish: false, detailsOpen }, () => wx.pageScrollTo({ selector: `#${target}`, duration: 0 }));
    this.syncNavigationTitle();
  },
  drawer(e) { this.setData({ tocDrawerVisible: e.detail.visible }); },
  previewSources() { wx.createSelectorQuery().select('#preview-sources').boundingClientRect((rect) => { if (rect) wx.createSelectorQuery().selectViewport().scrollOffset((view) => { if (view) wx.pageScrollTo({ scrollTop: view.scrollTop + rect.top - 20, duration: 200 }); }).exec(); }).exec(); },
  requestPublish() {
    if (!this.editable() || !this.data.detailsOpen || this.data.uploading || this.data.confirmingPublish) return;
    const pending = tagFields.find(({ field }) => (this.data.customTagDrafts[field] || '').trim());
    if (pending) {
      const tagErrors = Object.assign({}, this.data.tagErrors, { [pending.field]: '请先添加这个标签，或清空输入后再发布。' });
      this.setData({ tagErrors, moreDetailsOpen: !!pending.optional || this.data.moreDetailsOpen });
      this.refreshTagGroups();
      wx.pageScrollTo({ selector: '#draft-tags-' + pending.field, duration: 200 });
      return;
    }
    const issues = this.publishIssues();
    if (issues.length) { this.markPublishIssues(issues); return; }
    const epoch = this._epoch;
    this.setData({ confirmingPublish: true });
    const release = () => { if (epoch === this._epoch) this.setData({ confirmingPublish: false }); };
    wx.showModal({ title: '公开发布这篇经验？', content: '标题、正文、分类、来源及正文图片将可被游客免费阅读。请勿包含不愿公开的个人信息。', confirmText: '确认发布', confirmColor: '#0d6b57', fail: release, success: async (r) => {
      if (epoch !== this._epoch) return;
      release();
      if (!r.confirm || !this.editable() || this.data.uploading) return;
      if (this.data.dirty && !await this.save()) return;
      if (epoch !== this._epoch || this.data.authStatus !== 'ready') return;
      const pendingPublish = { expectedRevision: this.data.revision, requestId: local.uuid() };
      this.setData({ pendingPublish, reconciled: null });
      if (!this.checkpoint()) {
        this.setData({ pendingPublish: null, error: '当前无法保存发布请求。草稿已保留，请稍后重试。' });
        return;
      }
      this.syncLeaveAlert();
      return this.retryPublish();
    } });
  },
  async retryPublish() {
    if (!this.data.pendingPublish || this.data.busy || this.data.authStatus !== 'ready') return; const epoch = this._epoch; this.setData({ busy: true, error: '', notice: '正在核对发布结果…' });
    this.syncNavigationTitle();
    try {
      const receipt = await api.publish(this.data.articleId, this.data.pendingPublish);
      if (epoch !== this._epoch) return;
      if (receipt?.articleId !== this.data.articleId || !Number.isSafeInteger(receipt.versionId) || receipt.versionId <= 0 || !Number.isSafeInteger(receipt.revision) || receipt.revision < this.data.pendingPublish.expectedRevision) throw new Error('未收到有效的发布回执');
      local.remove(`draft:${this.data.articleId}`, this._ownerId);
      this.saved = JSON.stringify(this.data.form);
      this.setData({ pendingPublish: null, reconciled: null, publishRestricted: false, revision: receipt.revision, articleState: 'PUBLISHED', stateText: '已发布', notice: '', dirty: false, localSaved: false, checkingPublish: false, publishReceipt: receipt }, () => {
        if (wx.pageScrollTo) wx.pageScrollTo({ scrollTop: 0, duration: 0 });
      });
    }
    catch (error) {
      if (epoch !== this._epoch) return;
      if (error.code === 'BEHAVIOR_RESTRICTED') {
        local.remove(`draft:${this.data.articleId}`, this._ownerId);
        this.setData({ error: access.errorText(error), publishRestricted: true, pendingPublish: null, localSaved: false, checkingPublish: false, notice: '发布未受理，云端草稿已保留。' });
      } else if (error.code === 'REVISION_CONFLICT') {
        this.setData({ error: access.errorText(error), pendingPublish: null, checkingPublish: false, dirty: true, notice: '云端草稿有更新，请比较两个版本。' });
        this.checkpoint();
        await this.readConflict();
      } else if (error.code === 'PUBLISH_INCOMPLETE') {
        local.remove(`draft:${this.data.articleId}`, this._ownerId);
        this.setData({ error: access.errorText(error), pendingPublish: null, localSaved: false, checkingPublish: false, preview: false, detailsOpen: true, notice: '' });
      } else this.setData({ error: access.errorText(error), notice: '' });
    }
    finally { if (epoch === this._epoch) { this.setData({ busy: false }); this.syncLeaveAlert(); this.syncNavigationTitle(); } }
  },
  async reconcile() { const epoch = this._epoch; try { const draft = await api.draft(this.data.articleId); if (epoch === this._epoch) this.setData({ reconciled: draft }); } catch (e) { if (epoch === this._epoch) this.setData({ error: access.errorText(e) }); } },
  endPending() {
    if (!this.data.reconciled || this.data.busy) return;
    const epoch = this._epoch;
    wx.showModal({ title: '停止重试上次发布？', content: '请先核对云端状态。停止重试后，保留当前内容并比较云端修订。', success: (r) => {
      if (!r.confirm || epoch !== this._epoch || this.data.busy) return;
      const dirty = JSON.stringify(this.data.form) !== JSON.stringify(content.formFromDraft(this.data.reconciled));
      this.setData({ pendingPublish: null, reconciled: null, checkingPublish: false, dirty });
      if (dirty) this.checkpoint();
      else local.remove(`draft:${this.data.articleId}`, this._ownerId);
      this.syncNavigationTitle();
      this.readConflict();
    } });
  },
  appeals() { wx.navigateTo({ url: '/pages/appeals/appeals?scope=PUBLISH' }); },
  copyWebEditor() {
    if (!config.webBaseUrl || this.data.authStatus !== 'ready' || !this.data.complexSource || this.data.articleState === 'ADMIN_HIDDEN') return;
    wx.setClipboardData({ data: `${config.webBaseUrl}/#/editor/${this.data.articleId}` });
  },
  viewPublished() {
    if (!this.data.publishReceipt && this.data.reconciled?.state !== 'PUBLISHED') return;
    wx.navigateTo({ url: `/pages/article-detail/article-detail?id=${this.data.articleId}` });
  },
  returnToWorkspace() {
    if (this.data.busy || (!this.data.publishReceipt && (!this.data.pendingPublish || !this.checkpoint()))) return;
    const route = 'pages/workspace/workspace';
    if (this.data.publishReceipt) getApp().globalData.workspaceFilter = 'PUBLISHED';
    const pages = getCurrentPages();
    if (pages[pages.length - 2]?.route === route) wx.navigateBack();
    else wx.switchTab({ url: `/${route}` });
  }
});
