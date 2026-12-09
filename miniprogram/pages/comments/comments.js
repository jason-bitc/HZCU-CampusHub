const api = require('../../services/member');
const media = require('../../services/media');
const access = require('../../utils/member-page');
const local = require('../../utils/operation');
const { mapComment } = require('../../utils/comment-view');
const blank = { items: [], root: null, total: 0, page: 0, body: '', uploads: [], replyTo: null, pendingComment: null, commentUncertain: false, restricted: false, loaded: false, composerOpen: false, composerFocus: false, locatedId: 0, locatingMore: false, locationNote: '', loadError: '' };
Page({
  data: Object.assign({ articleId: 0, articleTitle: '', rootId: 0, authStatus: 'checking', busy: false, error: '', notice: '' }, blank),
  onLoad(options) {
    const root = Number(options.root);
    const comment = Number(options.comment);
    const articleId = Number(options.id);
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    const precedingArticle = pages[pages.length - 2]?.data?.article;
    this.setData({ articleId, articleTitle: precedingArticle?.id === articleId ? precedingArticle.title : '', rootId: Number.isSafeInteger(root) && root > 0 ? root : 0 });
    this.linkedComment = Number.isSafeInteger(comment) && comment > 0 ? comment : 0;
    access.attach(this, blank, (reason) => { if (reason && reason !== 'logout') this.checkpoint(); });
  },
  async onShow() { if ((this._choosingMedia || this.data.busy) && this.data.authStatus === 'ready') return; if (!await access.enter(this)) return; if (!Number.isSafeInteger(this.data.articleId) || this.data.articleId <= 0) { this.setData({ error: '文章链接无效' }); return; } const saved = local.read(`comment:${this.data.articleId}`); if (saved && !this.data.body && !this.data.uploads.length) this.setData({ ...saved, composerOpen: Boolean(saved.body || saved.uploads?.length || saved.pendingComment) }); await this.load(true); },
  onHide() { this.checkpoint(); }, onUnload() { this.checkpoint(); access.leave(this); }, login: access.login,
  checkpoint() { if (!this._ownerId) return false; try { local.write(`comment:${this.data.articleId}`, { body: this.data.body, uploads: this.data.uploads, replyTo: this.data.replyTo, pendingComment: this.data.pendingComment, commentUncertain: this.data.commentUncertain }, this._ownerId); return true; } catch (_) { this.setData({ notice: '本机副本存储失败，请保留当前页面。' }); return false; } },
  saveInput() { if (this.checkpoint()) this.setData({ notice: '已保存当前文字及附件状态。' }); },
  async load(reset) {
    if (this.data.busy || this.data.authStatus !== 'ready') return;
    const epoch = this._epoch;
    const root = this.data.rootId;
    let page = reset ? 1 : this.data.page + 1;
    this.setData({ busy: true, loadError: '' });
    try {
      const seen = new Map((reset ? [] : this.data.items).map((r) => [r.commentId, r]));
      const linked = this.linkedComment;
      const maxPage = page + (linked ? 2 : 0);
      for (; page <= maxPage; page += 1) {
        const result = await (root ? api.replies(root, page) : api.comments(this.data.articleId, page));
        if (epoch !== this._epoch || root !== this.data.rootId) return;
        if (root && result.root?.articleId !== this.data.articleId) {
          this.setData({ items: [], root: null, total: 0, loaded: false, locatingMore: false, locationNote: '相关讨论暂不可查看。' });
          this.linkedComment = 0;
          return;
        }
        result.items.map(mapComment).forEach((row) => seen.set(row.commentId, row));
        const parent = result.root ? mapComment(result.root) : null;
        const hit = linked && (parent?.commentId === linked ? parent : seen.get(linked));
        const hasMore = result.items.length > 0 && (result.size ? page * result.size < result.total : seen.size < result.total);
        const locatedId = hit?.available ? linked : 0;
        const locatingMore = Boolean(linked && !hit && hasMore);
        const locationNote = locatedId ? '已定位到相关评论。' : linked && !locatingMore ? '这条评论暂不可查看。' : '';
        this.setData({ items: [...seen.values()], root: parent, total: result.total, page, loaded: true, locatingMore, ...(linked ? { locatedId, locationNote } : {}) }, () => {
          if (epoch !== this._epoch) return;
          if (locatedId) wx.pageScrollTo({ selector: `#comment-${locatedId}`, duration: 0 });
          else if (linked && !locatingMore && parent) wx.pageScrollTo({ selector: `#comment-${parent.commentId}`, duration: 0 });
        });
        if (!locatingMore) { this.linkedComment = 0; break; }
        if (page === maxPage) break;
      }
    }
    catch (error) {
      if (epoch === this._epoch) {
        this._retryPageOne = reset && page === 1;
        if (error.status === 404) this.linkedComment = 0;
        this.setData(Object.assign({ loadError: access.errorText(error) }, error.status === 404 ? { items: [], root: null, total: 0, loaded: false, locatingMore: false, locatedId: 0, locationNote: '相关讨论暂不可查看。' } : {}));
      }
    }
    finally { if (epoch === this._epoch) this.setData({ busy: false }); }
  },
  more() { return this.load(false); },
  refresh() { return this.load(true); },
  retry() { return this.load(!this.data.loaded || !!this._retryPageOne); },
  switchThread(rootId) {
    if (this.data.busy) return;
    this.linkedComment = 0;
    this.setData({ rootId, items: [], root: null, total: 0, page: 0, loaded: false, locatedId: 0, locatingMore: false, locationNote: '', error: '' });
    return this.load(true);
  },
  thread(e) { return this.switchThread(Number(e.currentTarget.dataset.id)); },
  roots() { return this.switchThread(0); },
  write() { this.showComposer(); },
  showComposer() {
    this.setData({ composerOpen: true, composerFocus: true }, () => {
      wx.pageScrollTo({ selector: '#comment-compose', duration: 0 });
    });
  },
  blurComposer() { this.setData({ composerFocus: false }); },
  reply(e) { if (this.data.pendingComment || this.data.busy) return; const commentId = Number(e.currentTarget.dataset.id); this.setData({ replyTo: { commentId, nickname: e.currentTarget.dataset.name || '这位同学' } }); this.showComposer(); this.checkpoint(); },
  cancelReply() { if (!this.data.pendingComment) { this.setData({ replyTo: null }); this.checkpoint(); } },
  input(e) { if (!this.data.pendingComment && !this.data.busy) { this.setData({ body: e.detail.value }); this.checkpoint(); } },
  async chooseImages() {
    if (this.data.busy || this.data.pendingComment) return; const epoch = this._epoch;
    this._choosingMedia = true;
    try { const selected = await media.choose(); for (const file of selected) { await media.validate(file); if (epoch !== this._epoch) return; this.setData({ uploads: this.data.uploads.concat({ requestId: local.uuid(), filePath: file.tempFilePath, state: 'waiting', image: null, error: '' }) }); this.checkpoint(); } await this.upload(); }
    catch (error) { if (epoch === this._epoch) this.setData({ error: access.errorText(error) }); }
    finally { this._choosingMedia = false; }
  },
  async upload() {
    if (this.data.busy || this.data.pendingComment) return; const epoch = this._epoch; this.setData({ busy: true });
    try { for (let index = 0; index < this.data.uploads.length; index += 1) { const f = this.data.uploads[index]; if (f.state !== 'waiting') continue; try { const image = await api.uploadComment(this.data.articleId, f.filePath, f.requestId); if (epoch !== this._epoch) return; this.setData({ [`uploads[${index}].image`]: image, [`uploads[${index}].state`]: 'done' }); } catch (e) { if (epoch !== this._epoch) return; this.setData({ [`uploads[${index}].state`]: 'failed', [`uploads[${index}].error`]: access.errorText(e) }); } this.checkpoint(); } }
    finally { if (epoch === this._epoch) this.setData({ busy: false }); }
  },
  retryImage(e) { if (this.data.busy || this.data.pendingComment) return; const index = Number(e.currentTarget.dataset.index); this.setData({ [`uploads[${index}].state`]: 'waiting' }); this.upload(); },
  removeImage(e) { if (!this.data.busy && !this.data.pendingComment) { this.setData({ uploads: this.data.uploads.filter((_, i) => i !== Number(e.currentTarget.dataset.index)) }); this.checkpoint(); } },
  async send() {
    if (this.data.busy || this.data.authStatus !== 'ready') return;
    if (!this.data.pendingComment) {
      if (this.data.uploads.some((f) => f.state !== 'done')) { this.setData({ error: '请先重试或移除未上传成功的图片' }); return; }
      if (!this.data.body.trim() && !this.data.uploads.length) { this.setData({ error: '请填写文字或添加图片' }); return; }
      this.setData({ commentUncertain: false, pendingComment: { requestId: local.uuid(), body: this.data.body, imageIds: this.data.uploads.map((f) => f.image.imageId), replyToCommentId: this.data.replyTo ? this.data.replyTo.commentId : null } }); this.checkpoint();
    }
    const epoch = this._epoch; this.setData({ busy: true, error: '' });
    try { const receipt = await api.comment(this.data.articleId, this.data.pendingComment); if (epoch !== this._epoch) return; this.linkedComment = receipt.commentId; this.setData({ rootId: receipt.rootCommentId === receipt.commentId ? 0 : receipt.rootCommentId, locatedId: 0, locationNote: '', body: '', replyTo: null, pendingComment: null, commentUncertain: false, restricted: false, uploads: [], composerOpen: false, composerFocus: false, notice: '评论已发表。' }); local.remove(`comment:${this.data.articleId}`); }
    catch (error) { if (epoch === this._epoch) { this.setData({ error: access.errorText(error) }); if (!error.status || error.status >= 500) this.setData({ commentUncertain: true }); if (error.code === 'BEHAVIOR_RESTRICTED') this.setData({ restricted: true }); if (!this.data.commentUncertain && (error.code === 'BEHAVIOR_RESTRICTED' || error.status >= 400 && error.status < 500 && ![401, 403, 409].includes(error.status))) this.setData({ pendingComment: null }); this.checkpoint(); } }
    finally { if (epoch === this._epoch) { this.setData({ busy: false }); if (!this.data.pendingComment) this.load(true); } }
  },
  copy() { wx.setClipboardData({ data: this.data.body }); },
  stopRetry() { if (!this.data.pendingComment || this.data.busy) return; wx.showModal({ title: '停止重试上次评论？', content: '上次评论可能已提交。请先刷新并核对列表；停止后保留文字副本，继续发送将作为新评论，可能重复。', confirmText: '保留副本', success: (r) => { if (!r.confirm) return; try { local.write(`comment-backup:${this.data.articleId}`, this.data.pendingComment, this._ownerId); this.setData({ pendingComment: null, commentUncertain: false, notice: '已保留原请求副本，请确认没有重复内容后再决定是否提交。' }); this.checkpoint(); } catch (_) { this.setData({ error: '无法保留副本，原请求仍保留。' }); } } }); },
  remove(e) {
    if (this.data.busy) return; const commentId = Number(e.currentTarget.dataset.id);
    wx.showModal({ title: '删除这条本人评论？', content: '删除后正文和图片不再展示，他人的回复会保留。', success: async (r) => { if (!r.confirm) return; const epoch = this._epoch; this.setData({ busy: true }); try { await api.deleteComment(commentId); } catch (error) { if (epoch === this._epoch) this.setData({ error: access.errorText(error) }); } finally { if (epoch === this._epoch) { this.setData({ busy: false }); this.load(true); } } } });
  },
  original() {
    const pages = getCurrentPages();
    const previous = pages[pages.length - 2];
    if (previous && previous.route === 'pages/article-detail/article-detail' && previous.options && Number(previous.options.id) === this.data.articleId) wx.navigateBack();
    else wx.navigateTo({ url: `/pages/article-detail/article-detail?id=${this.data.articleId}` });
  },
  report(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (this.data.authStatus === 'ready' && Number.isSafeInteger(id) && id > 0) wx.navigateTo({ url: `/pages/feedback-form/feedback-form?type=COMMENT&id=${id}` });
  },
  moreActions(e) {
    if (this.data.busy) return;
    const id = Number(e.currentTarget.dataset.id);
    const row = [this.data.root, ...this.data.items].find((item) => item?.commentId === id);
    if (!row?.available) return;
    wx.showActionSheet({
      itemList: row.canDelete ? ['举报评论', '删除本人评论'] : ['举报评论'],
      success: ({ tapIndex }) => { if (tapIndex === 0) this.report(e); else if (row.canDelete) this.remove(e); }
    });
  },
  appeals() { wx.navigateTo({ url: '/pages/appeals/appeals?scope=COMMENT' }); },
  author(e) { wx.navigateTo({ url: `/pages/author/author?id=${e.currentTarget.dataset.id}` }); }
});
