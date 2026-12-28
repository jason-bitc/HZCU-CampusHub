<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ApiError, get, request } from "../lib/api";
import {
  accountTarget,
  newPasswordError,
  normalizeCampusEmail,
} from "../lib/account-input";
import {
  notifyBrowserSessionChange,
  type BrowserLogin,
} from "../lib/browser-session";
import { acceptSession, clearSession, session } from "../lib/session";
import type { Challenge, Me } from "../types";

type Mode = "login" | "register" | "reset";
type Field = "email" | "code" | "password";
const router = useRouter();
const route = useRoute();
const mode = ref<Mode>("login");
const email = ref("");
const password = ref("");
const code = ref("");
const visible = ref(false);
const challenge = ref<Challenge>();
const operation = ref<"send" | "submit" | "verify">();
const fields = ref<Partial<Record<Field, string>>>({});
const notice = ref("");
const error = ref("");
const traceId = ref("");
const verifyPending = ref(false);
const now = ref(Date.now());
const form = ref<HTMLFormElement>();
const heading = ref<HTMLElement>();
const errorBox = ref<HTMLElement>();
const sendButton = ref<HTMLButtonElement>();
let active = true;
const timer = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => {
  active = false;
  clearInterval(timer);
});

const signup = computed(() => mode.value !== "login");
const completeForm = computed(() => !signup.value || !!challenge.value);
const busy = computed(() => !!operation.value);
const expired = computed(() =>
  challenge.value ? Date.parse(challenge.value.expiresAt) <= now.value : false,
);
const remaining = computed(() =>
  challenge.value
    ? Math.max(
        0,
        Math.ceil((Date.parse(challenge.value.resendAt) - now.value) / 1000),
      )
    : 0,
);
const destination = computed(() => accountTarget(route.query.next));
const destinationPath = computed(() => destination.value.split(/[?#]/, 1)[0]);
const fromArticle = computed(() =>
  destinationPath.value.startsWith("/articles/"),
);
const fromWriting = computed(
  () =>
    destinationPath.value === "/workspace" ||
    destinationPath.value.startsWith("/editor/"),
);
const loginLabel = computed(() =>
  fromArticle.value
    ? "登录并回到文章"
    : fromWriting.value
      ? "登录并继续创作"
      : destinationPath.value === "/favorites"
        ? "登录并查看收藏"
        : "登录校园账号",
);
const campusEmailPrompt =
  "请输入学生或教师校园邮箱（如 name@stu.hzcu.edu.cn 或 name@hzcu.edu.cn）。";
const title = computed(() =>
  mode.value === "login"
    ? "校园账号登录"
    : mode.value === "register"
      ? "校园邮箱注册"
      : "找回密码",
);

function focusField(field: Field) {
  void nextTick(() =>
    form.value?.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus(),
  );
}
function fieldError(field: Field, message: string) {
  fields.value[field] = message;
  focusField(field);
}
function clearFeedback() {
  error.value = "";
  traceId.value = "";
  notice.value = "";
}
function pageError(message: string, cause?: unknown) {
  error.value = message;
  traceId.value = cause instanceof ApiError ? cause.traceId : "";
  void nextTick(() => errorBox.value?.focus());
}
function clearChallenge() {
  challenge.value = undefined;
  code.value = "";
  password.value = "";
  visible.value = false;
  fields.value = {};
  clearFeedback();
}
function switchMode(next: Mode, message = "") {
  mode.value = next;
  verifyPending.value = false;
  clearChallenge();
  notice.value = message;
  void nextTick(() => heading.value?.focus());
}
function editEmail() {
  clearChallenge();
  focusField("email");
}

function requestFailure(cause: unknown, context: "send" | "login" | "submit") {
  if (cause instanceof ApiError) {
    switch (cause.code) {
      case "LOGIN_FAILED":
        pageError("邮箱或密码不正确。请检查后重试，或选择忘记密码。", cause);
        return;
      case "ACCOUNT_EXISTS":
        switchMode("login", "此邮箱已有城院帮账号，请登录或找回密码。");
        return;
      case "CODE_INVALID":
        fieldError(
          "code",
          "验证码不可用，请确认使用最新邮件中的验证码，或重新获取。",
        );
        return;
      case "RATE_LIMITED":
        pageError(
          "操作过于频繁，请稍后再试。已收到的验证码可在有效期内尝试使用。",
          cause,
        );
        return;
      case "MAIL_UNAVAILABLE":
        pageError("验证码暂时无法发送，请稍后再试。", cause);
        return;
    }
  }
  const messages = {
    send: "暂时无法确认发送结果。请检查网络和收件箱，稍后可重新获取验证码。",
    login: "登录暂时未完成，请检查网络后重试。",
    submit:
      mode.value === "register"
        ? "暂时无法确认注册结果。请先尝试登录，或重新获取验证码后再注册。"
        : "暂时无法确认重置结果。请先尝试使用新密码登录。",
  };
  pageError(messages[context], cause);
}
async function sendCode() {
  if (busy.value || !signup.value || remaining.value > 0) return;
  clearFeedback();
  const value = normalizeCampusEmail(email.value);
  if (!value) {
    fieldError(
      "email",
      email.value.trim() ? campusEmailPrompt : "请输入校园邮箱。",
    );
    return;
  }
  fields.value.email = "";
  email.value = value;
  operation.value = "send";
  try {
    const result = await request<Challenge>(
      mode.value === "register"
        ? "/auth/registration-codes"
        : "/auth/password-reset-codes",
      { method: "POST", data: { email: value } },
    );
    if (!active) return;
    challenge.value = result;
    now.value = Date.now();
    code.value = "";
    fields.value.code = "";
    notice.value =
      mode.value === "register"
        ? "请查收验证码，也可查看垃圾邮件。"
        : "请求已受理。若此邮箱对应的账号可以重置，你将收到验证码。";
    focusField("code");
  } catch (cause) {
    if (active) requestFailure(cause, "send");
  } finally {
    operation.value = undefined;
  }
}
async function finishSession() {
  const binding = session.binding;
  try {
    const me = await get<Me>("/me", true);
    if (session.binding !== binding) return;
    session.me = me;
    session.status = "ready";
  } catch (cause) {
    if (session.status !== "limited") {
      if (!active) return;
      if (!session.binding) {
        switchMode("login", "请重新登录以继续。");
      } else {
        session.status = "error";
        verifyPending.value = true;
        pageError("登录已提交，暂时无法核验账号信息。请重试核验。", cause);
      }
      return;
    }
  }
  if (!active) return;
  verifyPending.value = false;
  const limitedDestination =
    destinationPath.value === "/me/notifications" ||
    destinationPath.value.startsWith("/me/appeals/");
  await router.replace(
    session.status === "limited" && !limitedDestination
      ? "/me/certification"
      : destination.value,
  );
}
async function beginSession(value: string, secret: string) {
  const login = await request<BrowserLogin>("/auth/login", {
    method: "POST",
    data: { email: value, password: secret },
  });
  acceptSession(login);
  password.value = "";
  visible.value = false;
  notifyBrowserSessionChange("user");
  await finishSession();
}
async function retryVerification() {
  if (busy.value) return;
  clearFeedback();
  operation.value = "verify";
  try {
    await finishSession();
  } finally {
    operation.value = undefined;
  }
}
async function submit() {
  if (busy.value || verifyPending.value) return;
  if (signup.value && !challenge.value) {
    await sendCode();
    return;
  }
  clearFeedback();
  fields.value = {};
  const value = normalizeCampusEmail(email.value);
  if (!value) {
    fieldError(
      "email",
      email.value.trim() ? campusEmailPrompt : "请输入校园邮箱。",
    );
    return;
  }
  const requestedMode = mode.value;
  const issued = challenge.value;
  if (requestedMode !== "login") {
    if (!issued || !(Date.parse(issued.expiresAt) > Date.now())) {
      fields.value.code = "验证码已过期，请重新获取。";
      void nextTick(() => sendButton.value?.focus());
      return;
    }
    if (!/^[0-9]{6}$/.test(code.value.trim())) {
      fieldError("code", "请输入邮件中的 6 位数字验证码。");
      return;
    }
  }
  const secret = password.value;
  const reason =
    requestedMode === "login"
      ? secret
        ? ""
        : "请输入城院帮密码。"
      : newPasswordError(secret);
  if (reason) {
    fieldError("password", reason);
    return;
  }

  operation.value = "submit";
  try {
    if (requestedMode === "login") {
      await beginSession(value, secret);
    } else if (issued) {
      const registered = requestedMode === "register";
      await request(registered ? "/auth/register" : "/auth/password-resets", {
        method: "POST",
        data: {
          email: value,
          password: secret,
          challengeId: issued.challengeId,
          code: code.value.trim(),
        },
      });
      if (!active) return;
      if (registered) {
        switchMode("login", "注册成功，正在为你登录。");
        try {
          await beginSession(value, secret);
        } catch {
          if (active)
            switchMode("login", "注册成功，请使用刚设置的城院帮密码登录。");
        }
      } else {
        clearSession();
        notifyBrowserSessionChange("user");
        switchMode("login", "密码已重置，请使用新密码登录。");
      }
    }
  } catch (cause) {
    if (active)
      requestFailure(cause, requestedMode === "login" ? "login" : "submit");
  } finally {
    operation.value = undefined;
  }
}
</script>

<template>
  <div class="account-layout account-compact">
    <section class="account-intro">
      <svg class="campus-art" viewBox="0 0 360 198" aria-hidden="true">
        <circle cx="262" cy="57" r="32" fill="#efbb6c" />
        <path fill="#acdaca" d="M0 133Q67 45 145 94T289 95T360 72V177H0Z" />
        <path fill="#64b2a0" d="M0 97Q78 154 155 130T360 100V178H0Z" />
        <g
          fill="#fffaf1"
          stroke="#186359"
          stroke-width="2.4"
          stroke-linejoin="round"
        >
          <path d="M67 158V96H243V158Z" />
          <path d="M57 96L78 78H232L254 96Z" fill="#247f6b" />
          <path d="M128 160V59L155 38L182 59V160Z" />
          <path d="M119 63L155 30L191 63H180L155 44L130 63Z" fill="#166a5a" />
          <circle cx="155" cy="76" r="12" />
          <path d="M155 68V76L161 79" fill="none" />
          <path d="M142 160V126a13 13 0 0 1 26 0V160Z" fill="#256957" />
          <path
            v-for="x in [80, 98, 116, 194, 212, 230]"
            :key="x"
            :d="'M' + x + ' 107v15m0 8v15'"
            stroke-width="6"
          />
        </g>
        <g fill="#0d6555">
          <path d="M0 156Q65 138 154 164Q251 121 360 150V198H0Z" />
          <path
            v-for="x in [35, 276, 304]"
            :key="x"
            :d="'M' + x + ' 162q-33-18 0-83q33 65 0 83Z'"
          />
        </g>
        <path d="M211 157Q132 174 239 198H138Q93 169 211 157" fill="#fcf2d6" />
        <path
          d="M204 34q8-3 12 5q2-9 10-10M66 46q9 0 13 8q6-8 14-6"
          stroke="#176858"
          fill="none"
          stroke-width="2.5"
          stroke-linecap="round"
        />
      </svg>
      <h1 ref="heading" tabindex="-1">{{ title }}</h1>
      <p v-if="mode === 'login'">学生、教师均可登录，收藏经验、参与交流。</p>
      <p v-else-if="mode === 'register'">
        学生与教师均可验证校园邮箱，创建账号。
      </p>
      <p v-else>学生或教师通过校园邮箱重设密码。</p>
    </section>
    <section class="panel account-panel">
      <div v-if="mode !== 'reset'" class="access-tabs">
        <button
          v-for="key in ['login', 'register'] as const"
          :key="key"
          type="button"
          :aria-pressed="mode === key"
          :disabled="busy || verifyPending"
          @click="key !== mode && switchMode(key)"
        >
          {{ key === "login" ? "登录" : "注册校园账号" }}
        </button>
      </div>
      <div v-if="signup" class="steps" aria-label="验证进度">
        <span :aria-current="!challenge ? 'step' : undefined">① 校园邮箱</span>
        <span :aria-current="challenge ? 'step' : undefined"
          >② 验证并设置密码</span
        >
      </div>
      <p v-if="notice" class="success" role="status">{{ notice }}</p>
      <div
        v-if="error"
        ref="errorBox"
        class="error account-error"
        tabindex="-1"
      >
        <p role="alert">{{ error }}</p>
        <small v-if="traceId">问题编号 {{ traceId }}</small>
      </div>
      <div v-if="verifyPending">
        <button
          class="primary full"
          type="button"
          :disabled="busy"
          @click="retryVerification"
        >
          {{ busy ? "正在核验…" : "重试核验" }}
        </button>
      </div>
      <form v-else ref="form" novalidate @submit.prevent="submit">
        <fieldset :disabled="busy">
          <div class="account-field">
            <label for="account-email">校园邮箱</label>
            <input
              id="account-email"
              v-model="email"
              name="email"
              type="email"
              required
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              :readonly="signup && !!challenge"
              :aria-invalid="fields.email ? true : undefined"
              :aria-describedby="
                fields.email
                  ? 'account-email-help account-email-error'
                  : 'account-email-help'
              "
              @input="fields.email = ''"
            />
            <p id="account-email-help" class="hint">
              {{
                email && normalizeCampusEmail(email)
                  ? "校园邮箱格式正确"
                  : "支持学生 @stu.hzcu.edu.cn 与教师 @hzcu.edu.cn 校园邮箱。"
              }}
            </p>
            <p
              v-if="fields.email"
              id="account-email-error"
              class="account-field-error"
            >
              {{ fields.email }}
            </p>
          </div>
          <template v-if="signup && challenge">
            <button
              type="button"
              class="text-button account-edit"
              @click="editEmail"
            >
              修改邮箱
            </button>
            <div class="account-field">
              <label for="account-code">邮箱验证码</label>
              <div class="account-input-actions">
                <input
                  id="account-code"
                  v-model="code"
                  name="code"
                  required
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  :aria-invalid="fields.code ? true : undefined"
                  :aria-describedby="
                    fields.code
                      ? 'account-code-help account-code-error'
                      : 'account-code-help'
                  "
                  @input="fields.code = ''"
                />
                <button
                  ref="sendButton"
                  type="button"
                  :disabled="remaining > 0"
                  @click="sendCode"
                >
                  {{
                    operation === "send"
                      ? "正在发送…"
                      : remaining
                        ? `${remaining} 秒后可重发`
                        : "重新获取"
                  }}
                </button>
              </div>
              <p id="account-code-help" class="hint">
                {{
                  expired
                    ? "验证码已过期，请重新获取。"
                    : `使用最新邮件中的 6 位数字，有效期至 ${new Date(challenge.expiresAt).toLocaleTimeString("zh-CN")}。`
                }}
              </p>
              <p
                v-if="fields.code"
                id="account-code-error"
                class="account-field-error"
              >
                {{ fields.code }}
              </p>
            </div>
          </template>
          <div v-if="completeForm" class="account-field">
            <div class="label-row">
              <label for="account-password">{{
                signup ? "设置城院帮密码" : "城院帮密码"
              }}</label>
              <button
                v-if="!signup"
                type="button"
                class="text-button"
                @click="switchMode('reset')"
              >
                忘记密码？
              </button>
            </div>
            <div class="account-input-actions">
              <input
                id="account-password"
                v-model="password"
                name="password"
                :type="visible ? 'text' : 'password'"
                required
                autocapitalize="none"
                spellcheck="false"
                :autocomplete="signup ? 'new-password' : 'current-password'"
                :aria-invalid="fields.password ? true : undefined"
                :aria-describedby="
                  [
                    signup ? 'account-password-help' : '',
                    fields.password ? 'account-password-error' : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                "
                @input="fields.password = ''"
              />
              <button
                type="button"
                aria-controls="account-password"
                @click="visible = !visible"
              >
                {{ visible ? "隐藏密码" : "显示密码" }}
              </button>
            </div>
            <p v-if="signup" id="account-password-help" class="hint">
              <span
                :class="{
                  'valid-hint': password && !newPasswordError(password),
                }"
                aria-live="polite"
                >{{
                  password
                    ? newPasswordError(password) || "✓ 密码格式符合要求"
                    : "请单独设置 8–64 个字符的密码。"
                }}</span
              >
            </p>
            <p
              v-if="fields.password"
              id="account-password-error"
              class="account-field-error"
            >
              {{ fields.password }}
            </p>
          </div>
          <button
            v-if="!signup || challenge"
            class="primary full"
            type="submit"
          >
            {{
              operation === "submit"
                ? "正在处理…"
                : mode === "login"
                  ? loginLabel
                  : mode === "register"
                    ? "注册并登录"
                    : "重置密码"
            }}
          </button>
          <button v-else class="primary full" type="submit">
            {{ operation === "send" ? "正在发送…" : "获取邮箱验证码" }}
          </button>
        </fieldset>
      </form>
      <div v-if="mode !== 'login'" class="account-secondary">
        <button
          type="button"
          class="text-button"
          :disabled="busy || verifyPending"
          @click="switchMode('login')"
        >
          返回登录
        </button>
      </div>
      <RouterLink v-if="fromArticle" class="account-return" :to="destination"
        >继续阅读文章</RouterLink
      >
      <RouterLink v-else class="account-return" to="/discover">返回发现经验</RouterLink>
    </section>
  </div>
</template>

<style scoped>
.account-field {
  margin-bottom: 16px;
}
.account-field > label,
.label-row > label {
  display: block;
  margin-bottom: 5px;
}
.account-field input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
}
.account-field input[readonly] {
  background: #f3f6f4;
}
.account-field input[aria-invalid="true"] {
  border-color: #8b2828;
}
.account-field-error {
  color: #8b2828;
  margin: 5px 0 0;
  font-size: 14px;
}
.account-input-actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: stretch;
  gap: 8px;
}
.account-input-actions button {
  min-height: 44px;
  white-space: nowrap;
}
.account-edit {
  display: block;
  margin: -10px 0 12px;
}
.account-error {
  overflow-wrap: anywhere;
}
.account-error p {
  margin: 0;
}
.account-secondary {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
}
.account-secondary button,
.account-return,
.account-edit {
  min-height: 32px;
}
#main .account-panel form fieldset > .primary.full {
  width: 100%;
  min-height: 44px;
  margin-bottom: 10px;
}
.account-return {
  display: inline-flex;
  align-items: center;
  color: #0d6b57;
}
</style>
