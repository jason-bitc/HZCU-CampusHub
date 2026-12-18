<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import AuthorHonor from "../components/AuthorHonor.vue";
import MemberGate from "../components/MemberGate.vue";
import MemberShortcut from "../components/MemberShortcut.vue";
import { get, message, send } from "../lib/api";
import { notifyBrowserSessionChange } from "../lib/browser-session";
import { clearSession, session } from "../lib/session";
import type { Catalog, Profile, Rewards, Wallet } from "../types";

const router = useRouter();
const limited = computed(() => session.status === "limited");
const profile = ref<Profile>();
const majors = ref<Catalog["majors"]>();
const wallet = ref<Wallet>();
const rewards = ref<Rewards>();
const unread = ref<number>();
const loggingOut = ref(false);
const logoutError = ref("");

type Summary = "profile" | "wallet" | "rewards" | "notifications";
const pending = reactive<Partial<Record<Summary, boolean>>>({});
const failures = reactive<Partial<Record<Summary, string>>>({});
const name = computed(() =>
  limited.value ? "我的校园账号" : profile.value?.nickname || "我的校园账号",
);
const identity = computed(() => {
  const major = majors.value?.find(
    (item) => item.id === profile.value?.majorId,
  )?.name;
  const stage = profile.value?.currentStage;
  return [
    major,
    stage === "ENROLLED" ? "在读" : stage === "GRADUATED" ? "已毕业" : "",
  ]
    .filter(Boolean)
    .join(" · ");
});
const rewardAvailable = computed(() => {
  const task = rewards.value;
  return (
    !!task &&
    ((task.login.eligible &&
      !task.login.claimed &&
      task.remainingDailyReward >= task.rules.loginReward) ||
      (task.reading.eligible &&
        !task.reading.claimed &&
        task.remainingDailyReward >= task.rules.readingReward))
  );
});
const rewardDescription = computed(() => {
  const task = rewards.value;
  if (!task) return "查看登录和阅读任务";
  if (task.login.claimed && task.reading.claimed) return "今日奖励已领完";
  if (task.remainingDailyReward === 0) return "今日已达领取上限";
  return rewardAvailable.value ? "有奖励可领取" : "查看登录和阅读任务";
});

const requests: Record<Summary, () => Promise<void>> = {
  async profile() {
    profile.value = await get<Profile>("/me/profile", true);
    if (profile.value.majorId !== null) {
      try {
        majors.value = (await get<Catalog>("/catalog")).majors;
      } catch {
        // An unavailable catalog does not prevent displaying the saved nickname.
        majors.value = undefined;
      }
    }
  },
  async wallet() {
    wallet.value = await get<Wallet>("/me/coins", true);
  },
  async rewards() {
    rewards.value = await get<Rewards>("/me/rewards", true);
  },
  async notifications() {
    unread.value = (
      await get<{ unreadCount: number }>(
        "/me/notifications?page=1&size=1",
        true,
      )
    ).unreadCount;
  },
};

async function load(kind: Summary) {
  if (
    pending[kind] ||
    (session.status !== "ready" && !(limited.value && kind === "notifications"))
  )
    return;
  pending[kind] = true;
  delete failures[kind];
  try {
    await requests[kind]();
  } catch (error) {
    failures[kind] = message(error);
  } finally {
    pending[kind] = false;
  }
}

async function logout() {
  loggingOut.value = true;
  logoutError.value = "";
  try {
    await send("/auth/logout", "POST");
    clearSession();
    notifyBrowserSessionChange("user");
    await router.replace("/");
  } catch (error) {
    logoutError.value = message(error);
  } finally {
    loggingOut.value = false;
  }
}

watch(
  () => session.status,
  (status) => {
    if (status === "ready" || status === "limited") void load("notifications");
    if (status === "ready") {
      void load("profile");
      void load("rewards");
      void load("wallet");
    }
  },
  { immediate: true },
);
</script>

