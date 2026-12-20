<script setup lang="ts">
import ActionIcon from "../components/ActionIcon.vue";
import { nextTick, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { get, message, send } from "../lib/api";
import {
  readPrivate,
  removePrivate,
  session,
  writePrivate,
} from "../lib/session";
import { compactDateText as dateText, stateName } from "../lib/content";
import type { Owned, Page } from "../types";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import OperationFeedback from "../components/OperationFeedback.vue";
import { operationFailure, type Feedback } from "../lib/feedback";
import MemberGate from "../components/MemberGate.vue";
const router = useRouter();
const route = useRoute();
const result = ref<Page<Owned> & { publishingRestricted?: boolean }>();
const page = ref(1);
const busy = ref(false);
const error = ref("");
const filter = ref("ALL");
const pending = ref("");
const confirmation = ref<InstanceType<typeof ConfirmDialog>>();
const working = ref<Record<number, boolean>>({});
const rowFeedback = ref<Record<number, Feedback>>({});
const creating = ref(false);
const createFeedback = ref<Feedback>();
let loadVersion = 0;
let asking = false;
const transitions = {
  unpublish: {
    label: "下架",
    detail: "下架后读者将无法访问这篇文章，草稿仍可编辑。",
  },
  restore: {
    label: "恢复上次公开版本",
    detail: "读者将可以访问上次公开的版本。当前草稿会继续单独保存。",
  },
  delete: {
    label: "删除",
    detail: "删除后，文章无法公开访问，也无法继续编辑或恢复。",
  },
};
const states = [
  "ALL",
  "DRAFT",
  "PUBLISHED",
  "AUTHOR_OFFLINE",
  "ADMIN_HIDDEN",
  "DELETED",
];
function restoreFilter() {
  const requested =
    typeof route.query.state === "string" ? route.query.state : "ALL";
  filter.value = states.includes(requested) ? requested : "ALL";
  page.value = 1;
}
restoreFilter();
watch(
  () => route.query.state,
  () => {
    restoreFilter();
    result.value = undefined;
    void load();
  },
);
function chooseFilter(state: string) {
  void router.replace({ query: state === "ALL" ? {} : { state } });
}
async function load() {
  if (session.status !== "ready") return;
  const version = ++loadVersion;
  busy.value = true;
  error.value = "";
  try {
    pending.value = readPrivate<string>("create") || "";
    const requested = filter.value === "ALL" ? "" : `&state=${filter.value}`;
    let listing = await get<NonNullable<typeof result.value>>(
      `/me/articles?page=${page.value}&size=20${requested}`,
      true,
    );
    if (version !== loadVersion) return;
    if (!listing.items.length && page.value > 1) {
      const lastPage = Math.max(1, Math.ceil(listing.total / listing.size));
      if (lastPage < page.value) {
        page.value = lastPage;
        listing = await get(
          `/me/articles?page=${page.value}&size=20${requested}`,
          true,
        );
      }
    }
    if (version === loadVersion) result.value = listing;
  } catch (e) {
    if (version === loadVersion) error.value = message(e);
  } finally {
    if (version === loadVersion) busy.value = false;
  }
}
async function create() {
  if (creating.value) return;
  creating.value = true;
  createFeedback.value = undefined;
  try {
    if (!pending.value) {
      const key = crypto.randomUUID();
      writePrivate("create", key);
      pending.value = key;
    }
    const r = await send<{ articleId: number }>("/me/articles", "POST", {
      requestId: pending.value,
    });
    removePrivate("create");
    pending.value = "";
    await router.push(`/editor/${r.articleId}`);
  } catch (e) {
    createFeedback.value = operationFailure(
      e,
      "创建结果待确认，请沿用原请求重试。",
    );
  } finally {
    creating.value = false;
  }
}
async function transition(
  item: Owned,
  action: keyof typeof transitions,
  origin: Event,
) {
  const id = item.articleId;
  if (busy.value || asking || working.value[id]) return;
  const change = transitions[action];
  const title = item.title || "未命名草稿";
  const previousButton = origin.currentTarget as HTMLElement;
  asking = true;
  try {
    if (
      !(await confirmation.value?.ask(
        {
          title: change.label + "《" + title + "》？",
          detail: change.detail,
          action: "确认" + change.label,
        },
        previousButton,
      ))
    )
      return;
  } finally {
    asking = false;
  }
  working.value[id] = true;
  delete rowFeedback.value[id];
  try {
    const receipt =
      action === "delete"
        ? await send<Pick<Owned, "state" | "revision">>(
            `/me/articles/${id}?expectedRevision=${item.revision}`,
            "DELETE",
          )
        : await send<Pick<Owned, "state" | "revision">>(
            `/me/articles/${id}/${action}`,
            "POST",
            { expectedRevision: item.revision },
          );
    if (receipt.state === "DELETED") removePrivate(`draft:${id}`);
    const row = result.value?.items.find((entry) => entry.articleId === id);
    if (!row) return;
    row.state = receipt.state;
    row.revision = receipt.revision;
    const actions = new Set(row.allowedActions || []);
    actions.delete("UNPUBLISH");
    actions.delete("RESTORE");
    actions.delete("VIEW_PUBLIC");
    if (row.state === "PUBLISHED") {
      actions.add("VIEW_PUBLIC");
      actions.add("UNPUBLISH");
    } else if (
      row.state === "AUTHOR_OFFLINE" &&
      !result.value?.publishingRestricted
    ) {
      actions.add("RESTORE");
    }
    row.allowedActions = row.state === "DELETED" ? [] : [...actions];
    rowFeedback.value[id] = {
      kind: "success",
      text: `当前状态为${stateName[receipt.state]}。`,
    };
    await nextTick();
    const focus = document.getElementById("work-title-" + id);
    if (!previousButton.isConnected && document.activeElement === document.body)
      focus?.focus({ preventScroll: true });
  } catch (e) {
    rowFeedback.value[id] = operationFailure(
      e,
      "结果待确认。请重新读取文章状态。",
    );
  } finally {
    working.value[id] = false;
  }
}
onMounted(() => {
  void load();
  autoCreate();
});
function permits(
  item: Owned,
  action: NonNullable<Owned["allowedActions"]>[number],
  fallback: boolean,
) {
  return item.allowedActions?.includes(action) ?? fallback;
}
watch(
  () => session.status,
  () => {
    void load();
    autoCreate();
  },
);
// 顶栏“写经验”带 ?new=1 进入时直接创建新草稿。
function autoCreate() {
  if (route.query.new !== "1" || session.status !== "ready" || creating.value)
    return;
  void router.replace({ path: "/workspace", query: {} });
  void create();
}
</script>
<template>
  <MemberGate title="登录后管理你的文章"
    ><ConfirmDialog ref="confirmation" />
    <div class="page-heading workspace-heading studio-banner">
      <div>
        <h1>我的作品</h1>
        <p>记录准备过程，分享面试复盘。</p>
      </div>
      <button class="primary" :disabled="creating" @click="create">
        <ActionIcon name="write" />{{ pending ? "继续上次创建" : "写一篇经验" }}
      </button>
    </div>
    <OperationFeedback
      :feedback="createFeedback"
      :processing="creating ? '正在创建草稿…' : undefined"
    />
    <p v-if="pending && !creating" class="notice">
      上次创建结果尚未确认，再次点击会沿用原请求。
    </p>
    <section class="panel workspace-card" aria-label="作品列表">
      <div class="workspace-tabs" aria-label="文章状态">
        <button
          v-for="state in states"
          :key="state"
          :aria-pressed="filter === state"
          :disabled="busy"
          @click="chooseFilter(state)"
        >
          {{
            state === "ALL"
              ? "全部"
              : state === "AUTHOR_OFFLINE"
                ? "已下架"
                : stateName[state]
          }}
        </button>
      </div>
      <p v-if="error" class="error workspace-inline-note" role="alert">
        {{ error }} <button @click="load">重新读取状态</button>
      </p>
      <p v-if="busy" class="workspace-inline-note" role="status">
        正在读取文章列表…
      </p>
      <p v-if="result?.publishingRestricted" class="hint workspace-inline-note">
        当前账号发布受限。可保存草稿并查看<RouterLink to="/me/appeals"
          >限制与申诉</RouterLink
        >。
      </p>
      <ul v-if="result?.items.length" class="work-list" aria-label="作品">
        <li
          v-for="item in result.items"
          :key="item.articleId"
          class="work-item"
        >
          <div class="work-item-info">
            <p class="state-label" :data-state="item.state">
              <ActionIcon
                :name="item.state === 'DRAFT' ? 'write' : 'user'"
                v-if="item.state === 'DRAFT'"
              />
              {{ stateName[item.state] }}
            </p>
            <h2 :id="'work-title-' + item.articleId" tabindex="-1">
              <RouterLink
                v-if="permits(item, 'VIEW_DRAFT', item.state !== 'DELETED')"
                :to="`/editor/${item.articleId}`"
                >{{ item.title || "未命名草稿" }}</RouterLink
              >
              <RouterLink
                v-else-if="permits(item, 'VIEW_PUBLIC', false)"
                :to="`/articles/${item.articleId}`"
                >{{ item.title }}</RouterLink
              >
              <span v-else>{{ item.title }}</span>
            </h2>

            <p class="work-item-meta">
              <time :datetime="item.updatedAt">{{
                dateText(item.updatedAt)
              }}</time>
              <span>修订 {{ item.revision }}</span>
            </p>
          </div>
          <div class="work-item-controls">
            <div class="workspace-row-actions">
              <RouterLink
                v-if="
                  item.allowedActions?.includes('VIEW_DRAFT') ??
                  item.state !== 'DELETED'
                "
                :class="{
                  button: item.state === 'DRAFT',
                  primary: item.state === 'DRAFT',
                }"
                :to="`/editor/${item.articleId}`"
                >{{
                  item.state === "ADMIN_HIDDEN" ? "查看草稿" : "继续编辑"
                }}</RouterLink
              ><RouterLink
                v-if="
                  item.allowedActions?.includes('VIEW_PUBLIC') ??
                  item.state === 'PUBLISHED'
                "
                :to="`/articles/${item.articleId}`"
                >查看公开文章</RouterLink
              >
              <button
                v-if="
                  item.allowedActions?.includes('UNPUBLISH') ??
                  item.state === 'PUBLISHED'
                "
                class="text-button workspace-danger"
                :disabled="busy || working[item.articleId]"
                @click="transition(item, 'unpublish', $event)"
              >
                下架</button
              ><button
                v-if="
                  item.allowedActions?.includes('RESTORE') ??
                  item.state === 'AUTHOR_OFFLINE'
                "
                class="text-button"
                :disabled="busy || working[item.articleId]"
                @click="transition(item, 'restore', $event)"
              >
                恢复上次公开版本
              </button>
              <button
                v-if="item.allowedActions?.includes('DELETE')"
                class="text-button workspace-danger"
                :disabled="busy || working[item.articleId]"
                @click="transition(item, 'delete', $event)"
              >
                删除
              </button>
            </div>
            <OperationFeedback
              :feedback="rowFeedback[item.articleId]"
              :processing="
                working[item.articleId] ? '正在处理文章状态…' : undefined
              "
            />
            <button
              v-if="
                rowFeedback[item.articleId] &&
                rowFeedback[item.articleId]?.kind !== 'success'
              "
              class="text-button"
              :disabled="busy"
              @click="load"
            >
              重新读取状态
            </button>
            <p v-if="item.state === 'ADMIN_HIDDEN'" class="hint">
              管理员隐藏的文章不能自行修改、发布或恢复。
            </p>
          </div>
        </li>
      </ul>
      <section v-else-if="!busy && result" class="workspace-empty">
        <ActionIcon name="write" />
        <h2>
          {{ filter === "ALL" ? "从第一篇经验开始" : "还没有此状态的文章" }}
        </h2>
        <p>
          {{
            filter === "ALL"
              ? "点击「写一篇经验」创建第一份草稿。"
              : "切换到「全部」可查看其他状态的作品。"
          }}
        </p>
        <button
          v-if="filter !== 'ALL'"
          type="button"
          @click="chooseFilter('ALL')"
        >
          查看全部作品
        </button>
      </section>
      <div v-if="result" class="workspace-foot">
        <span aria-live="polite">当前 {{ result.total }} 条作品</span>
        <nav
          v-if="result.total > result.size"
          class="pagination"
          aria-label="工作区翻页"
        >
          <button
            aria-label="上一页"
            :disabled="busy || page <= 1"
            @click="
              page--;
              load();
            "
          >
            ‹</button
          ><span aria-current="page">{{ page }}</span
          ><button
            aria-label="下一页"
            :disabled="busy || page * result.size >= result.total"
            @click="
              page++;
              load();
            "
          >
            ›
          </button>
        </nav>
      </div>
    </section></MemberGate
  >
