import assert from "node:assert/strict";
import test from "node:test";
import {
  accountTarget,
  newPasswordError,
  normalizeCampusEmail,
} from "../src/lib/account-input.ts";

test("campus email normalization matches the server domain and local-part rules", () => {
  assert.equal(
    normalizeCampusEmail(" A.b+1@STU.HZCU.EDU.CN "),
    "a.b+1@stu.hzcu.edu.cn",
  );
  assert.equal(
    normalizeCampusEmail(" Teacher+1@HZCU.EDU.CN "),
    "teacher+1@hzcu.edu.cn",
  );
  for (const address of [
    "_student@stu.hzcu.edu.cn",
    "student+@stu.hzcu.edu.cn",
    "s..t@stu.hzcu.edu.cn",
    "student@stu.hzcu.edu.cn.example",
    "teacher@hzcu.edu.cn.example",
    "teacher@mail.hzcu.edu.cn",
    "a".repeat(65) + "@stu.hzcu.edu.cn",
    "a".repeat(65) + "@hzcu.edu.cn",
  ])
    assert.equal(normalizeCampusEmail(address), "");
});

test("new password validation counts Unicode characters and UTF-8 bytes without trimming", () => {
  assert.equal(newPasswordError("  abcde "), "");
  assert.equal(newPasswordError("汉".repeat(24)), "");
  assert.equal(newPasswordError("A".repeat(64)), "");
  for (const invalid of [
    "A".repeat(7),
    "A".repeat(65),
    "汉".repeat(25),
    "Abcd123\uD800",
  ])
    assert.ok(newPasswordError(invalid));
});

test("account destinations retain known route context and fall back to discovery", () => {
  for (const target of [
    "/?jobId=1&page=2",
    "/articles/1001?reading=section-4",
    "/favorites?page=2",
    "/workspace?state=DRAFT",
    "/me/profile",
    "/me/wallet?section=rewards",
    "/editor/25",
  ])
    assert.equal(accountTarget(target), target);
  for (const target of [
    undefined,
    ["/workspace"],
    "//elsewhere.example",
    "https://elsewhere.example",
    "/\\elsewhere.example",
    "/account",
    "/admin",
    "/missing",
    "/%2f%2fhost",
  ])
    assert.equal(accountTarget(target), "/");
});
