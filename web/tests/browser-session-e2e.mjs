import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const root = process.env.CAMPUSHUB_CONSOLE_FIXTURE;
assert(root, "Use an isolated test fixture directory");
const settings = JSON.parse(
  await readFile(resolve(root, "business.private.json"), "utf8"),
);
assert.equal(settings.CAMPUSHUB_DB_NAME, "campushub_test");
const fixture = JSON.parse(
  await readFile(resolve(root, "fixture.private.json"), "utf8"),
);
const configured = [
  {
    name: "user",
    domain: "",
    origin: process.env.CAMPUSHUB_WEB_URL,
    loginPath: "/account",
    home: "/me",
    loginName: fixture.email,
    label: "登录校园账号",
    logout: "退出当前账号",
    fields: ["email", "password"],
    cookiePath: "/api/v1",
  },
  {
    name: "admin",
    domain: "/admin",
    origin: process.env.CAMPUSHUB_ADMIN_URL,
    loginPath: "/admin/login",
    home: "/admin/cases",
    loginName: fixture.adminLogin,
    label: "登录社区管理",
    logout: "退出",
    fields: ["admin-login", "admin-password"],
    cookiePath: "/api/v1/admin",
  },
  {
    name: "ops",
    domain: "/ops",
    origin: process.env.CAMPUSHUB_OPS_URL,
    loginPath: "/ops/login",
    home: "/ops/overview",
    loginName: fixture.opsLogin,
    label: "登录独立运维",
    logout: "退出",
    fields: ["ops-login", "ops-password"],
    cookiePath: "/api/v1/ops",
  },
];
for (const { origin } of configured)
  assert.match(origin || "", /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext();
const report = { status: "RUNNING", checks: [] };

async function login(page, role, alternate) {
  const { origin, domain, loginPath, fields, label, loginName } = role;
  await page.goto(origin + "/#" + loginPath);
  await page
    .locator('input[name="' + fields[0] + '"]')
    .fill(alternate || loginName);
  await page.locator('input[name="' + fields[1] + '"]').fill(fixture.password);
  const observed = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/v1" + domain + "/auth/login",
  );
  await page.getByRole("button", { name: label, exact: true }).click();
  const response = await observed;
  const body = await response.json();
  assert.equal(body.code, "OK");
  assert.equal(body.data.tokenType, "Cookie");
  assert.equal("accessToken" in body.data, false);
  assert.match(body.data.sessionId, /^[a-f0-9]{32}$/);
  await page.waitForURL((url) => url.hash !== "#" + loginPath);
  return body.data.sessionId;
}

async function status(page, suffix, binding, method = "GET") {
  return page.evaluate(
    async ({ suffix, binding, method }) => {
      const response = await fetch("/api/v1" + suffix, {
        method,
        headers: { "X-CampusHub-Session": binding },
      });
      const payload = await response.json();
      return { status: response.status, code: payload.code };
    },
    { suffix, binding, method },
  );
}

