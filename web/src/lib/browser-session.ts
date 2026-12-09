export const sessionHeader = "X-CampusHub-Session";
export const sessionBootstrap = "cookie";

type Surface = "user" | "admin" | "ops";
type BrowserLogin = {
  tokenType: "Cookie";
  sessionId: string;
  expiresAt: string;
};
const channels = new Map<Surface, BroadcastChannel>();

export function checkedBinding(value: string | null) {
  if (!value || !/^[a-f0-9]{32}$/.test(value))
    throw new Error("服务没有返回有效的网页会话标识");
  return value;
}

export function checkedLogin(value: BrowserLogin) {
  if (
    value.tokenType !== "Cookie" ||
    !(Date.parse(value.expiresAt) > Date.now())
  )
    throw new Error("登录响应无效，请核对前端和后端版本");
  checkedBinding(value.sessionId);
  return value;
}

export function onBrowserSessionChange(surface: Surface, listener: () => void) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(`campushub.session.${surface}`);
  channels.set(surface, channel);
  channel.onmessage = ({ data }) => {
    if (data === "changed") listener();
  };
  return () => {
    if (channels.get(surface) === channel) channels.delete(surface);
    channel.close();
  };
}

export function notifyBrowserSessionChange(surface: Surface) {
  channels.get(surface)?.postMessage("changed");
}

export type { BrowserLogin };
