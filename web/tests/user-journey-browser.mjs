import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const folder = process.env.CAMPUSHUB_UX_FIXTURE;
const base = process.env.CAMPUSHUB_UX_URL;
const comparisonBase = process.env.CAMPUSHUB_UX_BASELINE;
assert(
  folder && /^http:\/\/127\.0\.0\.1:\d+$/.test(base || ""),
  "Use the loopback test fixture",
);
const ready = JSON.parse(await readFile(resolve(folder, "ready.json"), "utf8"));
assert.equal(ready.database, "campushub_test");
assert.equal(ready.transport, "controlled-mailer");
const { password } = JSON.parse(
  await readFile(resolve(folder, "fixture.private.json"), "utf8"),
);
const shotDir = resolve(folder, "journey");
await mkdir(shotDir, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CAMPUSHUB_UX_BROWSER || "msedge",
  headless: true,
});
const checks = [];
const pageErrors = [];
const title = "Java 后端实习准备与投递复盘（隔离测试）";
const prose =
  Array.from(
    { length: 12 },
    (_, i) =>
      "## " +
      (i + 1) +
      " 实习准备阶段\n\n" +
      "记录岗位要求，结合自己的项目梳理接口、数据库、测试和排错经历。".repeat(
        5,
      ) +
      "\n\n- 记录何时投递与复盘\n- 保留可以解释的项目证据",
  ).join("\n\n") + "\n\n隔离演示文章结束。";

