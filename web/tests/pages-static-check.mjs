import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import process from "node:process";

const base = process.env.PAGES_CHECK_BASE_URL || "http://127.0.0.1:8791/HZCU-CampusHub";
const shotDir = process.env.PAGES_CHECK_SHOT_DIR || "";
if (shotDir) await mkdir(shotDir, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
const results = [];
function report(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
}
async function watch(page) {
  const failures = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") failures.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => failures.push(`pageerror: ${err.message}`));
  page.on("requestfailed", (req) => failures.push(`requestfailed: ${req.url()} ${req.failure()?.errorText}`));
  page.on("response", (res) => {
    if (res.status() >= 400) failures.push(`http ${res.status()}: ${res.url()}`);
  });
  return failures;
}
async function brokenImages(page) {
  return page.evaluate(() =>
    [...document.images]
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.src),
  );
}

try {
  // 1. Portal page
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const failures = await watch(page);
    const response = await page.goto(`${base}/`, { waitUntil: "networkidle" });
    report("portal status 200", response?.status() === 200, String(response?.status()));
    report("portal title", (await page.title()).includes("城院帮"), await page.title());
    const broken = await brokenImages(page);
    report("portal images loaded", broken.length === 0, broken.join(", "));
    const links = await page.locator(".entry").evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    report("portal entry links", links.includes("./app/") && links.includes("./admin/"), links.join(" | "));
    report("portal no failed requests", failures.length === 0, failures.join(" ; "));
    if (shotDir) await page.screenshot({ path: `${shotDir}/portal-1440.png`, fullPage: true });
    await page.close();
  }

  // 2. User app discover + demo data
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const failures = await watch(page);
    const response = await page.goto(`${base}/app/`, { waitUntil: "networkidle" });
    report("app status 200", response?.status() === 200, String(response?.status()));
    await page.locator(".hero-actions a[href*=discover]").click();
    await page.waitForSelector(".article-card", { timeout: 15000 });
    const cards = await page.locator(".article-card").count();
    report("demo articles rendered", cards === 6, `cards=${cards}`);
    const banner = await page.locator(".static-demo-banner").innerText();
    report("demo banner visible", banner.includes("GitHub Pages 静态展示版"), banner);
    const broken = await brokenImages(page);
    report("app images loaded", broken.length === 0, broken.join(", "));
    const logoOk = await page.locator(".brand-logo").evaluate((img) => img.complete && img.naturalWidth > 0);
    report("app logo loaded", logoOk);
    if (shotDir) await page.screenshot({ path: `${shotDir}/app-discover-1440.png` });

    // Keyword search
    await page.fill('input[type="search"], input[placeholder*="搜索"]', "C++");
    await page.getByRole("button", { name: "搜索" }).click();
    await page.waitForTimeout(600);
    const searched = await page.locator(".article-card").count();
    report("keyword search narrows list", searched >= 1 && searched < cards, `cards=${searched}`);

    // Open first article
    await page.locator(".article-card h2 a").first().click();
    await page.waitForSelector(".markdown", { timeout: 15000 });
    const heading = await page.locator("h1").first().innerText();
    report("article detail opens", heading.length > 0, heading);
    report("article markdown rendered", (await page.locator(".markdown").innerText()).length > 100);
    if (shotDir) await page.screenshot({ path: `${shotDir}/app-article-1440.png` });

    report("app no failed requests", failures.length === 0, failures.join(" ; "));
    await page.close();
  }

  // 3. User app mobile viewport + guest route guard
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const failures = await watch(page);
    await page.goto(`${base}/app/#/favorites`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const text = await page.locator("body").innerText();
    report("guest favorites page stays usable", text.includes("收藏") || text.includes("登录"), text.slice(0, 120).replace(/\n/g, " "));
    report("mobile no failed requests", failures.length === 0, failures.join(" ; "));
    if (shotDir) await page.screenshot({ path: `${shotDir}/app-favorites-390.png` });
    await page.close();
  }

  // 4. Admin console
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const failures = await watch(page);
    const response = await page.goto(`${base}/admin/`, { waitUntil: "networkidle" });
    report("admin status 200", response?.status() === 200, String(response?.status()));
    await page.waitForTimeout(800);
    const body = await page.locator("body").innerText();
    report("admin login rendered", body.includes("社区管理") || body.includes("登录"), body.slice(0, 120).replace(/\n/g, " "));
    const broken = await brokenImages(page);
    report("admin images loaded", broken.length === 0, broken.join(", "));
    report("admin no failed requests", failures.length === 0, failures.join(" ; "));
    if (shotDir) await page.screenshot({ path: `${shotDir}/admin-login-1440.png` });
    await page.close();
  }
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exitCode = failed.length ? 1 : 0;