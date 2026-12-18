// Local preview only. Browser routes replace every API, including all mutations.
import { chromium } from "playwright";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const [out, input, phase = "after", port = "5271"] = process.argv.slice(2);
assert(
  out && input && /^\d+$/.test(port),
  "Provide screenshot folder and public article JSON",
);
const article = JSON.parse(await readFile(input, "utf8"));
assert(article.body.includes("## "));
const dir = out + "/" + phase;
await mkdir(dir, { recursive: true });
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
const errors = [];
try {
  for (const w of phase === "before"
    ? [390, 1440]
    : [390, 1440, 375, 430, 768, 1024, 1920]) {
    const page = await browser.newPage({
      viewport: { width: w, height: 900 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(4800);
    page.on("pageerror", (e) => {
      console.log(String(e));
      errors.push(String(e));
    });
    let logged = false,
      saved = true,
      liked = false;
    const profile = {
      nickname: "青禾",
      bio: "记录第一份实习，也分享求职路上值得反复推敲的问题。",
      majorId: 1,
      currentStage: "ENROLLED",
      revision: 1,
    };
    const list = { items: [article], page: 1, size: 10, total: 1 };
    const action = "/articles/" + article.id;
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname.slice(7);
      const method = route.request().method();
      if (path === "/me" && !logged)
        return route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } });
      if (path === action + "/favorite") saved = method === "PUT";
      if (path === action + "/like") liked = method === "PUT";
      if (path === "/auth/login") logged = true;
      const now = Date.now();
      const responses = {
        "/me": { id: 1, userId: 1 },
        "/me/profile": profile,
        "/me/coins": { balance: 8, receivedContribution: 6 },
        "/me/notifications": { unreadCount: 2 },
        "/me/rewards": {
          login: { eligible: true },
          reading: {},
          rules: { loginReward: 2 },
          remainingDailyReward: 3,
        },
        "/me/contact-settings": { enabled: false, value: "", revision: 1 },
        "/catalog": {
          majors: [{ id: 1, name: "机械工程" }],
          jobs: [],
          companies: [],
          topics: [],
        },
        "/me/favorites": {
          ...list,
          total: saved ? 1 : 0,
          items: saved
            ? [{ articleId: article.id, available: true, article }]
            : [],
        },
        "/authors/3": { ...profile, publicArticleCount: 1 },
        "/authors/3/articles": list,
        "/authors/3/contact": { enabled: false },
        "/auth/registration-codes": {
          challengeId: "local",
          expiresAt: new Date(now + 300000),
          resendAt: new Date(now + 60000),
        },
        "/auth/register": {},
        "/auth/login": {
          tokenType: "Cookie",
          sessionId: "a".repeat(32),
          expiresAt: new Date(now + 3600000),
        },
        [action]: article,
        [action + "/like"]: { effectiveLikes: +liked },
        [action + "/favorite"]: { favorited: saved },
        [action + "/author"]: { authorId: 3, nickname: "青禾" },
        [action + "/interaction-state"]: { liked, favorited: saved },
        [action + "/coin-state"]: { spent: 0, remaining: 2, eligible: true },
        [action + "/comments"]: { items: [], total: 0, page: 1, size: 10 },
        [action + "/reading-session"]: {},
      };
      if (!(path in responses)) errors.push(path);
      return route.fulfill({
        json: { code: "OK", data: responses[path] },
        headers: { "X-CampusHub-Session": "a".repeat(32) },
      });
    });
    const loc = (s) => page.locator(s).first();
    const go = async (path, selector) => {
      await page.goto(
        "http://" +
          (phase === "before" ? "localhost" : "127.0.0.1") +
          ":" +
          port +
          "/#" +
          path,
      );
      await loc(selector)
        .waitFor()
        .catch(async (e) => {
          console.log(
            page.url(),
            (await page.locator("body").innerText()).slice(0, 340),
          );
          throw e;
        });
    };
    const shot = async (name) => {
      await page.waitForTimeout(140);
      const dx = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      if (dx > 1 && phase !== "before") errors.push([name, w, dx]);
      if (w === 390 || w === 1440)
        await page.screenshot({ path: dir + "/" + name + "-" + w + ".png" });
    };
    await go("/account?next=/favorites", ".account-panel");
    await shot("login");
    if (phase !== "before") {
      await loc("button[type=submit]").click();
      await loc("#account-email-error").waitFor();
      await loc("#account-email").fill("reader@stu.hzcu.edu.cn");
      await loc("button[type=submit]").click();
      await loc("#account-password-error").waitFor();
    }
    await loc('button:has-text("注册校园账号")').click();
    await loc("#account-email").fill("reader@stu.hzcu.edu.cn");
    await loc('button:has-text("获取邮箱验证码")').click();
    await loc("#account-code").waitFor();
    await shot("register");
    if (phase !== "before") {
      await loc("#account-code").fill("12");
      await loc("button[type=submit]").click();
      await loc("#account-code-error").waitFor();
      await loc("#account-code").fill("123456");
      await loc("#account-password").fill("bad");
      await loc("button[type=submit]").click();
      await loc("#account-password-error").waitFor();
    }
    await go(action, ".markdown h2");
    await shot("guest");
    if (phase !== "before") {
      if (w <= 760) await loc(".toc-trigger").click();
      const entries = page.locator(
        w <= 760 ? ".toc-panel .toc-item" : ".toc-card .toc-item",
      );
      await entries.last().click();
      await page.waitForTimeout(450);
      const last = await page
        .locator('.markdown [id^="section-"]')
        .last()
        .boundingBox();
      const head = await loc(".site-header").boundingBox();
      assert(
        last.y >= head.height - 1 && last.y + last.height < 815,
        JSON.stringify({ w, last, head }),
      );
      await loc('[aria-label="增大字号"]').click();
      assert.equal(await loc(".reader-size").innerText(), "20px");
      assert.equal(
        await page.locator(".toc-tools [aria-label='返回顶部']").count(),
        0,
      );
      assert.equal(
        await loc(".markdown").evaluate((el) => getComputedStyle(el).fontSize),
        "20px",
      );
    }
    if (phase !== "before") {
      await loc(".reading-bar-actions .primary").click();
      await loc("#account-email").fill("reader@stu.hzcu.edu.cn");
      await loc("#account-password").fill("local-test-only");
      await loc("button[type=submit]").click();
      await loc(".reading-bar-actions button[aria-pressed]").waitFor();
    }
    logged = true;
    await page.reload();
    await loc(".reading-bar-actions button[aria-pressed]").waitFor();
    await go("/me", ".account-dashboard");
    await shot("me");
    await go("/me/profile", '[id="profile-details"]');
    await shot("profile");
    if (phase !== "before") {
      await loc(".profile-fields input").fill("青禾同学");
      await loc(".identity-preview:has-text('青禾同学')").waitFor();
      await loc("button:has-text('保存个人资料')").click();
      await loc("text=个人资料已保存。").waitFor();
    }
    await go("/authors/3", ".author-summary");
    await shot("author");
    await go("/favorites", ".favorite-row");
    await shot("favorites");
    await loc(".favorite-row h2 a").click();
    await loc(".markdown h2").waitFor();
    await shot("reading");
    if (phase !== "before") {
      const links = page.locator(".reading-bar-actions > *");
      const left = await links.first().boundingBox(),
        right = await links.last().boundingBox();
      if (w <= 430) assert(right.x + right.width - left.x > w * 0.8);
      await loc('.reading-bar-actions button:has-text("投币")').click();
      await loc('#article-coins button:has-text("投 1")').click();
      await loc('dialog[open] button:has-text("取消")').click();
      await loc('.reading-bar-actions button:has-text("评论")').click();
      await loc(".reading-bar-actions a").click();
      await loc(".author-summary").waitFor();
      await loc('button:has-text("查看作者联系方式")').click();
      await loc("text=作者当前未公开联系方式。").waitFor();
      await loc(".author-summary+ h2").waitFor();
      await page.goBack();
      await loc(".reading-bar-actions button").waitFor();
    }
    if (phase !== "before") {
      await loc(".reading-bar-actions button").click();
      await loc(
        '.reading-bar-actions button[aria-pressed="true"]:has-text("已点赞")',
      ).waitFor();
      await loc('.breadcrumb a:has-text("返回收藏")').click();
      await loc('button:has-text("取消收藏")').click();
      await loc('button:has-text("撤销")').click();
      await loc(".favorite-row").waitFor();
      await loc('button:has-text("关闭")').click();
      await loc(".favorite-row h2 a").click();
      await loc(".markdown h2").waitFor();
      if (w <= 760) await loc(".toc-trigger").click();
      await shot("toc");
      if (w <= 760) await loc(".toc-trigger").click();
      await go("/account?next=/favorites", ".account-panel");
      await loc('button:has-text("注册校园账号")').click();
      await loc("#account-email").fill("reader@stu.hzcu.edu.cn");
      await loc('button:has-text("获取邮箱验证码")').click();
      await loc("#account-code").fill("123456");
      await loc("#account-password").fill("local-test-only");
      await loc("button[type=submit]").click();
      await loc(".favorite-row").waitFor();
    }
    await page.close();
    console.log(phase, w, "done");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
