const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
function load(relative, mocks = {}, globals = {}) { const file = path.join(root, relative); const native = createRequire(file); const context = { module: { exports: {} }, require: (name) => name in mocks ? mocks[name] : native(name), console, setTimeout, clearTimeout, setInterval, clearInterval, ...globals }; vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file }); return context.module.exports; }
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const tick = () => new Promise((resolve) => setImmediate(resolve));
const login = () => ({ tokenType: 'Bearer', accessToken: 'test-only-opaque-token-not-a-real-session', expiresAt: new Date(Date.now() + 3600000).toISOString() });
function environment() { const values = new Map(); const wx = { getStorageSync: (k) => values.get(k), setStorageSync: (k, v) => values.set(k, v), removeStorageSync: (k) => values.delete(k), getStorageInfoSync: () => ({ keys: [...values.keys()] }) }; const config = { apiBaseUrl: 'http://127.0.0.1:8080', requestTimeout: 1000 }; const session = load('services/session.js', { '../config/env': config }, { wx }); return { values, wx, config, session }; }
function page(relative, mocks, wx = {}, globals = {}) { let definition; load(relative, mocks, { ...globals, wx: { setNavigationBarTitle() {}, showToast() {}, ...wx }, Page: (v) => { definition = v; } }); const p = { ...definition, data: structuredClone(definition.data) }; p.setData = (patch, cb) => { for (const [key, value] of Object.entries(patch)) { const parts = key.replace(/\[(\d+)\]/g, '.$1').split('.'); let obj = p.data; parts.slice(0, -1).forEach((part) => { obj = obj[part]; }); obj[parts.at(-1)] = value; } if (cb) cb(); }; return p; }
const results = [];
async function test(name, run) { try { await run(); results.push({ name, pass: true }); } catch (e) { results.push({ name, pass: false, error: e.stack }); } }
(async () => {
  await test('文末只请求三条主评论，并忽略已退出会话的预览响应', async () => {
    const first = deferred();
    const requests = [];
    const p = page('pages/article-detail/article-detail.js', {
      '../../services/member': { async comments(id, number, size) {
        requests.push([id, number, size]);
        if (requests.length === 1) return first.promise;
        return { total: 8, items: [1, 2, 3, 4].map((commentId) => ({ commentId, available: commentId !== 2, body: '正文' })) };
      } }
    });
    p.setData({ articleId: 15, status: 'ready', authenticated: true, demoMode: false });
    p.memberRound = 1;
    const stale = p.loadCommentPreview();
    p.memberRound += 1;
    p.setData({ authenticated: false });
    await p.loadCommentPreview();
    first.resolve({ total: 1, items: [{ commentId: 1, available: true }] });
    await stale;
    assert.equal(p.data.commentPreview, null);
    p.setData({ authenticated: true });
    await p.loadCommentPreview();
    assert.deepEqual(requests, [[15, 1, 3], [15, 1, 3]]);
    assert.deepEqual(Array.from(p.data.commentPreview.items, (row) => row.commentId), [1, 3]);
  });
  await test('评论通知分批定位，已隐藏评论不显示原文', async () => {
    const requested = [];
    const positions = [];
    const p = page('pages/comments/comments.js', {
      '../../services/member': { async replies(root, number) {
        requested.push(number);
        return { root: { articleId: 15, commentId: root, available: true }, size: 1, total: 5,
          items: [{ commentId: 200 + number, available: number !== 5, body: '原始内容' }] };
      } }
    }, { pageScrollTo: ({ selector }) => positions.push(selector) });
    p._epoch = 1;
    p.setData({ articleId: 15, rootId: 42, authStatus: 'ready' });
    p.linkedComment = 204;
    await p.load(true);
    assert.deepEqual(requested, [1, 2, 3]);
    assert.equal(p.data.locatingMore, true);
    await p.more();
    assert.equal(p.data.locatedId, 204);
    assert.deepEqual(positions, ['#comment-204']);
    p.linkedComment = 205;
    await p.more();
    assert.equal(p.data.locatedId, 0);
    assert.equal(p.data.locationNote, '这条评论暂不可查看。');
    assert.equal(p.data.items.at(-1).body, undefined);
  });
  await test('收藏回到列表后刷新已读页，后续页失败保留原列表并按原范围重试', async () => {
    const calls = [];
    let failSecond = true;
    const p = page('pages/favorites/favorites.js', {
      '../../services/member': { async favorites(n) {
        calls.push(n);
        if (n === 2 && failSecond) throw new Error('临时失败');
        return { total: 2, items: [{ articleId: n + 10, available: true }] };
      } },
      '../../utils/member-page': { enter: async () => true, errorText: (e) => e.message }
    });
    p.setData({ authStatus: 'ready', loaded: true, page: 2, total: 2, items: [{ articleId: 1 }, { articleId: 2 }] });
    await p.onShow();
    await tick();
    assert.deepEqual(calls, [1, 2]);
    assert.deepEqual(Array.from(p.data.items, (item) => item.articleId), [1, 2]);
    assert.equal(p.data.page, 2);
    failSecond = false;
    p.retry();
    await tick();
    assert.deepEqual(calls, [1, 2, 1, 2]);
    assert.deepEqual(Array.from(p.data.items, (item) => item.articleId), [11, 12]);
    assert.equal(p.data.page, 2);
  });
  await test('Bearer只发给明确的私有请求，无正文写入不产生data字段', async () => {
    const e = environment(); e.session.accept(login()); const sent = [];
    e.wx.request = (o) => { sent.push(o); o.success({ statusCode: 200, header: {}, data: { code: 'OK', data: {} } }); return { abort() {} }; };
    const transport = load('services/request.js', { '../config/env': e.config, './session': e.session }, { wx: e.wx });
    await transport.request({ path: '/api/v1/articles' }).promise;
    for (const method of ['PUT', 'DELETE', 'POST']) await transport.request({ path: '/api/v1/private', method, auth: true }).promise;
    assert.equal('Authorization' in sent[0].header, false);
    for (const o of sent.slice(1)) { assert.match(o.header.Authorization, /^Bearer /); assert.equal('data' in o, false); assert.equal(o.url.includes('token'), false); }
  });
  await test('退出使在途私有响应失效，旧401不能注销新登录', async () => {
    const e = environment(); e.session.accept(login()); const sent = [];
    e.wx.request = (o) => { sent.push(o); return { abort() {} }; };
    const transport = load('services/request.js', { '../config/env': e.config, './session': e.session }, { wx: e.wx });
    const first = transport.request({ path: '/api/v1/me', auth: true }).promise;
    e.session.clear('logout'); e.session.accept(login());
    sent[0].success({ statusCode: 401, header: {}, data: { code: 'UNAUTHORIZED' } });
    await assert.rejects(first, (error) => error.kind === 'ABORTED'); assert.ok(e.session.token());
    const second = transport.request({ path: '/api/v1/me', auth: true }).promise;
    sent[1].success({ statusCode: 403, header: {}, data: { code: 'ACCESS_RESTRICTED' } });
    await assert.rejects(second, (error) => error.status === 403); assert.equal(e.session.token(), '');
    e.session.restore();
    assert.equal(e.session.token(), '');
    const inbox = transport.request({ path: '/api/v1/me/notifications', auth: true }).promise;
    assert.match(sent[2].header.Authorization, /^Bearer /);
    sent[2].success({ statusCode: 200, header: {}, data: { code: 'OK', data: { unreadCount: 1 } } });
    assert.equal((await inbox).unreadCount, 1);
    await assert.rejects(transport.request({ path: '/api/v1/me/notifications/1/other', auth: true }).promise);
    assert.equal(sent.length, 3);
  });
  await test('会话恢复核验有效期，显式退出清除私有副本但保留无关缓存', () => {
    const e = environment(); const operations = load('utils/operation.js', { '../services/session': e.session, '../config/env': e.config }, { wx: e.wx }); e.session.accept(login()); e.session.identify({ userId: 10, role: 'USER', accountState: 'ACTIVE', campusCertification: 'VALID' });
    operations.write('draft:1', { body: 'private' }); e.values.set('unrelated', 1); e.session.clear('logout'); assert.equal(e.values.size, 1); assert.equal(e.values.get('unrelated'), 1);
    e.values.set('campushub.session.v1:' + e.config.apiBaseUrl, { accessToken: 'x'.repeat(30), expiresAt: '2000-01-01T00:00:00Z' }); e.session.restore(); assert.equal(e.session.token(), '');
  });
  await test('私有图片仅同源media附带鉴权，退出删除临时资源且丢弃晚到下载', async () => {
    const e = environment(); e.session.accept(login()); const calls = [], removed = [];
    e.wx.getFileSystemManager = () => ({ unlink: (o) => removed.push(o.filePath) }); e.wx.downloadFile = (o) => { calls.push(o); return { abort() {} }; };
    const media = load('services/media.js', { '../config/env': e.config, './session': e.session }, { wx: e.wx });
    await assert.rejects(media.download('https://other.test/api/v1/media/images/a'));
    await assert.rejects(media.download('/api/v1/media/images/a?token=x'));
    const first = media.download('/api/v1/media/images/a'); assert.equal(calls[0].url, e.config.apiBaseUrl + '/api/v1/media/images/a'); assert.match(calls[0].header.Authorization, /^Bearer /);
    calls[0].success({ statusCode: 200, tempFilePath: '/tmp/a' }); assert.equal(await first, '/tmp/a');
    const second = media.download('/api/v1/media/images/b'); e.session.clear('logout'); calls[1].success({ statusCode: 200, tempFilePath: '/tmp/b' }); await assert.rejects(second, (error) => error.kind === 'ABORTED'); assert.ok(removed.includes('/tmp/a')); assert.ok(removed.includes('/tmp/b'));
  });
  await test('无正文互动服务方法、不可用收藏和评论占位严格裁剪', async () => {
    const calls = [];
    const api = load('services/member.js', { './request': { request: (o) => { calls.push(o); return { promise: Promise.resolve({ items: [{ articleId: 9, available: false, article: { title: 'must not leak' } }] }) }; } } });
    await api.like(1, true); await api.favorite(1, false); await api.startReading(1); assert.equal(calls[0].method, 'PUT'); assert.equal(calls[1].method, 'DELETE'); assert.ok(calls.every((o) => !('data' in o)));
    assert.deepEqual(JSON.parse(JSON.stringify((await api.favorites(1)).items[0])), { articleId: 9, available: false });
    const { mapComment } = require('../utils/comment-view'); const row = mapComment({ commentId: 1, available: false, body: 'secret', commenter: { nickname: 'secret' }, images: ['secret'] }); assert.equal('body' in row, false); assert.equal('commenter' in row, false); assert.equal('images' in row, false);
  });
  await test('注册成功不会调用登录或创建会话，密码重置只回登录表单', async () => {
    let loginCalls = 0, clears = 0; const account = { complete: async () => ({}), login: async () => { loginCalls += 1; } };
    const p = page('pages/account/account.js', { '../../services/account': account, '../../services/session': { clear: () => { clears += 1; }, subscribe: () => () => {} } }); p.onLoad({ mode: 'register' }); p.setData({ email: 'test@stu.hzcu.edu.cn', password: 'abcdefgh', confirmation: 'abcdefgh', code: '123456', challenge: { challengeId: 'id' } }); await p.submit(); assert.equal(loginCalls, 0); assert.equal(p.data.mode, 'login'); assert.match(p.data.notice, /注册成功/);
    p.changeMode('reset'); p.setData({ password: 'abcdefgh', confirmation: 'abcdefgh', code: '123456', challenge: { challengeId: 'id' } }); await p.submit(); assert.equal(loginCalls, 0); assert.equal(clears, 1);
  });
  await test('验证码发送失败保留旧挑战，未发送成功不显示成功状态', async () => {
    const p = page('pages/account/account.js', { '../../services/account': { sendCode: async () => { throw new Error('MAIL_UNAVAILABLE'); } } }); p.onLoad({ mode: 'register' }); const old = { challengeId: 'old', resendAt: '2000-01-01', expiresAt: '2099-01-01' }; p.setData({ email: 'test@stu.hzcu.edu.cn', challenge: old }); await p.sendCode(); assert.equal(p.data.challenge.challengeId, 'old'); assert.equal(p.data.notice, ''); assert.match(p.data.error, /MAIL/);
  });
  await test('登录页支持切换学生与教师校园邮箱并自动拼接域名', async () => {
    let sent = null;
    const p = page('pages/account/account.js', { '../../services/account': { sendCode: async (mode, email) => { sent = [mode, email]; return { challengeId: 'id', resendAt: new Date(Date.now() + 60000).toISOString(), expiresAt: new Date(Date.now() + 300000).toISOString() }; } }, '../../services/session': { clear() {}, subscribe: () => () => {} } });
    p.onLoad({ mode: 'register' });
    assert.equal(p.data.domain, 'stu.hzcu.edu.cn');
    p.changeRole({ detail: { value: 1 } });
    assert.equal(p.data.domain, 'hzcu.edu.cn');
    assert.equal(p.data.roleLabel, '教师');
    p.input({ currentTarget: { dataset: { field: 'mailbox' } }, detail: { value: 'teacher01' } });
    assert.equal(p.data.email, 'teacher01@hzcu.edu.cn');
    await p.sendCode();
    assert.deepEqual(sent, ['register', 'teacher01@hzcu.edu.cn']);
    p.changeRole({ detail: { value: 0 } });
    assert.equal(p.data.email, 'teacher01@stu.hzcu.edu.cn');
    p.input({ currentTarget: { dataset: { field: 'mailbox' } }, detail: { value: 'Prof.Wang@HZCU.EDU.CN' } });
    assert.equal(p.data.role, 'teacher');
    assert.equal(p.data.mailbox, 'Prof.Wang');
    assert.equal(p.data.email, 'prof.wang@hzcu.edu.cn');
  });
  await test('草稿409只读取最新版本并保留本机正文，不自动再次写入', async () => {
    let writes = 0; const localForm = { title: 'local', summary: '', body: '# local\n\n保留原文', jobIds: [1], majorIds: [11], companyIds: [], topicIds: [], experienceStage: '过去', sourceType: 'DEMO', sourceNote: '', sourceLinks: [] };
    const draft = { articleId: 1, state: 'DRAFT', revision: 9, content: { ...localForm, title: 'server', body: '# server', tags: { jobIds: [1], majorIds: [11], companyIds: [], topicIds: [] } } };
    const p = page('pages/editor/editor.js', { '../../services/member': { saveDraft: async () => { writes += 1; throw { code: 'REVISION_CONFLICT', message: 'conflict' }; }, draft: async () => draft }, '../../utils/operation': { write() {}, read() {}, remove() {} } }); p._epoch = 1; p._ownerId = 1; p.setData({ articleId: 1, authStatus: 'ready', form: localForm, revision: 3, dirty: true }); await p.save(); assert.equal(writes, 1); assert.equal(p.data.form.body, localForm.body); assert.equal(p.data.revision, 3); assert.equal(p.data.conflict.latest.revision, 9);
  });
  await test('上传中可继续写正文，失败重试沿用原请求并在最近的正文光标处插图，插图成功只提示一次', async () => {
    const gate = deferred();
    const requests = [];
    const toasts = [];
    const p = page('pages/editor/editor.js', {
      '../../services/member': {
        uploadArticle: async (...args) => {
          requests.push(args);
          if (requests.length === 1) return gate.promise;
          return { url: '/api/v1/media/images/test-photo' };
        }
      },
      '../../utils/operation': { write() {}, remove() {} }
    }, { showToast: (options) => { toasts.push(options.title); } });
    p._epoch = 1;
    p._ownerId = 1;
    p.setData({
      authStatus: 'ready', articleId: 3,
      form: { title: '原题', body: '原文', jobIds: [], majorIds: [], companyIds: [], topicIds: [], sourceLinks: [] },
      uploads: [{ filePath: 'wxfile://fixture.png', requestId: 'original-upload', state: 'waiting', error: '' }]
    });
    const uploading = p.uploadWaiting();
    assert.equal(p.data.uploading, true);
    p.input({ currentTarget: { dataset: { field: 'body' } }, detail: { value: '上传中写入的正文' } });
    assert.equal(await p.save(), false);
    gate.reject(new Error('network'));
    await uploading;
    assert.equal(p.data.uploads[0].state, 'failed');
    assert.deepEqual(toasts, []);
    p.rememberBodyCursor({ detail: { cursor: 3 } });
    await p.retryUpload({ currentTarget: { dataset: { index: 0 } } });
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(p.data.uploads[0].state, 'done');
    assert.equal(p.data.form.body, '上传中\n\n![图片](/api/v1/media/images/test-photo)\n\n写入的正文');
    assert.deepEqual(toasts, ['图片已插入正文']);
  });
  await test('发布网络不确定时重试保留同一键和修订，不再次保存草稿', async () => {
    const calls = []; const op = { expectedRevision: 2, requestId: 'preserved-key' }; const p = page('pages/editor/editor.js', { '../../services/member': { publish: async (id, body) => { calls.push({ id, body: structuredClone(body) }); throw new Error('network'); } }, '../../utils/operation': { write() {}, remove() {} } }); p._epoch = 1; p.setData({ articleId: 1, authStatus: 'ready', pendingPublish: op }); await p.retryPublish(); await p.retryPublish(); assert.equal(calls.length, 2); assert.deepEqual(calls[0], calls[1]); assert.equal(p.data.pendingPublish.requestId, 'preserved-key');
  });
  await test('创建网络不确定后继续沿用创建键，不产生第二个草稿键', async () => {
    let saved = null, ids = []; const p = page('pages/workspace/workspace.js', { '../../services/member': { create: async (id) => { ids.push(id); throw new Error('network'); } }, '../../utils/operation': { read: () => saved, write: (_, v) => { saved = v; }, uuid: () => 'one-key' } }); p._epoch = 1; p.setData({ authStatus: 'ready' }); await p.create(); await p.create(); assert.deepEqual(ids, ['one-key', 'one-key']);
  });
  await test('评论不确定时冻结原正文、回复和图片列表，重试内容完全一致', async () => {
    const calls = []; const p = page('pages/comments/comments.js', { '../../services/member': { comment: async (id, body) => { calls.push(structuredClone(body)); throw new Error('network'); } }, '../../utils/operation': { uuid: () => 'one-key', write() {} } }); p._epoch = 1; p.setData({ articleId: 1, authStatus: 'ready', body: '<script>literal</script>', replyTo: { commentId: 5 }, uploads: [{ state: 'done', image: { imageId: 'image' } }] }); await p.send(); p.input({ detail: { value: 'changed' } }); await p.send(); assert.deepEqual(calls[0], calls[1]); assert.equal(calls[1].body, '<script>literal</script>');
  });
  await test('编辑块重排仅处理简单内容，复杂Markdown和原始正文不丢失', () => {
    const editor = require('../utils/editor-content'); const complex = '# title\n\n```js\nconst a = 1;\n\nrun();\n```\n\n- nested\n  - list'; assert.equal(editor.blocks(complex), null); assert.equal(editor.moveBlock(complex, 0, 1), complex);
    const simple = 'first\n\n![图片](/api/v1/media/images/id)\n\nlast'; assert.equal(editor.blocks(simple).length, 3); assert.equal(editor.moveBlock(simple, 0, 1), '![图片](/api/v1/media/images/id)\n\nfirst\n\nlast');
  });
  await test('阅读预览保留各自位置，发布文章步骤保留缺项并定位编辑字段', () => {
    const moves = [];
    const p = page('pages/editor/editor.js', {}, { pageScrollTo: (target) => moves.push(target) });
    const form = { title: '实习经验', body: '写到一半的正文', jobIds: [], majorIds: [11], experienceStage: '大三暑假', sourceType: 'FIRST_HAND' };
    p.setData({ form, authStatus: 'ready' });
    p.onPageScroll({ scrollTop: 210 });
    p.showPreview();
    assert.equal(p.data.preview, true);
    assert.equal(p.data.detailsOpen, false);
    assert.equal(p.data.publishIssues.length, 0);
    p.onPageScroll({ scrollTop: 320 });
    p.showWriting();
    assert.equal(moves.at(-1).scrollTop, 210);
    // 点「发布」进入发布信息步骤：缺项照常列出，最终发布按钮始终可见。
    p.openPublish();
    assert.equal(p.data.detailsOpen, true);
    assert.equal(p.data.preview, false);
    assert.ok(p.data.publishIssues.some((issue) => issue.label === '选择岗位'));
    p.onPageScroll({ scrollTop: 600 });
    p.toggleMoreDetails();
    p.showWriting();
    assert.equal(p.data.detailsOpen, false);
    assert.equal(p.data.moreDetailsOpen, true);
    assert.equal(moves.at(-1).scrollTop, 210);
    p.showPreview();
    assert.equal(moves.at(-1).scrollTop, 320);
    p.openPublish();
    assert.equal(p.data.detailsOpen, true);
    assert.ok(p.data.publishIssues.some((issue) => issue.label === '选择岗位'));
    p.completePublishDetails({ currentTarget: { dataset: { target: 'draft-tags-jobIds' } } });
    assert.equal(p.data.preview, false);
    assert.equal(p.data.detailsOpen, true);
    assert.equal(moves.at(-1).selector, '#draft-tags-jobIds');
    assert.equal(p.data.form.body, form.body);
    p.setData({ form: { ...form, jobIds: [3] }, catalog: { jobs: [{ id: 3, name: 'Java 后端' }, { id: 4, name: '前端' }], majors: [{ id: 11, name: '计算机科学与技术' }], companies: [], topics: [{ id: 22, name: '笔试' }] } });
    p.updateForm(p.data.form, false);
    p.openPublish();
    assert.equal(p.data.detailsOpen, true);
    assert.equal(p.data.publishIssues.length, 0);
    assert.equal(p.data.publicationTags, 'Java 后端 · 计算机科学与技术');
  });
  await test('点发布才校验：未达要求的行标红抖动，补齐后自动摘掉', () => {
    const moves = [];
    const p = page('pages/editor/editor.js', {}, { pageScrollTo: (target) => moves.push(target) });
    const form = { title: '', body: '写到一半的正文', summary: '', jobIds: [], majorIds: [], companyIds: [], topicIds: [], experienceStage: '', sourceType: null, sourceNote: '', sourceLinks: [] };
    p.setData({ form, authStatus: 'ready', catalog: { jobs: [{ id: 3, name: '前端开发' }], majors: [{ id: 11, name: '软件工程' }], companies: [], topics: [] } });
    p.updateForm(form, false);
    p.openPublish();
    // 没点发布之前不标红，发布按钮始终可见。
    assert.equal(Object.keys(p.data.invalidFields).length, 0);
    assert.equal(p.data.error, '');
    p.requestPublish();
    assert.ok(p.data.invalidFields['draft-title']);
    assert.ok(p.data.invalidFields['draft-tags-jobIds']);
    assert.equal(p.data.tagGroups[0].invalid, true);
    assert.equal(p.data.shakeClass, 'shake-b');
    assert.equal(moves.at(-1).selector, '#row-content');
    assert.match(p.data.error, /未达到要求/);
    // 补齐标题后标红自动摘掉，再次点发布时抖动变体交替以便重播。
    p.input({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '实习经验' } });
    assert.equal(p.data.invalidFields['draft-title'], undefined);
    assert.ok(p.data.invalidFields['draft-tags-jobIds']);
    p.requestPublish();
    assert.equal(p.data.shakeClass, 'shake-a');
    assert.equal(moves.at(-1).selector, '#draft-tags-jobIds');
    // 内容来源改为可点选胶囊，不再依赖下拉；选「资料整理」后来源说明变为必选。
    p.chooseSource({ currentTarget: { dataset: { type: 'CURATED' } } });
    assert.equal(p.data.form.sourceType, 'CURATED');
    p.requestPublish();
    assert.ok(p.data.invalidFields['draft-source-note']);
  });
  await test('发布标签支持关键词推荐、回车创建自定义标签并按芯片单独移除', async () => {
    const apiCalls = []; let scrolledTo;
    const p = page('pages/editor/editor.js', {
      '../../services/member': { call: async (path, method, body) => { apiCalls.push([path, method, body]); return { id: 9, name: body.name }; } }
    }, { pageScrollTo: ({ selector }) => { scrolledTo = selector; } });
    const form = { title: '经验', body: '正文', summary: '', jobIds: [], majorIds: [11], companyIds: [], topicIds: [], experienceStage: '大三', sourceType: 'FIRST_HAND', sourceNote: '', sourceLinks: [] };
    p._epoch = 1;
    p.setData({ authStatus: 'ready', catalog: { jobs: [{ id: 1, name: 'Java 后端' }, { id: 3, name: '前端开发' }], majors: [{ id: 11, name: '软件工程' }], companies: [], topics: [{ id: 21, name: '面试' }, { id: 22, name: '笔试' }] }, form });
    p.updateForm(form, false);
    const group = (field) => p.data.tagGroups.find((item) => item.field === field);
    assert.deepEqual(group('jobIds').suggestions.map((tag) => tag.name), ['Java 后端', '前端开发']);
    p.selectTag({ currentTarget: { dataset: { field: 'jobIds', id: 1 } } });
    assert.deepEqual(p.data.form.jobIds, [1]);
    assert.deepEqual(group('jobIds').chosen.map((tag) => tag.name), ['Java 后端']);
    assert.deepEqual(group('jobIds').suggestions.map((tag) => tag.name), ['前端开发']);
    p.customTagInput({ currentTarget: { dataset: { field: 'jobIds' } }, detail: { value: '算法' } });
    assert.equal(group('jobIds').suggestions.length, 0);
    assert.equal(group('jobIds').canCreate, true);
    await p.submitCustomTag({ currentTarget: { dataset: { field: 'jobIds' } } });
    assert.deepEqual(JSON.parse(JSON.stringify(apiCalls)), [['/me/tags', 'POST', { kind: 'JOB', name: '算法' }]]);
    assert.deepEqual(p.data.form.jobIds, [1, 9]);
    assert.equal(group('jobIds').draft, '');
    assert.deepEqual(group('jobIds').chosen.map((tag) => tag.name), ['Java 后端', '算法']);
    p.customTagInput({ currentTarget: { dataset: { field: 'jobIds' } }, detail: { value: 'Java 后端' } });
    assert.equal(group('jobIds').canCreate, false);
    p.removeTag({ currentTarget: { dataset: { field: 'jobIds', id: 1 } } });
    assert.deepEqual(p.data.form.jobIds, [9]);
    assert.deepEqual(group('jobIds').chosen.map((tag) => tag.name), ['算法']);
    p.setData({ detailsOpen: true });
    p.requestPublish();
    assert.equal(scrolledTo, '#draft-tags-jobIds');
    p.customTagInput({ currentTarget: { dataset: { field: 'jobIds' } }, detail: { value: '' } });
    p.customTagInput({ currentTarget: { dataset: { field: 'topicIds' } }, detail: { value: '校招' } });
    p.requestPublish();
    assert.equal(scrolledTo, '#draft-tags-topicIds');
    assert.equal(p.data.moreDetailsOpen, true);
    assert.match(group('topicIds').error, /清空输入/);
    assert.equal(apiCalls.length, 1);
  });
  await test('发布请求先保存请求键，结果未知后重试校验回执才出现公开入口', async () => {
    const commands = [];
    const form = { title: '实习经验', body: '完整正文', jobIds: [3], majorIds: [11], experienceStage: '大三暑假', sourceType: 'FIRST_HAND' };
    let confirm;
    let calls = 0;
    const p = page('pages/editor/editor.js', {
      '../../services/member': { publish: async (id, request) => { commands.push(['publish', request.requestId]); calls += 1; return { articleId: calls === 1 ? 999 : id, versionId: 1, revision: 4 }; } },
      '../../utils/operation': { uuid: () => 'one-publish-key', write: (_, data) => commands.push(['checkpoint', data.pendingPublish.requestId]), remove: (scope) => commands.push(['remove', scope]) }
    }, { showModal: ({ success }) => { confirm = success; }, pageScrollTo() {}, navigateTo: ({ url }) => commands.push(['navigate', url]) });
    p._ownerId = 1;
    p._epoch = 1;
    p.setData({ form, articleId: 10, revision: 3, authStatus: 'ready' });
    p.openPublish();
    p.requestPublish();
    await confirm({ confirm: true });
    p.viewPublished();
    assert.equal(p.data.publishReceipt, null);
    assert.equal(p.data.pendingPublish.requestId, 'one-publish-key');
    await p.retryPublish();
    p.viewPublished();
    assert.equal(p.data.publishReceipt.articleId, 10);
    assert.equal(p.data.pendingPublish, null);
    assert.deepEqual(commands, [['checkpoint', 'one-publish-key'], ['publish', 'one-publish-key'], ['publish', 'one-publish-key'], ['remove', 'draft:10'], ['navigate', '/pages/article-detail/article-detail?id=10']]);
  });
  await test('作品筛选请求后端状态，从第一页开始且历史经验入口保留后续分页', async () => {
    const requests = [];
    const drafts = { articleId: 1, revision: 0, state: 'DRAFT', updatedAt: '2026-12-09T08:00:00Z' };
    const published = { ...drafts, articleId: 2, state: 'PUBLISHED' };
    const p = page('pages/workspace/workspace.js', {
      '../../services/member': { owned: async (page, size, state) => {
        requests.push([page, size, state]);
        return { items: [page === 1 ? drafts : published], page, size, total: state ? 1 : 21 };
      } },
      '../../utils/operation': { read: () => null }
    });
    p.setData({ authStatus: 'ready', filter: 'EXPERIENCES' });
    await p.load(true);
    assert.equal(p.data.visibleItems.length, 0);
    assert.equal(p.data.hasMore, true);
    await p.more();
    assert.equal(p.data.visibleItems[0].articleId, 2);
    await p.filter({ currentTarget: { dataset: { filter: 'DRAFT' } } });
    assert.equal(p.data.visibleItems[0].articleId, 1);
    assert.equal(p.data.hasMore, false);
    assert.deepEqual(requests, [[1, 20, undefined], [2, 20, undefined], [1, 20, 'DRAFT']]);
  });
  await test('跳过或离开恢复提示时不覆盖本机副本，离开保护只跟随未保存状态变化', () => {
    const writes = [], alerts = [];
    const p = page('pages/editor/editor.js', { '../../utils/operation': { write: (...args) => writes.push(args), remove() {} } }, { enableAlertBeforeUnload: () => alerts.push('on'), disableAlertBeforeUnload: () => alerts.push('off') });
    p._ownerId = 1;
    p.setData({ articleId: 2, authStatus: 'ready', form: { body: 'cloud' }, recovery: { form: { body: 'local' } } });
    p.onHide(); assert.equal(writes.length, 0); assert.equal(p.editable(), false);
    p.keepServer(); assert.equal(writes[0][0], 'backup:2'); assert.equal(writes[0][1].form.body, 'local');
    p.setData({ dirty: true }); p.syncLeaveAlert(); p.syncLeaveAlert();
    p.setData({ dirty: false }); p.syncLeaveAlert(); p.syncLeaveAlert();
    assert.deepEqual(alerts, ['on', 'off']);
  });
  await test('邮箱精确域名与Unicode密码字节校验，不截断或trim密码', () => {
    const v = require('../utils/validation'); assert.equal(v.email(' Test+1@stu.hzcu.edu.cn '), 'test+1@stu.hzcu.edu.cn'); assert.equal(v.email(' Prof.Wang+cs@HZCU.EDU.CN '), 'prof.wang+cs@hzcu.edu.cn'); assert.equal(v.email('a@stu.hzcu.edu.cn.evil'), ''); assert.equal(v.email('a@hzcu.edu.cn.evil'), ''); assert.equal(v.email('a@mail.hzcu.edu.cn'), ''); assert.equal(v.email('a..b@stu.hzcu.edu.cn'), ''); assert.equal(v.email('a..b@hzcu.edu.cn'), ''); assert.equal(v.password('中'.repeat(25)), false); assert.equal(v.password(' 123456 '), true); assert.equal(v.password('😀'.repeat(19)), false);
  });
  await test('会话到期会主动通知页面清空，而不是等待下一次请求', async () => {
    const e = environment(); let expired = false; e.session.subscribe((event) => { if (event.reason === 'expired') expired = true; }); e.session.accept({ ...login(), expiresAt: new Date(Date.now() + 30).toISOString() }); await new Promise((resolve) => setTimeout(resolve, 65)); assert.equal(expired, true); assert.equal(e.session.token(), '');
  });
  await test('评论不确定后目标404仍保留原键，不静默转为一次新评论', async () => {
    let calls = 0; const p = page('pages/comments/comments.js', { '../../services/member': { comment: async () => { if (++calls === 1) throw new Error('network'); throw { status: 404, message: 'unavailable' }; } }, '../../utils/operation': { uuid: () => 'one-key', write() {} } }); p._epoch = 1; p.setData({ articleId: 1, authStatus: 'ready', body: 'retain' }); await p.send(); await p.send(); assert.equal(p.data.pendingComment.requestId, 'one-key'); assert.equal(p.data.commentUncertain, true);
  });
  await test('原生选图器返回触发onShow不会丢弃文章/评论已选图片', async () => {
    for (const relative of ['pages/editor/editor.js', 'pages/comments/comments.js']) {
      const choosing = deferred(); let entered = 0;
      const p = page(relative, { '../../services/media': { choose: () => choosing.promise, validate: async (f) => f }, '../../utils/member-page': { enter: async () => { entered += 1; p._epoch += 1; return true; }, errorText: (e) => e.message }, '../../utils/operation': { uuid: () => 'image-key', write() {} } });
      p._epoch = 1; p.setData({ articleId: 1, authStatus: 'ready', form: { body: 'keep' } }); p.uploadWaiting = async () => {}; p.upload = async () => {};
      const selecting = p.chooseImages(); await p.onShow(); choosing.resolve([{ tempFilePath: 'wxfile://test.png', size: 12 }]); await selecting;
      assert.equal(entered, 0); assert.equal(p.data.uploads.length, 1); assert.equal(p._choosingMedia, false);
    }
  });
  await test('登录返回路径只解码一次，保留原阅读/编辑目标', () => { const p = page('pages/account/account.js', {}); p.onLoad({ returnTo: encodeURIComponent('/pages/article-detail/article-detail?id=123') }); assert.equal(p.returnTo, '/pages/article-detail/article-detail?id=123'); p.onUnload(); });
  await test('资料修订冲突保留本机输入，用户选择之前不改变修订或重写', async () => {
    let writes = 0; const latest = { revision: 2, nickname: 'server', majorId: null, currentStage: 'UNSET', bio: '' };
    const p = page('pages/profile/profile.js', { '../../services/member': { saveProfile: async () => { writes += 1; throw { code: 'REVISION_CONFLICT', message: 'conflict' }; }, profile: async () => latest } }); p._epoch = 1; p.setData({ authStatus: 'ready', profile: { ...latest, revision: 0 }, contact: { revision: 0 }, nickname: 'local', bio: 'local bio' }); await p.save({ currentTarget: { dataset: { kind: 'profile' } } }); assert.equal(writes, 1); assert.equal(p.data.nickname, 'local'); assert.equal(p.data.profile.revision, 0); assert.equal(p.data.conflict.latest.revision, 2);
  });
  await test('投币成功刷新状态时释放按钮锁，重试只发送原金额与键', async () => {
    const sent = []; const p = page('pages/article-detail/article-detail.js', { '../../services/member': { coin: async (...args) => { sent.push(args); } }, '../../services/articles': { getArticle: () => ({ promise: Promise.resolve({ effectiveCoins: 1 }) }) }, '../../utils/operation': { remove() {} } }); p.memberRound = 1; p.refreshMember = () => { p.memberRound += 1; }; p.setData({ articleId: 1, article: {}, pendingCoin: { amount: 1, requestId: 'original-key' } }); await p.submitCoins(); assert.equal(p.data.busyAction, ''); assert.equal(p.data.pendingCoin, null); assert.deepEqual(sent[0], [1, 1, 'original-key']); assert.equal(p.data.article.effectiveCoins, 1);
  });
  await test('硬币选择与确认期间重复点击不会叠加弹窗', () => {
    const sheets = [], confirmations = [];
    const p = page('pages/article-detail/article-detail.js', {}, { showActionSheet: (args) => sheets.push(args), showModal: (args) => confirmations.push(args) });
    p.memberRound = 1; p.setData({ authenticated: true, coinState: { eligible: true, remaining: 2 }, wallet: { balance: 2 } });
    p.coins(); p.coins(); assert.equal(sheets.length, 1);
    sheets[0].success({ tapIndex: 0 }); p.coins(); assert.equal(confirmations.length, 1); assert.equal(sheets.length, 1);
    confirmations[0].success({ confirm: false }); assert.equal(p.data.coinChoosing, false);
    p.coins(); assert.equal(sheets.length, 2);
  });
  await test('阅读登录返回等待互动加载后才按章节位置复位', async () => {
    const opened = [], moved = [];
    const p = page('pages/article-detail/article-detail.js', { '../../utils/member-page': { login: () => opened.push(true) } }, { nextTick: (callback) => callback() });
    const reading = deferred();
    p.selectComponent = () => ({ capturePosition: (scrollTop) => ({ scrollTop, headingId: 10, offset: 44 }), restorePosition: (value) => moved.push(value) });
    p.refreshMember = () => reading.promise;
    p._scrollTop = 700;
    p.setData({ status: 'ready' });
    p.login(); p.login(); assert.equal(opened.length, 1);
    const returning = p.onShow(); assert.equal(moved.length, 0);
    reading.resolve(); await returning;
    assert.equal(moved[0].headingId, 10); assert.equal(moved[0].offset, 44);
  });
  await test('收藏重复点击只发一次写入，服务端回读完成后解除锁', async () => {
    const mutation = deferred(), readback = deferred();
    let writes = 0;
    const p = page('pages/article-detail/article-detail.js', { '../../services/member': { favorite: () => { writes += 1; return mutation.promise; }, interaction: () => readback.promise } });
    p.memberRound = 1; p.setData({ articleId: 2, authenticated: true, interaction: { favorited: false, liked: false } });
    const event = { currentTarget: { dataset: { kind: 'favorite' } } };
    const first = p.toggleInteraction(event); await p.toggleInteraction(event);
    mutation.resolve({ favorited: true }); await tick();
    assert.equal(writes, 1); assert.equal(p.data.busyAction, 'favorite');
    readback.resolve({ favorited: true, liked: false }); await first;
    assert.equal(p.data.busyAction, ''); assert.equal(p.data.interaction.favorited, true);
  });
  await test('我的通知摘要忽略晚到的旧请求和退出后的结果', async () => {
    const requests = [];
    const p = page('pages/me/me.js', { '../../services/member': {
      call: (...args) => {
        assert.equal(args[0], '/me/notifications');
        assert.equal(args[2].size, 1);
        const request = deferred(); requests.push(request); return request.promise;
      }
    } });
    p._epoch = 1;
    const older = p.loadUnread(), newer = p.loadUnread();
    requests[1].resolve({ unreadCount: 2, items: [{ message: '最新通知' }] });
    await newer;
    requests[0].resolve({ unreadCount: 6, items: [{ message: '旧通知' }] });
    await older;
    assert.equal(p.data.notificationPreview, '最新通知');
    assert.equal(p.data.unreadCount, 2);
    const signingOut = p.loadUnread();
    p._epoch += 1;
    p.setData({ unreadCount: null, notificationPreview: '' });
    requests[2].resolve({ unreadCount: 3, items: [{ message: '已退出的通知' }] });
    await signingOut;
    assert.equal(p.data.notificationPreview, '');
    assert.equal(p.data.unreadCount, null);
  });
  await test('我的首屏按服务器资格提示奖励，返回重读并分开处理接口失败与分页计数', async () => {
    let awarded = false;
    let noticeFailed = false;
    let walletFailed = false;
    const p = page('pages/me/me.js', {
      '../../utils/member-page': { enter: async (target, tab, options) => {
        assert.equal(tab, 'me');
        assert.equal(options.retainReady, true);
        target._epoch = (target._epoch || 0) + 1;
        target.setData({ authStatus: 'ready' });
        return true;
      } },
      '../../services/articles': { getCatalog: () => ({ promise: Promise.resolve({ majors: [{ id: 1, name: '软件工程' }] }) }) },
      '../../services/member': {
        profile: async () => ({ nickname: '用于验证窄屏省略的很长的昵称', majorId: 1, currentStage: 'ENROLLED' }),
        owned: async () => ({ total: 30, items: [{ state: 'DRAFT' }] }),
        favorites: async () => ({ total: 0 }),
        wallet: async () => { if (walletFailed) throw new Error('offline'); return { balance: 5, receivedContribution: 12 }; },
        rewards: async () => ({ login: { eligible: !awarded, claimed: awarded }, reading: { eligible: false, claimed: false } }),
        call: async () => { if (noticeFailed) throw new Error('offline'); return { unreadCount: awarded ? 0 : 2, items: [{ message: '回复', readAt: awarded ? 'now' : null }] }; }
      }
    });
    await p.onShow();
    assert.equal(p.data.rewardHint, '登录奖励可领取');
    assert.equal(p.data.notificationPreview, '回复');
    assert.equal(p.data.wallet.receivedContribution, 12);
    assert.equal(p.data.longNickname, true);
    assert.deepEqual(structuredClone(p.data.counts), { articles: null, drafts: null, favorites: 0 });
    awarded = true;
    noticeFailed = true;
    await p.onShow();
    assert.equal(p.data.rewardHint, '');
    assert.equal(p.data.notificationError, true);
    assert.equal(p.data.wallet.balance, 5);
    noticeFailed = false;
    await p.retryNotifications();
    assert.equal(p.data.notificationError, false);
    assert.equal(p.data.unreadCount, 0);
    assert.equal(p.data.notificationPreview, '');
    walletFailed = true;
    await p.onShow();
    assert.equal(p.data.walletUnavailable, true);
    assert.equal(p.data.wallet, null);
    assert.equal(p.data.notificationError, false);
  });
  await test('受限状态只允许读取本人通知，创作入口准确传递筛选', async () => {
    const requests = [];
    const paths = [];
    const globalData = {};
    const p = page('pages/me/me.js', {
      '../../utils/member-page': { enter: async () => false },
      '../../services/session': { reason: () => 'restricted', personalToken: () => 'retained' },
      '../../services/member': { call: async (path) => { requests.push(path); return { unreadCount: 0, items: [] }; } }
    }, { switchTab: (options) => paths.push(options), showToast() {} }, { getApp: () => ({ globalData }) });
    await p.onShow();
    assert.equal(p.data.authStatus, 'limited');
    assert.deepEqual(requests, ['/me/notifications']);
    assert.equal(p.data.rewardHint, '');
    p.setData({ authStatus: 'ready' });
    p.workspace({ currentTarget: { dataset: { filter: 'DRAFT' } } });
    assert.equal(globalData.workspaceFilter, 'DRAFT');
    assert.equal(paths[0].url, '/pages/workspace/workspace');
    paths[0].fail();
    assert.equal(globalData.workspaceFilter, undefined);
    p.workspace({ currentTarget: { dataset: { filter: 'EXPERIENCES' } } });
    assert.equal(globalData.workspaceFilter, 'EXPERIENCES');
  });
  await test('我的同会话核验避免闪烁，换账号时先隐藏旧资料', async () => {
    const verification = [deferred(), deferred()];
    let index = 0;
    let owner = 42;
    const access = load('utils/member-page.js', {
      '../services/session': { token: () => 'active', userId: () => owner },
      '../services/account': { verify: () => verification[index++].promise }
    });
    const p = {
      _ownerId: 42, _privateBlank: { profile: null },
      data: { authStatus: 'ready', profile: {nickname: '旧账号'} },
      setData(patch) { Object.assign(this.data, patch); }
    };
    const returned = access.enter(p, 'me', { retainReady: true });
    assert.equal(p.data.authStatus, 'ready');
    verification[0].resolve({ userId: 42 });
    assert.equal(await returned, true);
    owner = 84;
    const switched = access.enter(p, 'me', { retainReady: true });
    assert.equal(p.data.authStatus, 'checking');
    assert.equal(p.data.profile, null);
    verification[1].resolve({ userId: 84 });
    assert.equal(await switched, true);
    assert.equal(p._ownerId, 84);
    assert.equal(p.data.profile, null);
  });
  await test('通知刷新错误保留列表，详情打开后凭回执更新同一条未读', async () => {
    const calls = [];
    const sent = [];
    let navigation;
    const p = page('pages/notifications/notifications.js', { '../../services/member': { call: async (...args) => { calls.push(args); if (args[1] === 'GET') throw new Error('offline'); return { readAt: 'now' }; } } }, { navigateTo: (opts) => {
      navigation = opts;
      assert.equal(opts.url, '/pages/notification-detail/notification-detail');
      opts.success({ eventChannel: { emit: (name, payload) => sent.push({ name, payload }) } });
      opts.complete();
    } });
    p._epoch = 1;
    p.setData({ authStatus: 'ready', loaded: true, unreadCount: 1, items: [{ id: 3, url: '/pages/certification/certification?appealId=7', readAt: null }] });
    await p.load(1); assert.equal(p.data.items.length, 1); assert.equal(p.data.loaded, true);
    p.open({ currentTarget: { dataset: { id: 3 } } });
    assert.equal(calls.length, 1);
    assert.equal(sent[0].payload.url, '/pages/certification/certification?appealId=7');
    await navigation.events.markNotificationRead();
    assert.equal(sent[1].payload.readAt, 'now');
    assert.equal(calls[1][0], '/me/notifications/3/read'); assert.equal(p.data.items[0].readAt, 'now'); assert.equal(p.data.unreadCount, 0);
  });
  await test('通知详情可重试已读，退出后清空详情并忽略晚到事件', () => {
    const handlers = new Map(), sent = [], routes = [];
    let active = true, generation = 1, subscriber;
    const session = {
      personalToken: () => active ? 'demo' : '', version: () => generation,
      subscribe: (fn) => { subscriber = fn; return () => {}; }
    };
    const p = page('pages/notification-detail/notification-detail.js', { '../../services/session': session, '../../utils/member-page': {
      attach: (page, blank) => { subscriber = () => page.setData({ ...blank, authStatus: 'guest' }); },
      enterPersonal: (page) => { page.setData({ authStatus: 'ready' }); return true; }, leave() {}
    } }, { navigateTo: ({ url, complete }) => { routes.push(url); complete(); } });
    p.getOpenerEventChannel = () => ({
      on: (name, fn) => handlers.set(name, fn), off: (name) => handlers.delete(name),
      emit: (name) => sent.push(name)
    });
    p.onLoad();
    const notice = { id: 8, action: '查看评论', url: '/pages/comments/comments?id=32&root=45&comment=45' };
    handlers.get('notificationDetails')(notice);
    assert.equal(p.data.reading, true);
    handlers.get('notificationReadStatus')({ error: 'offline' });
    assert.equal(p.data.readError, 'offline');
    p.read();
    assert.deepEqual(sent, ['markNotificationRead', 'markNotificationRead']);
    handlers.get('notificationReadStatus')({ readAt: 'now' });
    assert.equal(p.data.notice.readAt, 'now');
    p.open();
    assert.deepEqual(routes, [notice.url]);
    active = false; generation += 1; subscriber();
    handlers.get('notificationDetails')(notice);
    assert.equal(p.data.notice, null);
    p.onUnload();
    assert.equal(handlers.size, 0);
  });
  await test('既有复杂Markdown进入只读预览，完整原文保留且不能被轻量编辑覆盖', () => {
    const p = page('pages/editor/editor.js', {}); const body = '# original\n\n```cpp\n<int> keep;\n```\n\n- list'; const draft = { articleId: 1, revision: 3, state: 'DRAFT', content: { title: 'complex', summary: '', body, tags: { jobIds: [1], majorIds: [11], companyIds: [], topicIds: [] }, experienceStage: '', sourceType: null, sourceNote: '', sourceLinks: [] } }; p.setData({ authStatus: 'ready' }); p.applyDraft(draft); assert.equal(p.data.complexSource, true); assert.equal(p.data.preview, true); assert.equal(p.data.readOnly, true); p.input({ currentTarget: { dataset: { field: 'body' } }, detail: { value: 'overwrite' } }); assert.equal(p.data.form.body, body);
  });
  await test('通知未读分段保留分页，标记成功才从当前未读列表移除', async () => {
    const calls = [];
    const p = page('pages/notifications/notifications.js', { '../../services/member': { call: async (...args) => {
      calls.push(args);
      if (args[1] === 'GET') return { page: 2, total: 35, unreadCount: 3, items: [{ id: 3, readAt: null }, { id: 4, readAt: 'before' }] };
      if (calls.length === 2) throw new Error('offline');
      return { readAt: 'now' };
    } } });
    p._epoch = 1;
    p.setData({ authStatus: 'ready' });
    await p.load(2);
    p.selectFilter({ currentTarget: { dataset: { filter: 'unread' } } });
    assert.equal(calls.length, 1);
    assert.equal(p.data.page, 2);
    assert.equal(p.data.pageUnreadCount, 1);
    await p.markRead(3);
    assert.equal(p.data.pageUnreadCount, 1);
    assert.equal(p.data.unreadCount, 3);
    await p.markRead(3);
    assert.equal(p.data.pageUnreadCount, 0);
    assert.equal(p.data.unreadCount, 2);
    assert.equal(p.data.items.length, 2);
    assert.equal(p.data.filter, 'unread');
  });

  await test('通知分页失败保留当前筛选，重试继续请求失败的目标页', async () => {
    const pages = [];
    const p = page('pages/notifications/notifications.js', { '../../services/member': { call: async (_route, _method, query) => {
      pages.push(query.page);
      if (pages.length === 2) throw new Error('offline');
      return { page: query.page, total: 25, unreadCount: 2, items: [] };
    } } });
    p._epoch = 1;
    p.setData({ authStatus: 'ready', filter: 'unread' });
    await p.load(1);
    await p.load(2);
    assert.equal(p.data.page, 1);
    await p.retry();
    assert.deepEqual(pages, [1, 2, 2]);
    assert.equal(p.data.page, 2);
    assert.equal(p.data.filter, 'unread');
  });
  await test('我的奖励入口独立打开奖励区，钱包卡片仍打开概览', () => {
    const routes = [];
    const p = page('pages/me/me.js', {}, { navigateTo: ({url}) => routes.push(url) });
    p.rewards();
    p.wallet();
    assert.deepEqual(routes, ['/pages/wallet/wallet?section=rewards', '/pages/wallet/wallet']);
  });
  await test('钱包分区加载与重试独立，账目分页失败重试保留快照', async () => {
    const requests = [];
    let failLedger = true;
    const rewards = { serverTime: new Date().toISOString(), rules: { readingSeconds: 180 }, reading: { claimed: false }, readingSessions: [] };
    const p = page('pages/wallet/wallet.js', {
      '../../utils/member-page': { attach() {}, errorText: (error) => error.message },
      '../../services/member': {
        wallet: async () => { requests.push('balance'); return { balance: 12 }; },
        rewards: async () => { requests.push('rewards'); return rewards; },
        ledger: async (page, snapshot) => {
          requests.push([page, snapshot]);
          if (failLedger) throw new Error('offline');
          return { page, snapshot: 81, total: 2, items: [{eventId: page}] };
        }
      }
    });
    p.onLoad({ section: 'rewards' });
    p._epoch = 1;
    p.setData({ authStatus: 'ready' });
    await p.load();
    assert.equal(p.data.rewardsFirst, true);
    assert.equal(p.data.wallet.balance, 12);
    assert.equal(p.data.rewards.duration, '3 分钟');
    assert.equal(p.data.areas.ledger.error, 'offline');
    const retry = { currentTarget: { dataset: { area: 'ledger' } } };
    failLedger = false;
    await p.retry(retry);
    failLedger = true;
    await p.more();
    assert.equal(p.data.page, 1);
    failLedger = false;
    await p.retry(retry);
    assert.deepEqual(requests, ['balance', 'rewards', [1, null], [1, null], [2, 81], [2, 81]]);
    assert.deepEqual(Array.from(p.data.ledger, row => row.eventId), [1, 2]);
  });
  await test('钱包领取结果未知时复用请求编号，旧回执不会倒退余额', async () => {
    const request = deferred();
    const saved = new Map();
    const keys = [];
    let serverClaimed = false;
    const rewards = () => ({
      businessDate: '2026-12-07', serverTime: new Date().toISOString(), rules: { readingSeconds: 180 },
      login: { claimed: serverClaimed, eligible: !serverClaimed }, reading: { claimed: false }, readingSessions: []
    });
    const p = page('pages/wallet/wallet.js', {
      '../../utils/member-page': { attach() {}, errorText: (error) => error.message },
      '../../utils/operation': { uuid: () => 'same-request', write: (k, v) => saved.set(k, v), remove: (k) => saved.delete(k) },
      '../../services/member': {
        wallet: async () => ({ balance: 18 }),
        rewards: async () => rewards(),
        ledger: async () => ({ page: 1, total: 1, snapshot: 9, items: [{ eventId: 'claim' }] }),
        claimLogin: async (key) => {
          keys.push(key);
          if (keys.length === 1) return request.promise;
          serverClaimed = true;
          return { delta: 2, balanceAfter: 14, businessDate: '2026-12-07' };
        }
      }
    });
    p.onLoad();
    p._epoch = 1;
    p.setData({ authStatus: 'ready', rewards: rewards() });
    const click = { currentTarget: { dataset: { kind: 'login' } } };
    const claiming = p.claim(click);
    await p.claim(click);
    assert.deepEqual(keys, ['same-request']);
    request.reject(new Error('offline'));
    await claiming;
    assert.equal(p.data.pendingLogin.requestId, 'same-request');
    assert.equal(saved.size, 1);
    await p.claim(click);
    assert.deepEqual(keys, ['same-request', 'same-request']);
    assert.equal(p.data.pendingLogin, null);
    assert.equal(p.data.rewards.login.claimed, true);
    assert.equal(p.data.wallet.balance, 18);
    assert.equal(p.data.notice, '已确认领取 2 币');
    assert.equal(saved.size, 0);
  });
  await test('奖励未达条件时写明具体差额：登录、阅读计时、未开始与跨日', async () => {
    const noon = Date.parse('2026-12-21T12:00:00+08:00');
    const build = (serverTime, overrides = {}) => Object.assign({
      businessDate: '2026-12-21', serverTime: new Date(serverTime).toISOString(),
      rules: { readingSeconds: 180, loginReward: 2, readingReward: 1 },
      login: { eligible: false, claimed: false }, reading: { eligible: false, claimed: false }, readingSessions: []
    }, overrides);
    const open = async (rewards) => {
      const p = page('pages/wallet/wallet.js', {
        '../../utils/member-page': { attach() {}, errorText: (error) => error.message },
        '../../services/member': {
          wallet: async () => ({ balance: 0 }), rewards: async () => rewards,
          ledger: async () => ({ page: 1, total: 0, snapshot: 1, items: [] })
        }
      });
      p.onLoad(); p._epoch = 1; p.setData({ authStatus: 'ready' });
      await p.load();
      return p;
    };
    const p = await open(build(noon));
    assert.equal(p.data.reasons.loginShort, '需重新登录');
    assert.match(p.data.reasons.login, /重新登录/);
    assert.equal(p.data.reasons.readingShort, '还没开始读');
    assert.match(p.data.reasons.reading, /读满 3 分钟/);
    p.setData({ rewards: build(noon, { readingSessions: [{ sessionId: 's1', articleId: 1, claimableAt: new Date(noon + 130000).toISOString(), requiredSeconds: 180 }] }) });
    p.tick();
    assert.equal(p.data.reasons.readingShort, '还差 2 分 10 秒');
    assert.equal(p.data.reasons.reading, '继续阅读即可领取');
    const claimed = await open(build(noon, { login: { eligible: false, claimed: true }, reading: { eligible: false, claimed: true } }));
    assert.equal(claimed.data.reasons.login, '今天已领取，明天 0 点后可再领');
    assert.equal(claimed.data.reasons.reading, '今天已领取，明天 0 点后可再领');
    const late = Date.parse('2026-12-21T23:58:00+08:00');
    const expired = await open(build(late, { readingSessions: [{ sessionId: 's2', articleId: 2, claimableAt: new Date(late + 180000).toISOString(), requiredSeconds: 180 }] }));
    assert.equal(expired.data.reasons.readingShort, '明天再来');
    assert.match(expired.data.reasons.reading, /明天再来领取/);
  });
  await test('行为限制403保留校园会话，账号认证受限仍清理', async () => {
    const e = environment(); e.session.accept(login()); const sent = [];
    e.wx.request = (o) => { sent.push(o); return { abort() {} }; };
    const transport = load('services/request.js', { '../config/env': e.config, './session': e.session }, { wx: e.wx });
    const blocked = transport.request({ path: '/api/v1/articles/1/comments', method: 'POST', auth: true }).promise;
    sent[0].success({ statusCode: 403, data: { code: 'BEHAVIOR_RESTRICTED' } });
    await assert.rejects(blocked, (error) => error.kind === 'BEHAVIOR');
    assert.ok(e.session.token());
    const own = transport.request({ path: '/api/v1/me/restrictions', auth: true }).promise;
    sent[1].success({ statusCode: 200, data: { code: 'OK', data: { items: [] } } });
    assert.equal((await own).items.length, 0);
    const expired = transport.request({ path: '/api/v1/me', auth: true }).promise;
    sent[2].success({ statusCode: 403, data: { code: 'ACCESS_RESTRICTED' } });
    await assert.rejects(expired); assert.equal(e.session.token(), '');
  });
  await test('举报结果不确定，重开仍使用原对象、说明、图片和幂等键', async () => {
    let saved = null; const sent = [];
    const mocks = {
      '../../services/community': { createCase: async (body) => { sent.push(structuredClone(body)); if (sent.length === 1) throw new Error('network'); return { caseId: 11 }; } },
      '../../utils/member-page': { attach() {}, enter: async (p) => { p._ownerId = 1; p._epoch = 1; p.setData({ authStatus: 'ready' }); return true; }, errorText: (e) => e.message },
      '../../utils/operation': { uuid: () => 'one-key', read: () => saved, write: (_, value) => { saved = structuredClone(value); }, remove: () => { saved = null; } }
    };
    const first = page('pages/feedback-form/feedback-form.js', mocks);
    first.onLoad({ type: 'COMMENT', id: '12' }); await first.onShow();
    first.setData({ category: 'OTHER', description: '原说明', uploads: [{ state: 'done', image: { id: 'fixture-image' } }] });
    await first.submit(); assert.equal(first.data.uncertain, true);
    const second = page('pages/feedback-form/feedback-form.js', mocks);
    second.onLoad({ type: 'COMMENT', id: '12' }); await second.onShow();
    second.input({ detail: { value: '修改不能覆盖原请求' } }); await second.submit();
    assert.deepEqual(sent[1], sent[0]); assert.equal(sent[1].targetId, 12); assert.equal(sent[1].description, '原说明');
    assert.equal(second.data.receipt.caseId, 11); assert.equal(saved, null);
  });
  await test('本人反馈投影只展示提交材料和公开进度，丢弃后台备注与隐藏原文', () => {
    const view = require('../utils/community-view');
    const detail = view.caseDetail({ caseId: 2, kind: 'REPORT', category: 'OTHER', targetType: 'ARTICLE', articleId: 7,
      state: 'CLOSED', description: '本人说明', article: { title: '隐藏标题', body: '隐藏正文' },
      images: [{ id: '12345678-1234-4abc-8abc-123456789abc' }, { id: '../bad' }],
      history: [{ revision: 1, action: 'DECIDE', state: 'CLOSED', outcome: 'ANSWERED', reply: '公开答复', internalNote: '内部备注', actorId: 99 }] });
    assert.equal(detail.targetText, '文章 #7'); assert.equal(detail.images.length, 1); assert.equal(detail.history[0].reply, '公开答复');
    assert.doesNotMatch(JSON.stringify(detail), /隐藏标题|隐藏正文|内部备注|actorId/);
  });
  await test('申诉提交前发现限制版本变化，保留说明且不发送写请求', async () => {
    let writes = 0;
    const p = page('pages/appeals/appeals.js', {
      '../../services/community': { restrictions: async () => ({ items: [{ id: 9, revision: 2, enabled: true, scope: 'COMMENT' }] }), appeals: async () => ({ items: [], page: 1, total: 0 }), appeal: async () => { writes += 1; } },
      '../../utils/operation': { write() {}, remove() {} }
    });
    p._epoch = 1; p._loadedOwner = 4; p.setData({ authStatus: 'ready', loaded: true, selected: { id: 9, revision: 1 }, restrictions: [{ id: 9, revision: 1, enabled: true }], reason: '请复核' });
    await p.submit(); assert.equal(writes, 0); assert.equal(p.data.reason, '请复核'); assert.equal(p.data.selected, null); assert.match(p.data.error, /已变化/);
  });
  await test('删除草稿只带当前修订查询参数，无请求正文', async () => {
    const sent = [];
    const api = load('services/member.js', { './request': { request: (input) => { sent.push(input); return { promise: Promise.resolve({ state: 'DELETED' }) }; } } });
    await api.deleteArticle(12, 3); assert.equal(sent[0].path, '/api/v1/me/articles/12?expectedRevision=3'); assert.equal(sent[0].method, 'DELETE'); assert.equal('data' in sent[0], false);
  });
  await test('作品卡片只留更多入口，编辑、查看与状态操作都从菜单触发', async () => {
    const sheets = [], navigations = [], modals = [];
    let tapIndex = 0;
    const drafts = { articleId: 1, revision: 0, state: 'DRAFT', updatedAt: '2026-12-09T08:00:00Z' };
    const published = { articleId: 2, revision: 1, state: 'PUBLISHED', updatedAt: '2026-12-09T08:00:00Z' };
    const p = page('pages/workspace/workspace.js', {
      '../../services/member': { owned: async () => ({ items: [drafts, published], page: 1, size: 20, total: 2 }) },
      '../../utils/operation': { read: () => null }
    }, {
      showActionSheet: (args) => { sheets.push(args); args.success({ tapIndex }); },
      navigateTo: ({ url }) => navigations.push(url),
      showModal: (args) => modals.push(args)
    });
    p._epoch = 1;
    p.setData({ authStatus: 'ready', filter: 'ALL' });
    await p.load(true);
    const [draft, article] = p.data.visibleItems;
    assert.deepEqual(Array.from(draft.menuItems, (item) => item.label), ['继续编辑', '删除']);
    assert.deepEqual(Array.from(article.menuItems, (item) => item.label), ['继续编辑', '查看公开文章', '下架']);
    p.openActions({ currentTarget: { dataset: { id: 2 } } });
    assert.deepEqual(Array.from(sheets[0].itemList), ['继续编辑', '查看公开文章', '下架']);
    assert.deepEqual(navigations, ['/pages/editor/editor?id=2']);
    tapIndex = 1;
    p.openActions({ currentTarget: { dataset: { id: 2 } } });
    assert.deepEqual(navigations, ['/pages/editor/editor?id=2', '/pages/article-detail/article-detail?id=2']);
    tapIndex = 2;
    p.openActions({ currentTarget: { dataset: { id: 2 } } });
    assert.equal(modals[0].title, '下架这篇经验？');
    const wxml = fs.readFileSync(path.join(root, 'pages/workspace/workspace.wxml'), 'utf8');
    assert.doesNotMatch(wxml, /bindtap="(edit|read)"/);
    assert.doesNotMatch(wxml, /workspace-create-bar/);
    assert.match(wxml, /workspace-fab/);
    assert.match(wxml, /app-icon name="\{\{item\.icon\}\}"/);
  });
  results.forEach((r) => console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}${r.error ? '\n' + r.error : ''}`)); console.log(`\n${results.filter((r) => r.pass).length}/${results.length} member behavior checks passed`); if (results.some((r) => !r.pass)) process.exitCode = 1;
})();
