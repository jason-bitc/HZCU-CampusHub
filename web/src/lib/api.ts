import { clearSession, limitSession, session } from "./session.ts";
import {
  checkedBinding,
  sessionBootstrap,
  sessionHeader,
} from "./browser-session.ts";

export class ApiError extends Error {
  status: number;
  code: string;
  traceId: string;
  constructor(status: number, code: string, message: string, traceId = "") {
    super(message);
    this.status = status;
    this.code = code;
    this.traceId = traceId;
  }
}
export function message(error: unknown) {
  if (error instanceof ApiError)
    return `${error.message}${error.traceId ? `（追踪 ${error.traceId}）` : ""}`;
  return error instanceof Error ? error.message : "请求未完成，请重试";
}
interface Options {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  data?: unknown;
  auth?: boolean;
  form?: FormData;
  blob?: boolean;
}
export async function request<T>(
  path: string,
  options: Options = {},
): Promise<T> {
  const { auth = false, method = "GET", data, form, blob = false } = options;
  const bootstrap =
    auth && path === "/me" && method === "GET" && !session.binding;
  const epoch = session.epoch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), form ? 60000 : 20000);
  try {
    if (
      typeof __CAMPUSHUB_STATIC_DEMO__ !== "undefined" &&
      __CAMPUSHUB_STATIC_DEMO__
    ) {
      const { staticDemoLookup } = await import("../demo/static-demo");
      const demo = staticDemoLookup(method, path);
      if (demo !== undefined) return demo as T;
      throw new ApiError(
        503,
        "STATIC_DEMO",
        auth
          ? "GitHub Pages 静态展示版不提供登录与账号功能，请在本地启动业务后端后使用完整版。"
          : "GitHub Pages 静态展示版不提供该功能，请在本地启动业务后端后使用完整版。",
      );
    }
    if (
      auth &&
      !bootstrap &&
      (!session.binding ||
        (session.expiresAt && !(Date.parse(session.expiresAt) > Date.now())))
    ) {
      clearSession("请重新登录校园账号。");
      throw new ApiError(401, "UNAUTHORIZED", "请重新登录校园账号");
    }
    if (
      auth &&
      session.status === "limited" &&
      !/^\/(?:auth\/logout|me\/certification(?:\/reverification(?:-codes)?)?|me\/notifications(?:\/[1-9]\d*\/read)?|me\/appeals(?:\/[1-9]\d*)?)$/.test(
        path.split("?")[0],
      )
    )
      throw new ApiError(403, "ACCESS_RESTRICTED", "当前认证或账号受限。");
    const headers: Record<string, string> = {};
    if (auth || (method === "POST" && path === "/auth/login"))
      headers[sessionHeader] =
        session.binding && auth ? session.binding : sessionBootstrap;
    if (data !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: form ?? (data === undefined ? undefined : JSON.stringify(data)),
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (auth && epoch !== session.epoch)
      throw new ApiError(409, "SESSION_CHANGED", "会话已变化，已忽略旧请求");
    if (blob && response.ok) {
      const value = await response.blob();
      if (auth && epoch !== session.epoch)
        throw new ApiError(409, "SESSION_CHANGED", "会话已变化，已忽略旧请求");
      return value as T;
    }
    const value: unknown = await response.json().catch(() => null);
    if (auth && epoch !== session.epoch)
      throw new ApiError(409, "SESSION_CHANGED", "会话已变化，已忽略旧请求");
    if (
      bootstrap &&
      (response.ok ||
        (value &&
          typeof value === "object" &&
          "code" in value &&
          value.code === "ACCESS_RESTRICTED"))
    )
      session.binding = checkedBinding(response.headers.get(sessionHeader));
    if (
      auth &&
      response.status === 409 &&
      value &&
      typeof value === "object" &&
      "code" in value &&
      value.code === "SESSION_CHANGED"
    )
      clearSession("网页会话已变化，请刷新页面。");
    if (
      auth &&
      (response.status === 401 ||
        (response.status === 403 &&
          value &&
          typeof value === "object" &&
          "code" in value &&
          value.code === "ACCESS_RESTRICTED"))
    )
      if (response.status === 403) limitSession();
      else if (bootstrap) clearSession("", { keepEpoch: true });
      else clearSession("会话已失效，请重新登录。");
    if (!value || typeof value !== "object" || !("code" in value)) {
      if (!response.ok)
        throw new ApiError(
          response.status,
          `HTTP_${response.status}`,
          response.status >= 500
            ? "服务暂时不可用，请稍后重试。"
            : "请求未完成，请稍后重试。",
        );
      throw new Error("服务响应格式不正确");
    }
    if (!response.ok || value.code !== "OK") {
      throw new ApiError(
        response.status,
        String(value.code),
        "message" in value ? String(value.message) : "请求未完成",
        "traceId" in value ? String(value.traceId) : "",
      );
    }
    if (!("data" in value)) throw new Error("服务响应缺少数据");
    return value.data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === "AbortError")
      throw new Error(
        "请求超时，结果尚未确认。创建、上传或发布请用原请求重试。",
      );
    if (error instanceof TypeError)
      throw new Error("无法连接服务，请检查网络并重试。");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
export function get<T>(path: string, auth = false) {
  return request<T>(path, { auth });
}
export function send<T>(
  path: string,
  method: "POST" | "PUT" | "DELETE",
  data?: unknown,
) {
  return request<T>(path, { method, data, auth: true });
}