try {
  const pages = new Map();
  for (const role of configured) {
    const first = await context.newPage();
    first.setDefaultTimeout(15000);
    const binding = await login(first, role);
    const storage = await first.evaluate(() =>
      [...Object.keys(sessionStorage), ...Object.keys(localStorage)].some(
        (key) => key.endsWith(".session.v1"),
      ),
    );
    assert.equal(storage, false);
    const cookie = (
      await context.cookies(role.origin + role.cookiePath + "/me")
    ).find((c) => c.name === "campushub_" + role.name);
    assert.ok(cookie?.httpOnly);
    assert.equal(cookie.sameSite, "Strict");
    assert.equal(cookie.path, role.cookiePath);
    const tab = await context.newPage();
    const boot = tab.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/v1" + role.domain + "/me",
    );
    await tab.goto(role.origin + "/#" + role.home);
    assert.equal((await boot).status(), 200);
    await tab.getByRole("button", { name: role.logout, exact: true }).waitFor();
    assert.deepEqual(await status(tab, role.domain + "/me", binding), {
      status: 200,
      code: "OK",
    });
    pages.set(role.name, { role, tab, binding });
    report.checks.push(
      role.name + " 登录后新开标签页自动续登，Cookie 属性正确",
    );
  }
  const user = pages.get("user");
  const secondLogin = await context.newPage();
  const newBinding = await login(secondLogin, user.role, fixture.readerEmail);
  assert.notEqual(newBinding, user.binding);
  assert.deepEqual(
    await status(secondLogin, "/auth/logout", user.binding, "POST"),
    { status: 409, code: "SESSION_CHANGED" },
  );
  assert.deepEqual(await status(secondLogin, "/me", newBinding), {
    status: 200,
    code: "OK",
  });
  const crossOrigin = await context.request.post(
    user.role.origin + "/api/v1/auth/logout",
    {
      headers: {
        "X-CampusHub-Session": newBinding,
        "Sec-Fetch-Site": "same-site",
      },
    },
  );
  assert.equal(crossOrigin.status(), 403);
  assert.deepEqual(await status(secondLogin, "/me", newBinding), {
    status: 200,
    code: "OK",
  });
  report.checks.push("旧标签页的会话绑定无法操作新登录账号，跨来源请求被拒绝");

  for (const { role, tab } of pages.values()) {
    const fresh = await context.newPage();
    await fresh.goto(role.origin + "/#" + role.home);
    await fresh
      .getByRole("button", { name: role.logout, exact: true })
      .waitFor();
    const revoked = await context.cookies(
      role.origin + role.cookiePath + "/me",
    );
    const snapshot = revoked.find((c) => c.name === "campushub_" + role.name);
    const response = fresh.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/v1" + role.domain + "/auth/logout",
    );
    await fresh.getByRole("button", { name: role.logout, exact: true }).click();
    assert.equal((await response).status(), 200);
    await tab
      .getByRole("button", { name: role.logout, exact: true })
      .waitFor({ state: "hidden" });
    const replay = await context.request.get(
      role.origin + "/api/v1" + role.domain + "/me",
      {
        headers: {
          "X-CampusHub-Session": "cookie",
          "Sec-Fetch-Site": "same-origin",
          Cookie: snapshot.name + "=" + snapshot.value,
        },
      },
    );
    assert.equal(replay.status(), 401);
    for (const other of pages.values()) {
      if (other.role.name === role.name) continue;
      const isLive = (
        await context.cookies(other.role.origin + other.role.cookiePath + "/me")
      ).some((c) => c.name === "campushub_" + other.role.name);
      if (isLive)
        assert.deepEqual(
          await status(other.tab, other.role.domain + "/me", other.binding),
          { status: 200, code: "OK" },
        );
    }
    report.checks.push(
      role.name + " 退出后其他同端标签页变为未登录，服务端拒绝旧凭据",
    );
  }
  // Native clients still get an explicit Bearer without setting a browser cookie.
  const native = await fetch(
    "http://127.0.0.1:" + settings.CAMPUSHUB_PORT + "/api/v1/auth/login",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: fixture.email,
        password: fixture.password,
      }),
    },
  );
  const nativeBody = await native.json();
  assert.equal(nativeBody.data.tokenType, "Bearer");
  assert.equal(native.headers.has("Set-Cookie"), false);
  const nativeMe = await fetch(
    "http://127.0.0.1:" + settings.CAMPUSHUB_PORT + "/api/v1/me",
    {
      headers: { Authorization: "Bearer " + nativeBody.data.accessToken },
    },
  );
  assert.equal(nativeMe.status, 200);
  report.checks.push("小程序使用的 Bearer 登录及 /me 仍通过");
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = error.message;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(
    resolve(root, "browser-session-result.json"),
    JSON.stringify(report, null, 2),
  );
  for (const check of report.checks) console.log("PASS", check);
}