<template>
  <MemberGate title="登录后查看个人中心" allow-limited>
    <div class="account-dashboard">
      <h1>我的</h1>
      <section
        class="account-identity"
        :class="{ limited }"
        aria-label="账号概况"
      >
        <span v-if="!limited" class="account-avatar" aria-hidden="true">{{
          [...name][0]
        }}</span>
        <div class="identity-text">
          <h2>{{ name }}</h2>
          <p v-if="!limited && identity">{{ identity }}</p>
          <AuthorHonor
            v-if="!limited && wallet?.honor && !failures.wallet"
            :honor="wallet.honor"
          />
          <span class="account-tag" :class="{ warning: limited }">
            {{ limited ? "认证或账号受限" : "校园邮箱已验证" }}
          </span>
        </div>
        <RouterLink v-if="!limited" class="button primary" to="/me/profile"
          >编辑资料</RouterLink
        >
        <RouterLink v-else class="button" to="/me/certification"
          >查看认证状态</RouterLink
        >
        <div v-if="!limited && failures.profile" class="identity-error">
          <span role="alert">个人资料读取失败。{{ failures.profile }}</span>
          <button type="button" class="text-button" @click="load('profile')">
            重试个人资料
          </button>
        </div>
      </section>

      <nav v-if="!limited" class="my-pulse" aria-label="我的动态">
        <RouterLink to="/me/notifications"
          >未读通知<strong>{{
            failures.notifications ? "查看" : (unread ?? "…")
          }}</strong></RouterLink
        >
        <RouterLink to="/me/wallet"
          >可用硬币<strong>{{
            failures.wallet ? "查看" : (wallet?.balance ?? "…")
          }}</strong></RouterLink
        >
        <RouterLink to="/me/wallet?section=rewards"
          >今日奖励<strong>{{
            failures.rewards
              ? "查看"
              : !rewards
                ? "…"
                : rewardAvailable
                  ? "可领取"
                  : rewards.login.claimed && rewards.reading.claimed
                    ? "已领完"
                    : "看任务"
          }}</strong></RouterLink
        >
      </nav>
      <div class="account-columns" :class="{ limited }">
        <section>
          <h2>待处理</h2>
          <div class="shortcut-group">
            <MemberShortcut
              to="/me/notifications"
              label="站内通知"
              description="查看回复和处理进度"
              icon="bell"
            >
              <span
                v-if="pending.notifications"
                class="shortcut-status"
                role="status"
                >读取中</span
              >
              <span
                v-else-if="!failures.notifications && unread !== undefined"
                class="account-tag"
                :class="{ unread: unread > 0 }"
              >
                {{ unread ? unread + " 条未读" : "暂无未读" }}
              </span>
            </MemberShortcut>
            <div v-if="failures.notifications" class="shortcut-error">
              <span role="alert"
                >通知摘要读取失败。{{ failures.notifications }}</span
              >
              <button
                type="button"
                class="text-button"
                @click="load('notifications')"
              >
                重试通知
              </button>
            </div>
            <template v-if="!limited">
              <MemberShortcut
                :to="{ path: '/me/wallet', query: { section: 'rewards' } }"
                label="今日奖励"
                :description="rewardDescription"
                icon="coin"
              >
                <span
                  v-if="pending.rewards"
                  class="shortcut-status"
                  role="status"
                  >读取中</span
                >
                <span
                  v-else-if="!failures.rewards && rewardAvailable"
                  class="account-tag warning"
                  >可领取</span
                >
              </MemberShortcut>
              <div v-if="failures.rewards" class="shortcut-error">
                <span role="alert"
                  >奖励状态读取失败。{{ failures.rewards }}</span
                >
                <button
                  type="button"
                  class="text-button"
                  @click="load('rewards')"
                >
                  重试奖励
                </button>
              </div>
            </template>
          </div>
        </section>
        <section v-if="!limited">
          <h2>常用入口</h2>
          <div class="shortcut-group">
            <MemberShortcut
              to="/favorites"
              label="我的收藏"
              description="回到想继续读的经验"
              icon="favorite"
            />
            <MemberShortcut
              to="/workspace"
              label="创作工作区"
              description="查看和管理已写的经验"
              icon="create"
            />
            <MemberShortcut
              :to="{ path: '/workspace', query: { state: 'DRAFT' } }"
              label="草稿"
              description="继续之前的创作"
              icon="draft"
            />
          </div>
        </section>
      </div>

      <section
        v-if="!limited"
        class="shortcut-group wallet-shortcut"
        aria-label="硬币与荣誉"
      >
        <MemberShortcut
          to="/me/wallet"
          label="硬币与荣誉"
          :description="
            wallet && !failures.wallet
              ? '可用硬币 ' +
                wallet.balance +
                ' · 累计有效贡献 ' +
                wallet.receivedContribution
              : undefined
          "
          icon="coin"
        >
          <span v-if="pending.wallet" class="shortcut-status" role="status"
            >读取中</span
          >
        </MemberShortcut>
        <div v-if="failures.wallet" class="shortcut-error">
          <span role="alert">钱包摘要读取失败。{{ failures.wallet }}</span>
          <button type="button" class="text-button" @click="load('wallet')">
            重试钱包
          </button>
        </div>
      </section>

      <section>
        <h2>账号与帮助</h2>
        <div class="shortcut-group">
          <MemberShortcut
            to="/me/certification"
            label="校园认证"
            description="查看校园邮箱验证状态"
            icon="shield"
          />
          <MemberShortcut
            v-if="!limited"
            to="/me/cases"
            label="反馈与举报进度"
            description="查看本人提交的记录"
            icon="cases"
          />
          <MemberShortcut
            :to="limited ? '/me/certification' : '/me/appeals'"
            label="限制与申诉"
            :description="
              limited ? '查看认证状态和复核入口' : '查看本人处理记录'
            "
            icon="lock"
          />
        </div>
      </section>
      <p v-if="logoutError" class="error" role="alert">{{ logoutError }}</p>
      <div class="account-exit">
        <button
          type="button"
          class="text-button"
          :disabled="loggingOut"
          @click="logout"
        >
          退出当前账号
        </button>
      </div>
    </div>
  </MemberGate>