</template>

<style scoped>
#main .workspace-card {
  display: grid;
  gap: 12px;
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}
#main .workspace-card,
#main .workspace-heading {
  max-width: 1120px;
  margin-inline: auto;
}
#main .workspace-tabs {
  padding: 0;
  gap: 8px;
  border: 0;
  background: transparent;
}
#main .workspace-tabs button {
  min-height: 44px;
  min-width: 44px;
  margin-bottom: 0;
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: white;
}
#main .workspace-tabs button[aria-pressed="true"] {
  background: var(--brand);
  border-color: var(--brand);
  color: white;
}
.work-list {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.work-item,
.workspace-empty {
  padding: 18px 20px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: white;
}
.work-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px 28px;
}
.work-item-info h2 {
  margin: 6px 0 2px;
  color: var(--ink);
  font-size: 18px;
  overflow-wrap: anywhere;
}
.work-item-info h2 a {
  color: inherit;
}
.work-item-info h2 a:hover {
  color: var(--brand);
}
.work-item-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin: 0;
  color: var(--ink-2);
  font-size: 13px;
}
.work-item-info .state-label {
  margin: 0;
}
.workspace-row-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 4px 14px;
}
.workspace-row-actions :is(a, button) {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}
.workspace-row-actions .workspace-danger {
  color: var(--danger-ink);
}
.work-item-controls > :last-child {
  margin-bottom: 0;
}
@media (max-width: 640px) {
  .workspace-heading > button {
    width: 100%;
    min-height: 44px;
  }
  .work-item {
    grid-template-columns: minmax(0, 1fr);
    padding: 14px;
    gap: 8px;
  }
  .workspace-row-actions {
    justify-content: flex-start;
  }
  .workspace-row-actions .primary {
    width: 100%;
    justify-content: center;
  }
}
</style>
