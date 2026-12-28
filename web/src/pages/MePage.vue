<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import ActionIcon from "../components/ActionIcon.vue";
import AuthorHonor from "../components/AuthorHonor.vue";
import MemberGate from "../components/MemberGate.vue";
import MemberShortcut from "../components/MemberShortcut.vue";
import { get, message, send } from "../lib/api";
import { notifyBrowserSessionChange } from "../lib/browser-session";
import { clearSession, session } from "../lib/session";
import type {
  Catalog,
  Favorite,
  Owned,
  Page,
  Profile,
  Rewards,
  Wallet,
} from "../types";

const router = useRouter();
const limited = computed(() => session.status === "limited");
const profile = ref<Profile>();
const majors = ref<Catalog["majors"]>();
const wallet = ref<Wallet>();
const rewards = ref<Rewards>();
const unread = ref<number>();
const loggingOut = ref(false);
const logoutError = ref("");

interface EntryCounts {
  favorites: number | null;
  articles: number | null;
  drafts: number | null;
}
const counts = ref<EntryCounts>();
const entryCount = (value: number | null | undefined) =>
  typeof value === "number" ? `${value} 篇` : "";

type Summary =
  | "profile"
  | "wallet"
  | "rewards"
  | "notifications"
  | "counts";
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
  async counts() {
    const [owned, favorites] = await Promise.all([
      get<Page<Owned>>("/me/articles?page=1&size=100", true),
      get<Page<Favorite>>("/me/favorites?page=1&size=1", true),
    ]);
    const next: EntryCounts = {
      favorites: favorites.total,
      articles: null,
      drafts: null,
    };
    if (owned.total <= owned.items.length) {
      next.articles = owned.items.filter((row) =>
        ["PUBLISHED", "AUTHOR_OFFLINE", "ADMIN_HIDDEN"].includes(row.state),
      ).length;
      next.drafts = owned.items.filter((row) => row.state === "DRAFT").length;
    }
    counts.value = next;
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
      void load("counts");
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
          <div class="entry-grid">
            <RouterLink class="entry-tile" to="/favorites">
              <span class="entry-icon"><ActionIcon name="favorite" /></span>
              <strong>我的收藏</strong>
              <small>{{ entryCount(counts?.favorites) }}</small>
            </RouterLink>
            <RouterLink class="entry-tile" to="/workspace">
              <span class="entry-icon"><ActionIcon name="document" /></span>
              <strong>我的经验</strong>
              <small>{{ entryCount(counts?.articles) }}</small>
            </RouterLink>
            <RouterLink
              class="entry-tile"
              :to="{ path: '/workspace', query: { state: 'DRAFT' } }"
            >
              <span class="entry-icon"><ActionIcon name="create" /></span>
              <strong>草稿</strong>
              <small>{{ entryCount(counts?.drafts) }}</small>
            </RouterLink>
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
.entry-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.entry-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  min-height: 104px;
  padding: 16px 8px 12px;
  color: var(--ink);
  text-align: center;
  text-decoration: none;
}
.entry-tile + .entry-tile {
  border-left: 1px solid var(--line-soft);
}
.entry-tile:hover {
  background: var(--soft);
  text-decoration: none;
}
.entry-tile:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: -3px;
}
.entry-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--soft);
  color: var(--brand);
}
.entry-icon .action-icon {
  width: 20px;
  height: 20px;
}
.entry-tile strong {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
}
.entry-tile small {
  display: block;
  height: 16px;
  overflow: hidden;
  color: var(--ink-2);
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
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