function button(page, name) {
  return page.getByRole("button", { name, exact: true });
}
function field(page, name) {
  return page.locator(`input[name="${name}"]`);
}
function address() {
  return "ux-fixture-" + randomUUID().slice(0, 12) + "@stu.hzcu.edu.cn";
}
async function fromInbox(email, purpose) {
  for (let i = 0; i < 30; i++) {
    const value = await readFile(
      resolve(folder, "inbox", email + "." + purpose),
      "utf8",
    ).catch(() => "");
    if (/^[0-9]{6}$/.test(value)) return value;
    await delay(150);
  }
  throw new Error("No mail in the controlled local inbox");
}
async function navigate(page, path) {
  await page.goto(base + "/#" + path);
}
async function compareBefore(width, path, label, authenticatedPage) {
  if (!comparisonBase) return;
  assert.match(comparisonBase, /^http:\/\/127\.0\.0\.1:\d+$/);
  const page = await makePage(width);
  try {
    if (authenticatedPage) {
      const cookies = await authenticatedPage
        .context()
        .cookies(base + "/api/v1/me");
      await page.context().addCookies(cookies);
      await page.goto(comparisonBase + "/#" + path);
      await page.locator("#draft-body").waitFor();
    } else {
      await page.goto(comparisonBase + "/#" + path);
      await page.getByRole("heading", { name: title, level: 1 }).waitFor();
      await page
        .getByRole("heading", { name: "10 实习准备阶段" })
        .scrollIntoViewIfNeeded();
    }
    await shot(page, label);
  } finally {
    await page.context().close();
  }
}
async function pathIs(page, exact) {
  await page.waitForURL((url) => url.hash === "#" + exact);
}
async function makePage(width) {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 1000 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return page;
}
async function shot(page, name) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    name + " horizontal overflow",
  );
  await page.screenshot({ path: resolve(shotDir, name + ".png") });
}
function passed(name) {
  checks.push(name);
  console.log("PASS", name);
}
async function beginRegistration(page, email) {
  await button(page, "注册校园账号").click();
  assert.equal(await field(page, "code").count(), 0);
  assert.equal(await field(page, "password").count(), 0);
  await field(page, "email").fill(email);
  await field(page, "email").press("Enter");
  await field(page, "code").waitFor();
  return fromInbox(email, "REGISTER");
}
async function signIn(page, email, secret, label = "登录校园账号") {
  await field(page, "email").fill(email);
  await field(page, "password").fill(secret);
  await button(page, label).click();
}
async function bearer(email, secret) {
  const response = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: secret }),
  });
  const result = await response.json();
  assert.equal(result.code, "OK");
  assert.equal(result.data.tokenType, "Bearer");
  return result.data.accessToken;
}
async function api(path, token, method = "GET", body = undefined) {
  const response = await fetch(base + "/api/v1" + path, {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(result.code, "OK", path + " " + result.code);
  return result.data;
}

try {
  const author = address();
  const desktop = await makePage(1440);
  await navigate(desktop, "/account?next=%2Fworkspace");
  await button(desktop, "登录并继续创作").click();
  await desktop.getByText("请输入校园邮箱。", { exact: true }).waitFor();
  assert.equal(
    await field(desktop, "email").evaluate((e) => e === document.activeElement),
    true,
  );
  await desktop.getByRole("heading", { name: "校园账号登录" }).click();
  await shot(desktop, "after-login-1440");
  const authorCode = await beginRegistration(desktop, author);
  await field(desktop, "code").fill(authorCode);
  assert.equal(
    await field(desktop, "code").getAttribute("autocomplete"),
    "one-time-code",
  );
  await field(desktop, "password").fill("汉".repeat(25));
  await button(desktop, "注册并登录").click();
  await desktop
    .getByText("密码太长，请缩短后重试。部分字符占用的空间较多。")
    .waitFor();
  assert.equal(
    await field(desktop, "password").evaluate(
      (e) => e === document.activeElement,
    ),
    true,
  );
  await field(desktop, "password").fill(password);
  await button(desktop, "显示密码").click();
  assert.equal(await field(desktop, "password").getAttribute("type"), "text");
  await button(desktop, "隐藏密码").click();
  await field(desktop, "code").fill("");
  await shot(desktop, "after-register-1440");
  await field(desktop, "code").fill(authorCode);
  await button(desktop, "注册并登录").click();
  await pathIs(desktop, "/workspace");
  await button(desktop, "写一篇经验").click();
  await desktop.waitForURL(/#\/editor\/\d+/);
  const articleId = Number(new URL(desktop.url()).hash.split("/").pop());
  const token = await bearer(author, password);
  const catalog = await api("/catalog");
  const editorState = "/editor/" + articleId;
  const chapter = desktop.locator("#draft-body");
  await chapter.fill(prose);
  await desktop
    .getByRole("link", { name: "分类与来源设置", exact: true })
    .click();
  await pathIs(desktop, editorState);
  await desktop.getByText("有修改尚未保存到云端。", { exact: false }).waitFor();
  await button(desktop, "发布检查").click();
  await desktop.getByRole("heading", { name: /发布前还需完成/ }).waitFor();
  const titleIssue = desktop
    .getByRole("region", { name: "发布前检查" })
    .getByRole("button", { name: /标题/ });
  await titleIssue.click();
  assert.equal(
    await desktop
      .locator("#draft-title")
      .evaluate((e) => e === document.activeElement),
    true,
  );
  assert.equal(await chapter.inputValue(), prose);
  await desktop.locator("#draft-title").fill(title);
  await button(desktop, "保存草稿").click();
  await desktop.getByText("已保存到云端", { exact: false }).first().waitFor();
  const saved = await api(`/me/articles/${articleId}/draft`, token);
  assert.equal(saved.content.body, prose);
  await api(`/me/articles/${articleId}/draft`, token, "PUT", {
    expectedRevision: saved.revision,
    title: title + " 云端修订",
    body: saved.content.body,
    summary: saved.content.summary,
    jobIds: [catalog.jobs[0].id],
    majorIds: [catalog.majors[0].id],
    companyIds: [],
    topicIds: [],
    experienceStage: "实习准备",
    sourceType: "DEMO",
    sourceNote: "隔离演示样本",
    sourceLinks: [],
  });
  await desktop.locator("#draft-title").fill(title + " 本机修订");
  await button(desktop, "保存草稿").click();
  await desktop
    .getByRole("heading", { name: "草稿版本有冲突，请手动合并" })
    .waitFor();
  assert.equal(await chapter.inputValue(), prose);
  await shot(desktop, "after-editor-conflict-1440");
  await desktop
    .getByRole("button", { name: "使用服务器版本", exact: true })
    .click();
  await desktop
    .getByRole("dialog")
    .getByRole("button", { name: "替换为服务器版本", exact: true })
    .click();
  await desktop.locator("#draft-title").fill(title);
  await button(desktop, "发布检查").click();
  await desktop
    .getByRole("heading", { name: "发布前检查", exact: true })
    .waitFor();
  await button(desktop, "确认公开发布").click();
  await desktop.getByRole("heading", { name: "经验已公开" }).waitFor();
  assert.equal((await api(`/articles/${articleId}`)).body, prose);
  await shot(desktop, "after-published-1440");
  passed("桌面注册自动登录到创作，缺项定位、云端保存、并发冲突以及公开发布");

  const mobileAuthor = await desktop.context().newPage();
  await mobileAuthor.setViewportSize({ width: 390, height: 844 });
  await navigate(mobileAuthor, editorState);
  await mobileAuthor.locator("#draft-body").waitFor();
  assert.equal(await mobileAuthor.locator("#draft-body").inputValue(), prose);
  await shot(mobileAuthor, "after-editor-390");
  await compareBefore(390, editorState, "before-editor-390", desktop);
  passed("390px 同一篇文章仍可编辑，跨标签页可用");

  const mobile = await makePage(390);
  const reader = address();
  const discovery = encodeURI("/?keyword=Java");
  await navigate(mobile, discovery);
  await mobile.getByRole("combobox", { name: /目标岗位/ }).click();
  await mobile
    .getByRole("option", { name: catalog.jobs[0].name, exact: true })
    .click();
  await mobile.getByText(/有待应用的筛选条件/).waitFor();
  await button(mobile, "应用筛选").click();
  await mobile.getByRole("button", { name: /移除 目标岗位/ }).waitFor();
  await mobile.getByText(/当前条件共 \d+ 篇/).waitFor();
  const filtered = new URL(mobile.url()).hash.slice(1);
  await shot(mobile, "after-discovery-390");
  await mobile.locator(`#experience-${articleId} a`).first().click();
  await mobile.getByRole("heading", { name: title, level: 1 }).waitFor();
  await mobile
    .getByRole("heading", { name: "10 实习准备阶段" })
    .scrollIntoViewIfNeeded();
  await shot(mobile, "after-reading-390");
  await compareBefore(
    390,
    new URL(mobile.url()).hash.slice(1),
    "before-reading-390",
  );
  await mobile.getByRole("link", { name: /返回筛选结果/ }).click();
  await pathIs(mobile, filtered);
  await mobile.locator(`#experience-${articleId} a`).first().click();
  await mobile
    .getByRole("heading", { name: "10 实习准备阶段" })
    .scrollIntoViewIfNeeded();
  await button(mobile, "登录后参与互动").click();
  await shot(mobile, "after-login-390");
  const readerCode = await beginRegistration(mobile, reader);
  await field(mobile, "password").fill(password);
  await field(mobile, "code").fill(
    readerCode === "000000" ? "999999" : "000000",
  );
  await button(mobile, "注册并登录").click();
  await mobile.getByText(/验证码不可用/).waitFor();
  const loginCheck = async (route) =>
    route.fulfill({ status: 503, json: { code: "SERVICE_UNAVAILABLE" } });
  await mobile.route("**/api/v1/auth/login", loginCheck, { times: 1 });
  await field(mobile, "code").fill("");
  await shot(mobile, "after-register-390");
  await field(mobile, "code").fill(readerCode);
  await button(mobile, "注册并登录").click();
  await mobile.getByText("注册成功，请使用刚设置的城院帮密码登录。").waitFor();
  assert.equal(await field(mobile, "email").inputValue(), reader);
  assert.equal(await field(mobile, "password").inputValue(), "");
  await signIn(mobile, reader, password, "登录并回到文章");
  await mobile.waitForURL(
    (url) =>
      url.hash.startsWith(`#/articles/${articleId}?`) &&
      /reading=section-/.test(url.hash),
  );
  const hash = new URL(mobile.url()).hash;
  const restored = new URLSearchParams(hash.slice(hash.indexOf("?") + 1)).get(
    "reading",
  );
  assert.match(restored || "", /^section-\d+$/);
  await mobile.waitForFunction((id) => {
    const bounds = document.getElementById(id)?.getBoundingClientRect();
    return bounds && bounds.bottom > 0 && bounds.top < innerHeight;
  }, restored);
  await button(mobile, "收藏").click();
  await button(mobile, "已收藏").waitFor();
  await mobile.getByRole("link", { name: /返回筛选结果/ }).click();
  await pathIs(mobile, filtered);
  passed("390px 筛选、返回条件、注册自动登录失败兜底、原章节恢复和真实收藏");

  const reset = await makePage(390);
  await navigate(reset, "/account");
  await button(reset, "忘记密码？").click();
  await field(reset, "email").fill(author);
  await field(reset, "email").press("Enter");
  await field(reset, "code").waitFor();
  const resetCode = await fromInbox(author, "PASSWORD_RESET");
  await button(reset, "修改邮箱").click();
  assert.equal(await field(reset, "code").count(), 0);
  assert.equal(
    await field(reset, "email").evaluate((e) => e === document.activeElement),
    true,
  );
  const resetEmail = reader;
  await field(reset, "email").fill(resetEmail);
  await field(reset, "email").press("Enter");
  await field(reset, "code").waitFor();
  const newSecret = password + "-new";
  const digits = await fromInbox(resetEmail, "PASSWORD_RESET");
  assert.match(resetCode, /^[0-9]{6}$/);
  await field(reset, "code").fill(digits);
  await field(reset, "password").fill(newSecret);
  await button(reset, "重置密码").click();
  await reset.getByText("密码已重置，请使用新密码登录。").waitFor();
  await signIn(reset, resetEmail, password);
  await reset.getByText(/邮箱或密码不正确/).waitFor();
  await signIn(reset, resetEmail, newSecret);
  await pathIs(reset, "/");
  passed("真实重置、修改邮箱清空旧验证码、新密码登录");

  const recovery = await makePage(1440);
  await navigate(recovery, "/account?next=%2Ffavorites");
  await recovery.locator('header a[aria-label="校园账号登录"]').waitFor();
  let loginRequests = 0;
  recovery.on("request", (req) => {
    if (req.url().endsWith("/api/v1/auth/login")) loginRequests++;
  });
  await recovery.route(
    "**/api/v1/me",
    (route) =>
      route.fulfill({ status: 503, json: { code: "SERVICE_UNAVAILABLE" } }),
    { times: 1 },
  );
  await signIn(recovery, resetEmail, newSecret, "登录并查看收藏");
  await button(recovery, "重试核验").click();
  await pathIs(recovery, "/favorites");
  assert.equal(loginRequests, 1);
  passed("登录后核验暂时失败时可重试，未重复提交密码");

  const expired = await makePage(390);
  await navigate(expired, "/account");
  await expired.route(
    "**/api/v1/auth/registration-codes",
    async (route) => {
      const response = await route.fetch();
      const payload = await response.json();
      // Advance only the displayed challenge to exercise expiry without delaying the suite.
      const past = new Date(Date.now() - 1000).toISOString();
      payload.data.expiresAt = past;
      payload.data.resendAt = past;
      await route.fulfill({ response, json: payload });
    },
    { times: 1 },
  );
  await beginRegistration(expired, address());
  await expired
    .getByText("验证码已过期，请重新获取。", { exact: true })
    .waitFor();
  await button(expired, "注册并登录").click();
  assert.equal(
    await button(expired, "重新获取").evaluate(
      (e) => e === document.activeElement,
    ),
    true,
  );
  await button(expired, "重新获取").click();
  await expired.getByText(/操作过于频繁/).waitFor();
  await field(expired, "code").waitFor();
  passed("客户端过期提示与真实发送限额可恢复");

  assert.deepEqual(pageErrors, []);
} finally {
  await browser.close();
  await writeFile(
    resolve(shotDir, "results.json"),
    JSON.stringify({ checks, pageErrors }, null, 2),
  );
}
