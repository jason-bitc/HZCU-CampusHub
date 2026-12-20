import { test } from "node:test";
import assert from "node:assert/strict";
import { readerOrigin, originLabel, readSize } from "../src/lib/reading.ts";
test("reader retains only local list destinations", () => {
  for (const v of [
    "/discover?keyword=Java&page=2",
    "/home",
    "/favorites?page=2&size=5",
    "/authors/12?page=9",
    "/?keyword=java",
    "/",
  ])
    assert.equal(readerOrigin(v), v);
  for (const v of [
    undefined,
    "//host",
    "/\\host",
    "/account",
    "/authors/a",
    "/me",
    "https://host",
    "/favorites#x",
    "/favorites?x=\n",
  ])
    assert.equal(readerOrigin(v), "/");
  assert.equal(originLabel("/favorites?page=2"), "返回收藏");
  assert.equal(originLabel("/home"), "返回首页");
  assert.equal(originLabel("/authors/12"), "返回作者主页");
});
test("stored font preferences are bounded", () => {
  for (const n of [16, 18, 20, 22]) assert.equal(readSize(String(n)), n);
  for (const n of [null, "", "24", "11", "abc", "0"])
    assert.equal(readSize(n), 18);
});
