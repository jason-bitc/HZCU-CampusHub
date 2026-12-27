import { reactive } from "vue";
import type { Me } from "../types";
import { checkedLogin, type BrowserLogin } from "./browser-session.ts";

const KEY = "campushub.web.session.v1";
const PRIVATE = "campushub.web.private:";
export const session = reactive({
  binding: "",
  expiresAt: "",
  me: null as Me | null,
  status: "checking",
  epoch: 0,
  message: "",
});
let timer: ReturnType<typeof setTimeout> | undefined;
export function limitSession() {
  if (session.status !== "limited") session.epoch++;
  session.me = null;
  session.status = "limited";
  session.message = "当前认证或账号受限。仍可查看本人认证状态、通知与申诉。";
}
export function clearSession(
  message = "",
  options: { keepEpoch?: boolean } = {},
) {
  clearTimeout(timer);
  if (!options.keepEpoch) session.epoch += 1;
  session.binding = "";
  session.expiresAt = "";
  session.me = null;
  session.status = "guest";
  session.message = message;
  try {
    sessionStorage.removeItem(KEY);
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith(PRIVATE))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* In-memory session is already cleared. */
  }
}
function schedule() {
  clearTimeout(timer);
  const remaining = Date.parse(session.expiresAt) - Date.now();
  if (remaining <= 0) {
    clearSession("会话已过期，请重新登录。");
    return;
  }
  timer = setTimeout(
    () => clearSession("会话已过期，请重新登录。"),
    Math.min(remaining, 2147483647),
  );
}
export function acceptSession(value: BrowserLogin) {
  checkedLogin(value);
  clearSession();
  session.binding = value.sessionId;
  session.expiresAt = value.expiresAt;
  session.status = "checking";
  schedule();
}
export function removeLegacySession() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* Login no longer uses browser storage. */
  }
}
export function privateKey(name: string) {
  if (!session.me) throw new Error("请先完成登录核验");
  return `${PRIVATE}${session.me.userId}:${name}`;
}
export function readPrivate<T>(name: string): T | null {
  const raw = sessionStorage.getItem(privateKey(name));
  return raw ? (JSON.parse(raw) as T) : null;
}
export function writePrivate(name: string, value: unknown) {
  sessionStorage.setItem(privateKey(name), JSON.stringify(value));
}
export function removePrivate(name: string) {
  sessionStorage.removeItem(privateKey(name));
}
