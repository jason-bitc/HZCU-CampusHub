// Run from web/ with node tests/article-tags-browser.mjs. All API calls stay in this fixture.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  server: { host: "127.0.0.1", port: 0 },
  logLevel: "error",
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH || undefined,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1040 },
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const catalog = {
    jobs: ["后端开发", "前端开发", "算法工程师", "产品经理", "数据分析"].map(
      (name, i) => ({ id: i + 1, name }),
    ),
    majors: [
      { id: 10, name: "软件工程" },
      { id: 11, name: "计算机科学与技术" },
    ],
    companies: [],
    topics: [{ id: 14, name: "Java" }],
  };
  const content = {
    title: "实习面试中的项目复盘",
    summary: "",
    body: "分享一次实习面试经历。",
    tags: { jobIds: [], majorIds: [10], companyIds: [], topicIds: [] },
    sourceType: "FIRST_HAND",
    sourceNote: "",
    sourceLinks: [],
    experienceStage: "大三",
  };
  const draft = {
    articleId: 31,
    revision: 0,
    state: "DRAFT",
    content,
    images: [],
    referencedImageIds: [],
  };
  const created = [];
  let failed = false;
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice("/api/v1".length);
    const ok = (data) =>
      route.fulfill({
        headers: { "X-CampusHub-Session": "a".repeat(32) },
        json: { code: "OK", data },
      });
    if (path === "/me")
      return ok({ userId: 17, nickname: "作者", certificationState: "VALID" });
    if (path === "/catalog") return ok(catalog);
    if (path === "/me/tags") {
      const { kind, name } = req.postDataJSON();
      if (kind === "COMPANY" && !failed) {
        failed = true;
        return route.fulfill({
          status: 503,
          json: { code: "UNAVAILABLE", message: "请稍后重试" },
        });
      }
      const tag = { id: 100 + created.length, name };
      created.push({ kind, name });
      catalog[
        { COMPANY: "companies", JOB: "jobs", MAJOR: "majors", TOPIC: "topics" }[
          kind
        ]
      ].push(tag);
      await new Promise((resolve) => setTimeout(resolve, 100));
      return ok(tag);
    }
    if (path === "/me/articles/31/draft") {
      if (req.method() === "PUT") {
        const {
          jobIds,
          majorIds,
          companyIds,
          topicIds,
          expectedRevision,
          ...rest
        } = req.postDataJSON();
        assert.equal(expectedRevision, draft.revision);
        draft.content = {
          ...rest,
          tags: { jobIds, majorIds, companyIds, topicIds },
        };
        draft.revision++;
      }
      return ok(draft);
    }
    if (path === "/me/articles/31/preview")
      return ok({ canPublish: true, missingFields: [] });
    if (path === "/me/articles/31/publish") {
      draft.state = "PUBLISHED";
      return ok({ articleId: 31 });
    }
    return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
  });
  const publish = page.locator(".publish-confirm");
  const start = () =>
    page.getByRole("button", { name: "发布", exact: true }).click();
  const getInput = (key) => page.locator("#draft-" + key + "Ids");
  const row = (key) => page.locator("#row-" + key + "Ids");
  const add = async (key, name) => {
    const el = getInput(key);
    await el.fill(name);
    await el.press("Enter");
    await row(key).locator(".chip").filter({ hasText: name }).waitFor();
  };
  const screenshot = async (name) => {
    if (process.env.TAG_SHOTS)
      await page.screenshot({
        path: process.env.TAG_SHOTS + "/" + name + ".png",
      });
  };
  try {
    await page.goto(server.resolvedUrls.local[0] + "#/editor/31");
    await start();
    await getInput("job").waitFor();
    assert.equal(await row("job").locator(".suggestion").count(), 4);
    await row("job").locator(".more").click();
    await row("job").getByText("数据分析", { exact: true }).click();
    await row("job").locator(".chip").click();
    await publish.click();
    await row("job").locator(".field-error").waitFor();
    const job = getInput("job");
    await job.dispatchEvent("compositionstart");
    await job.fill("前端");
    await job.press("Enter");
    assert.equal(created.length, 0);
    await job.dispatchEvent("compositionend");
    await row("job").getByText("前端开发", { exact: true }).click();
    await add("job", "全栈开发");
    await getInput("topic").fill("java");
    await getInput("topic").press("Enter");
    await getInput("topic").fill("JAVA");
    await getInput("topic").press("Enter");
    assert.equal(await row("topic").locator(".chip").count(), 1);
    assert.equal(created.length, 1);
    await getInput("topic").press("Backspace");
    assert.equal(await row("topic").locator(".chip").count(), 0);
    const company = getInput("company");
    await company.fill("杭州科技，");
    await row("company").getByRole("alert").waitFor();
    assert.equal(await company.inputValue(), "杭州科技");
    await row("company").locator(".add").click();
    await row("company").locator(".chip").waitFor();
    await getInput("topic").fill("超".repeat(31));
    await getInput("topic").press("Enter");
    await row("topic").getByRole("alert").waitFor();
    await getInput("topic").fill("Spring Boot");
    await publish.click();
    assert.equal(draft.revision, 0);
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      "draft-topicIds",
    );
    await getInput("topic").press("Enter");
    await row("topic").locator(".chip").waitFor();
    await add("major", "智能科学与技术");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await screenshot("tags-desktop");
    await page.setViewportSize({ width: 375, height: 850 });
    await getInput("job").fill("测试");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await screenshot("tags-mobile");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await job.fill("");
    await publish.click();
    await page
      .getByText(/发布回执已确认/)
      .first()
      .waitFor();
    assert.deepEqual(draft.content.tags, {
      jobIds: [2, 100],
      majorIds: [10, 103],
      companyIds: [101],
      topicIds: [102],
    });
    assert.equal(draft.state, "PUBLISHED");
    await page.reload();
    await start();
    await row("topic").getByText("Spring Boot", { exact: true }).waitFor();
    assert.equal(await page.locator(".tag-editor .chip").count(), 6);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: tag selection, IME, duplicate, length, retry, validation, publication and reload.",
    );
  } catch (e) {
    console.error(
      errors,
      (await page.locator("body").innerText()).slice(0, 500),
    );
    throw e;
  }
} finally {
  await browser?.close();
  await server.close();
}
