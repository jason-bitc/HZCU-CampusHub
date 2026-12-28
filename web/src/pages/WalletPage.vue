<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import MemberGate from "../components/MemberGate.vue";
import AuthorHonor from "../components/AuthorHonor.vue";
import { ApiError, get, message, send } from "../lib/api";
import { dateText } from "../lib/content";
import {
  readPrivate,
  removePrivate,
  session,
  writePrivate,
} from "../lib/session";
import type { Page, Rewards, Wallet } from "../types";

type RewardKind = "login" | "reading";
interface RewardRequest {
  requestId: string;
  sessionId?: string;
}
interface Event {
  eventId: string;
  action: string;
  articleId: number | null;
  delta: number;
  balanceAfter: number;
  occurredAt: string;
}
type Ledger = Page<Event> & { snapshot: number };
const wallet = ref<Wallet>();
const rewards = ref<Rewards>();
const route = useRoute();
const rewardHeading = ref<HTMLHeadingElement>();
const ledger = ref<Ledger>();
const pending = ref<Partial<Record<RewardKind, RewardRequest>>>({});
const busy = ref(false),
  error = ref(""),
  notice = ref("");
const time = ref(Date.now());
let offset = 0;
const timer = window.setInterval(() => {
  time.value = Date.now();
}, 1000);
onBeforeUnmount(() => clearInterval(timer));
const next = computed(
  () =>
    rewards.value?.readingSessions
      .slice()
      .sort((a, b) => Date.parse(a.claimableAt) - Date.parse(b.claimableAt))[0],
);
const seconds = computed(() =>
  next.value
    ? Math.max(
        0,
        Math.ceil(
          (Date.parse(next.value.claimableAt) - time.value - offset) / 1000,
        ),
      )
    : null,
);
const durationText = (value: number) => {
  const minutes = value / 60;
  return Number.isInteger(minutes) && minutes > 0
    ? `${minutes} 分钟`
    : `${value} 秒`;
};
const remainingText = (value: number) => {
  const total = Math.max(0, Math.ceil(value));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes && rest) return `${minutes} 分 ${rest} 秒`;
  return minutes ? `${minutes} 分钟` : `${rest} 秒`;
};
const daySecondsLeft = computed(() => {
  const date = rewards.value?.businessDate;
  if (!date) return null;
  const end = Date.parse(`${date}T00:00:00+08:00`) + 86400000;
  return Number.isFinite(end)
    ? Math.floor((end - time.value - offset) / 1000)
    : null;
});
const claimedText = "今天已领取，明天 0 点后可再领";
const loginReason = computed(() => {
  const task = rewards.value;
  if (!task || pending.value.login) return "";
  if (task.login.claimed) return claimedText;
  if (!task.login.eligible) return "登录状态已失效，重新登录后即可领取";
  return "";
});
const readingReason = computed(() => {
  const task = rewards.value;
  if (!task || pending.value.reading) return "";
  if (task.reading.claimed) return claimedText;
  const need = task.rules.readingSeconds;
  const duration = durationText(need);
  const left = daySecondsLeft.value;
  if (left !== null && left <= 0) return "今天已过领取时间，明天 0 点后可再领";
  if (seconds.value === 0) return "已达到计时门槛，可以领取";
  if (seconds.value !== null && seconds.value > 0) {
    if (left !== null && seconds.value > left)
      return `今天剩余时间不够读满 ${duration}，明天再来领取`;
    return `继续阅读即可领取，还差 ${remainingText(seconds.value)}`;
  }
  if (left !== null && left < need)
    return `今天剩余时间不够读满 ${duration}，明天再来领取`;
  if (!task.readingSessions.length)
    return `今天还没有开始阅读，先读满 ${duration}`;
  return `今天的阅读时长还不够，读满 ${duration}即可领取`;
});
const kinds = { login: "登录", reading: "阅读" };
const actions: Record<string, string> = {
  LOGIN_REWARD: "登录奖励",
  READING_REWARD: "阅读奖励",
  ARTICLE_COIN: "文章投币",
};
async function snapshot() {
  const [balance, tasks, page] = await Promise.all([
    get<Wallet>("/me/coins", true),
    get<Rewards>("/me/rewards", true),
    get<Ledger>("/me/coin-ledger?page=1&size=20", true),
  ]);
  wallet.value = balance;
  rewards.value = tasks;
  ledger.value = page;
  offset = Date.parse(tasks.serverTime) - Date.now();
  time.value = Date.now();
}
async function run(action: () => Promise<void>) {
  if (busy.value || session.status !== "ready") return;
  busy.value = true;
  error.value = "";
  try {
    await action();
  } catch (e) {
    error.value = message(e);
  } finally {
    busy.value = false;
  }
}
function load() {
  void run(async () => {
    for (const kind of ["login", "reading"] as const)
      pending.value[kind] =
        readPrivate<RewardRequest>(`reward:${kind}`) ?? undefined;
    await snapshot();
  });
}
function claim(kind: RewardKind) {
  if (
    !pending.value[kind] &&
    (!rewards.value ||
      rewards.value[kind].claimed ||
      (kind === "login"
        ? !rewards.value.login.eligible
        : seconds.value !== 0 || !next.value))
  )
    return;
  void run(async () => {
    notice.value = "";
    const key = `reward:${kind}`;
    if (!pending.value[kind]) {
      const payload: RewardRequest = { requestId: crypto.randomUUID() };
      if (kind === "reading") payload.sessionId = next.value!.sessionId;
      writePrivate(key, payload);
      pending.value[kind] = payload;
    }
    try {
      const receipt = await send<Event>(
        `/me/rewards/${kind}`,
        "POST",
        pending.value[kind],
      );
      removePrivate(key);
      pending.value[kind] = undefined;
      notice.value = `已领取${kinds[kind]}奖励 · +${receipt.delta} 币`;
    } catch (e) {
      if (
        e instanceof ApiError &&
        [
          "REWARD_ALREADY_CLAIMED",
          "READING_DAY_EXPIRED",
          "LOGIN_REQUIRED_TODAY",
          "NOT_FOUND",
        ].includes(e.code)
      ) {
        removePrivate(key);
        pending.value[kind] = undefined;
        await snapshot();
      }
      throw e;
    }
    await snapshot();
  });
}
function turn(page: number) {
  const saved = ledger.value;
  if (!saved) return;
  void run(async () => {
    ledger.value = await get(
      `/me/coin-ledger?page=${page}&size=${saved.size}&snapshot=${saved.snapshot}`,
      true,
    );
  });
}
onMounted(load);
watch(() => session.status, load);
watch(
  [() => route.query.section, rewardHeading],
  ([section, heading]) => {
    if (section === "rewards" && heading) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
    }
  },
  { flush: "post" },
);
</script>
<template>
  <MemberGate title="登录后查看硬币与账目">
    <div class="wallet-navigation">
      <RouterLink class="wallet-back" to="/me">‹ 返回我的</RouterLink>
    </div>
    <div class="page-heading service-page-heading">
      <div>
        <h1>我的硬币</h1>
        <p>每日进入即可领登录奖励，阅读奖励与本人账目都在这里。</p>
      </div>
      <button :disabled="busy" @click="load">刷新钱包</button>
    </div>
    <div class="service-page">
      <p v-if="busy" class="service-inline-note" role="status">
        正在读取或提交…
      </p>
      <p v-if="error" class="error service-inline-note" role="alert">
        {{ error }}
      </p>
      <p v-if="notice" class="success service-inline-note" role="status">
        {{ notice }}
      </p>
      <section
        v-if="rewards"
        class="panel service-card"
        aria-labelledby="wallet-rewards"
      >
        <h2 id="wallet-rewards" ref="rewardHeading" tabindex="-1">今日奖励</h2>
        <dl class="kv">
          <div>
            <dt>今日奖励 · {{ rewards.businessDate }}</dt>
            <dd>
              <span
                >已领 {{ rewards.rewardedToday }} 币 · 剩余额度
                {{ rewards.remainingDailyReward }} 币</span
              >
              <small>每日最多 {{ rewards.rules.dailyMaximum }} 币。</small>
            </dd>
          </div>
          <div>
            <dt>登录奖励</dt>
            <dd>
              <span>每日进入即可领取 {{ rewards.rules.loginReward }} 币</span>
              <small v-if="loginReason" class="reward-reason">{{
                loginReason
              }}</small>
              <div class="card-actions">
                <button
                  :disabled="
                    busy ||
                    (!pending.login &&
                      (!rewards.login.eligible || rewards.login.claimed))
                  "
                  @click="claim('login')"
                >
                  {{
                    pending.login
                      ? "核对上次登录奖励"
                      : rewards.login.claimed
                        ? "今日登录奖励已领"
                        : "领取登录奖励"
                  }}
                </button>
              </div>
            </dd>
          </div>
          <div>
            <dt>阅读奖励</dt>
            <dd>
              <span
                >阅读满 {{ durationText(rewards.rules.readingSeconds) }}可领取
                {{ rewards.rules.readingReward }} 币</span
              >
              <small v-if="readingReason" class="reward-reason">{{
                readingReason
              }}</small>
              <div class="card-actions">
                <button
                  :disabled="
                    busy ||
                    (!pending.reading &&
                      (rewards.reading.claimed || seconds !== 0))
                  "
                  @click="claim('reading')"
                >
                  {{
                    pending.reading
                      ? "核对上次阅读奖励"
                      : rewards.reading.claimed
                        ? "今日阅读奖励已领"
                        : "领取阅读奖励"
                  }}
                </button>
              </div>
            </dd>
          </div>
        </dl>
      </section>
      <section v-if="wallet" class="panel service-card" aria-label="硬币与奖励">
        <dl class="kv">
          <div>
            <dt>可用硬币</dt>
            <dd>
              <span>{{ wallet.balance }} 币</span>
              <small v-if="wallet.honor"
                >作者荣誉 · <AuthorHonor :honor="wallet.honor"
              /></small>
              <small v-else
                >当前暂无作者荣誉。硬币不能购买、提现或兑换现金。</small
              >
            </dd>
          </div>
          <div>
            <dt>累计有效贡献</dt>
            <dd>
              <span>{{ wallet.receivedContribution }} 币</span>
            </dd>
          </div>
          <div>
            <dt>本人账目</dt>
            <dd>
              <span v-if="ledger">{{ ledger.total }} 条记录</span>
              <RouterLink
                :to="{
                  path: '/me/wallet',
                  query: route.query,
                  hash: '#wallet-ledger',
                }"
                >查看账本</RouterLink
              >
            </dd>
          </div>
        </dl>
      </section>
      <section
        v-if="ledger"
        id="wallet-ledger"
        class="panel service-card wallet-ledger"
        aria-label="本人账目"
      >
        <h2>本人账目</h2>
        <p v-if="!ledger.total" class="service-empty">暂无账目。</p>
        <ul v-else class="service-list">
          <li v-for="row in ledger.items" :key="row.eventId">
            <div class="service-list-copy">
              <strong
                >{{ actions[row.action] || row.action }} ·
                {{ row.delta > 0 ? "+" : "" }}{{ row.delta }} 币</strong
              >
              <span
                >{{ dateText(row.occurredAt) }} · 当时余额
                {{ row.balanceAfter }} 币<span v-if="row.articleId"
                  >· 文章 {{ row.articleId }}</span
                ></span
              >
            </div>
          </li>
        </ul>
        <div v-if="ledger.total > ledger.size" class="service-foot">
          <span>共 {{ ledger.total }} 条</span>
          <nav class="pagination" aria-label="本人账目翻页">
            <button
              aria-label="上一页"
              :disabled="busy || ledger.page <= 1"
              @click="turn(ledger.page - 1)"
            >
              ‹</button
            ><span aria-current="page">{{ ledger.page }}</span
            ><button
              aria-label="下一页"
              :disabled="busy || ledger.page * ledger.size >= ledger.total"
              @click="turn(ledger.page + 1)"
            >
              ›
            </button>
          </nav>
        </div>
      </section>
    </div>
  </MemberGate>
</template>

<style scoped>
.wallet-navigation {
  width: min(1008px, 100%);
  margin-inline: auto;
}
.wallet-back {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 14px;
  font-weight: 600;
}
#wallet-rewards {
  scroll-margin-top: calc(var(--member-header-height, 65px) + 16px);
}
</style>