</template>

<style scoped>
.account-dashboard {
  width: min(100%, 1060px);
  margin-inline: auto;
}
#main .account-dashboard > h1 {
  margin: 0 0 16px;
  font-weight: 700;
}
#main .account-dashboard section > h2 {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 650;
}
.account-identity {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
  min-height: 112px;
  margin-bottom: 20px;
  padding: 18px 22px;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--soft);
}
.account-identity.limited {
  grid-template-columns: minmax(0, 1fr) auto;
  background: var(--warning-bg);
}
.account-avatar {
  display: grid;
  place-items: center;
  width: 61px;
  height: 61px;
  background: var(--surface);
  border-radius: 16px;
  color: var(--brand);
  font-size: 24px;
  font-weight: 700;
}
.identity-text {
  min-width: 0;
  overflow-wrap: anywhere;
}
#main .identity-text :is(h2, p) {
  margin: 0;
}
#main .identity-text h2 {
  font-size: 22px;
  font-weight: 700;
}
.identity-text > p {
  color: var(--ink-2);
  font-size: 13px;
}
.identity-text .account-tag {
  margin-top: 4px;
  background: var(--surface);
}
.account-tag {
  display: inline-block;
  flex: none;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--soft);
  color: var(--brand);
  font-size: 12px;
  font-weight: 600;
}
.account-tag.warning {
  background: var(--warning-bg);
  color: var(--warning-ink);
}
.account-tag.unread {
  background: var(--danger-bg);
  color: var(--danger-ink);
}
.account-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr);
  align-items: start;
  gap: 16px;
  margin-bottom: 16px;
}
.account-columns.limited {
  grid-template-columns: minmax(0, 1fr);
}
.shortcut-group {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.shortcut-group > * + * {
  border-top: 1px solid var(--line-soft);
}
.wallet-shortcut {
  margin-bottom: 16px;
}
.shortcut-status {
  color: var(--ink-2);
  font-size: 12px;
}
.shortcut-error,
.identity-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 12px;
  padding: 4px 14px;
  color: var(--danger-ink);
  font-size: 13px;
}
.identity-error {
  grid-column: 1 / -1;
  padding: 0;
}
.account-exit {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
}
@media (max-width: 730px) {
  .account-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 480px) {
  .account-identity {
    grid-template-columns: auto minmax(0, 1fr);
    padding: 14px;
    gap: 12px;
  }
  .account-identity > .button {
    grid-column: 1 / -1;
    justify-content: center;
  }
  .account-avatar {
    width: 49px;
    height: 49px;
    border-radius: 13px;
    font-size: 20px;
  }
}
</style>
