// Exercise navigation and authoring against local, isolated API fixtures only.
import { chromium } from "playwright";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const [out, input, port = "5272", phase = "after"] = process.argv.slice(2);
assert(
  out && input && /^\d+$/.test(port) && ["before", "after"].includes(phase),
);
const sample = JSON.parse(await readFile(input, "utf8"));
const dir = out + "/" + phase;
await mkdir(dir, { recursive: true });
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
try {
  for (const width of phase === "before"
    ? [1440, 390]
    : [1440, 390, 320, 768, 1024, 1920]) {
    const p = await browser.newPage({
      viewport: { width, height: 940 },
      reducedMotion: "reduce",
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    p.setDefaultTimeout(5500);
    const item = {
      ...sample,
      id: 34,
      title: sample.title.includes("机电")
        ? sample.title
        : "机电 · " + sample.title,
    };
    const draft = {
      articleId: 34,
      state: "DRAFT",
      revision: 1,
      updatedAt: sample.publishedAt,
      title: item.title,
      images: [],
      referencedImageIds: [],
      content: {
        title: item.title,
        summary: item.summary,
        body: item.body,
        experienceStage: "大三",
        sourceType: "FIRST_HAND",
        sourceNote: "",
        sourceLinks: [],
        tags: { jobIds: [1], majorIds: [1], topicIds: [], companyIds: [] },
      },
    };
    let saves = 0;
    await p.route("**/api/v1/**", async (r) => {
      const req = r.request();
      const key = new URL(req.url()).pathname.slice(7);
      if (req.method() === "PUT" && key === "/me/articles/34/draft") {
        draft.content = req.postDataJSON();
        draft.revision++;
        saves++;
      }
      const data = {
        ...Object.fromEntries(
          [34, 35, 36].map((id) => [
            "/articles/" + id + "/interaction-state",
            { liked: false, favorited: false },
          ]),
        ),
        "/me": { userId: 1, id: 1 },
        "/me/profile": { majorId: 1, nickname: "青禾" },
        "/catalog": {
          jobs: [{ id: 1, name: "机械设计" }],
          majors: [{ id: 1, name: "机械工程" }],
          companies: [],
          topics: [],
        },
        "/articles": {
          items: [
            item,
            { ...item, id: 35, title: "一场面试结束后，怎样写出有用的复盘？" },
            { ...item, id: 36, title: "实习之前，怎样把工作安排问清楚？" },
          ],
          page: 1,
          size: 10,
          total: 3,
        },
        "/me/articles": { items: [draft], total: 1, page: 1, size: 20 },
        "/me/articles/34/draft": draft,
        "/me/articles/34/images": { url: "/api/v1/images/123", id: 123 },
      };
      if (!(key in data)) errors.push(key);
      await r.fulfill({
        json: { code: "OK", data: data[key] },
        headers: { "X-CampusHub-Session": "a".repeat(32) },
      });
    });
    const first = (s) => p.locator(s).first();
    const go = async (path, selector) => {
      await p.goto("http://127.0.0.1:" + port + "/#" + path);
      await first(selector).waitFor();
    };
    const shot = async (name) => {
      await p.waitForTimeout(150);
      await p.screenshot({ path: dir + "/" + name + "-" + width + ".png" });
      if (phase === "after")
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          name + " overflow " + width,
        );
    };
    if (phase === "after") {
      await go("/", ".fresh-story");
      await shot("home");
      await first(".hero-actions a[href*=guide]").click();
      await first(".guide-chapter").waitFor();
      await shot("guide");
      await first(".guide-hub input").fill("验证码");
      await first(".guide-chapter details[open] p").waitFor();
      assert.equal(await first(".guide-chapter h2").innerText(), "注册与登录");
      await first(".guide-layout a[href*=write]").click();
      await first(".guide-chapter a[href*=workspace]").waitFor();
      await go("/?keyword=机电", ".article-card mark");
      assert(p.url().includes("/discover?"));
    }
    await go(phase === "after" ? "/discover" : "/", ".article-card h2");
    await shot("discover");
    if (phase === "after") {
      const a = await first(".article-card").boundingBox(),
        b = await p.locator(".article-card").nth(1).boundingBox();
      assert(a.x === b.x && b.y >= a.y + a.height);
      await first(".filter-select-trigger").click();
      await p.locator(".filter-select-option").nth(1).click();
      await first("#search").fill("机电");
      await first("#search").press("Enter");
      await first(".article-card mark").waitFor();
      assert(p.url().includes("jobId=1"));
      await first(".applied-filters button").click();
      await p.waitForURL(
        (u) => !u.hash.includes("keyword") && u.hash.includes("jobId=1"),
      );
      await first(".clear-filters").click();
      await p.waitForURL((u) => !u.hash.includes("jobId"));
      await first("#search").fill("C++");
      await first("#search").press("Enter");
      await p.waitForURL((u) => u.hash.includes("C%2B%2B"));
      await first(".article-card").waitFor();
    }
    await go("/workspace", ".work-item");
    await shot("workspace");
    await go("/editor/34", ".source-editor textarea");
    await shot("editor");
    if (phase === "after") {
      if (await first(".focus-toggle").isVisible()) {
        await first(".focus-toggle").click();
        await first(".focus-writing").waitFor();
        await first(".focus-toggle").click();
      }
      const body = first(".source-editor textarea");
      await body.fill(item.body + "\n补充说明");
      await body.press("Control+s");
      await p
        .getByText("草稿已保存到服务器。", { exact: false })
        .first()
        .waitFor();
      assert.equal(saves, 1);
      assert(draft.content.body.endsWith("补充说明"));
      await p.locator(".author-actions").getByText("阅读预览").click();
      await first(".reading-preview-title").waitFor();
      await p.locator(".author-actions").getByText("继续编辑").click();
      await body.waitFor();
      assert((await body.inputValue()).endsWith("补充说明"));
      await body.evaluate(async (el) => {
        const canvas = document.createElement("canvas");
        const blob = await new Promise((ok) => canvas.toBlob(ok));
        const clipboardData = new DataTransfer();
        clipboardData.items.add(
          new File([blob], "paste.png", { type: "image/png" }),
        );
        el.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await p.waitForFunction(() =>
        document
          .querySelector(".source-editor textarea")
          .value.includes("![paste.png](/api/v1/images/123)"),
      );
    }
    assert.deepEqual(errors, []);
    console.log(phase, width, "OK");
    await p.close();
  }
} finally {
  await browser.close();
}
