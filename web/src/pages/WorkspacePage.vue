<script setup lang="ts">
import ActionIcon from "../components/ActionIcon.vue";
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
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
const openMenuId = ref<number | null>(null);
function closeMenu() {
  openMenuId.value = null;
}
function toggleMenu(id: number) {
  openMenuId.value = openMenuId.value === id ? null : id;
}
function onPointerDown(event: PointerEvent) {
  if (openMenuId.value === null) return;
  if (!(event.target as HTMLElement | null)?.closest(".work-menu")) closeMenu();
}
function onMenuKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape" || openMenuId.value === null) return;
  event.preventDefault();
  const wrapper = event.currentTarget as HTMLElement;
  closeMenu();
  wrapper.querySelector<HTMLElement>(".work-menu-trigger")?.focus();
}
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
const tabs = [
  { state: "ALL", label: "全部", icon: "list" },
  { state: "DRAFT", label: "草稿", icon: "document" },
  { state: "PUBLISHED", label: "已发布", icon: "check" },
  { state: "AUTHOR_OFFLINE", label: "已下架", icon: "close" },
  { state: "ADMIN_HIDDEN", label: "管理员已隐藏", icon: "lock" },
  { state: "DELETED", label: "已删除", icon: "trash" },
] as const;
const states: string[] = tabs.map((tab) => tab.state);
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
  anchor?: HTMLElement | null,
) {
  const id = item.articleId;
  if (busy.value || asking || working.value[id]) return;
  const change = transitions[action];
  const title = item.title || "未命名草稿";
  const previousButton = anchor ?? null;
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
    if (!previousButton?.isConnected && document.activeElement === document.body)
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
  document.addEventListener("pointerdown", onPointerDown);
  void load();
  autoCreate();
});
onBeforeUnmount(() => document.removeEventListener("pointerdown", onPointerDown));
function permits(
  item: Owned,
  action: NonNullable<Owned["allowedActions"]>[number],
  fallback: boolean,
) {
  return item.allowedActions?.includes(action) ?? fallback;
}
type MenuItem = { key: string; label: string; to?: string; danger?: boolean };
// 卡片只保留「···」入口，编辑、查看与状态操作都收进这个菜单。
function menuItems(item: Owned): MenuItem[] {
  // 接口仍会返回已删除记录，但类型里没有这个状态，这里按运行时值判断。
  const state = item.state as string;
  if (state === "DELETED") return [];
  const items: MenuItem[] = [];
  if (permits(item, "VIEW_DRAFT", state !== "DELETED"))
    items.push({
      key: "edit",
      label: state === "ADMIN_HIDDEN" ? "查看草稿" : "继续编辑",
      to: `/editor/${item.articleId}`,
    });
  if (permits(item, "VIEW_PUBLIC", item.state === "PUBLISHED"))
    items.push({
      key: "read",
      label: "查看公开文章",
      to: `/articles/${item.articleId}`,
    });
  if (permits(item, "UNPUBLISH", item.state === "PUBLISHED"))
    items.push({ key: "unpublish", label: "下架", danger: true });
  if (permits(item, "RESTORE", item.state === "AUTHOR_OFFLINE"))
    items.push({ key: "restore", label: "恢复上次公开版本" });
  if (permits(item, "DELETE", false))
    items.push({ key: "delete", label: "删除", danger: true });
  return items;
}
function runAction(item: Owned, key: string, event: Event) {
  const anchor = (event.currentTarget as HTMLElement | null)
    ?.closest(".work-menu")
    ?.querySelector<HTMLElement>(".work-menu-trigger");
  closeMenu();
  void transition(item, key as keyof typeof transitions, anchor);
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
      <RouterLink class="button primary workspace-write" to="/write">
        <ActionIcon name="pen" />
        写新经验
      </RouterLink>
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
          v-for="tab in tabs"
          :key="tab.state"
          class="workspace-tab"
          :aria-pressed="filter === tab.state"
          :disabled="busy"
          @click="chooseFilter(tab.state)"
        >
          <ActionIcon :name="tab.icon" />
          <span>{{ tab.label }}</span>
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
            <div class="work-menu" @keydown="onMenuKeydown">
              <button
                v-if="menuItems(item).length"
                type="button"
                class="work-menu-trigger"
                :aria-label="'更多操作：' + (item.title || '未命名草稿')"
                aria-haspopup="true"
                :aria-expanded="openMenuId === item.articleId"
                :disabled="busy || working[item.articleId]"
                @click="toggleMenu(item.articleId)"
              >
                <ActionIcon name="more" />
              </button>
              <ul v-if="openMenuId === item.articleId" class="work-menu-list">
                <li v-for="entry in menuItems(item)" :key="entry.key">
                  <RouterLink
                    v-if="entry.to"
                    :to="entry.to"
                    @click="closeMenu"
                    >{{ entry.label }}</RouterLink
                  >
                  <button
                    v-else
                    type="button"
                    :class="{ 'workspace-danger': entry.danger }"
                    :disabled="busy || working[item.articleId]"
                    @click="runAction(item, entry.key, $event)"
                  >
                    {{ entry.label }}
                  </button>
                </li>
              </ul>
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
              ? "点击上方「写新经验」创建第一份草稿。"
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
    </section>
    <button
      class="workspace-fab"
      type="button"
      :disabled="creating || busy"
      :aria-label="pending ? '继续上次创建' : '写一篇经验'"
      :title="pending ? '继续上次创建' : '写一篇经验'"
      @click="create"
    >
      <ActionIcon name="pen" />
    </button></MemberGate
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
/* 创作区明显的文章编辑入口：图案 + 文字，不再只靠右下角图标。 */
#main .workspace-write {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  padding: 10px 22px;
  border-radius: 999px;
  font-weight: 650;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgb(15 110 86 / 24%);
}
#main .workspace-write .action-icon {
  width: 18px;
  height: 18px;
}
#main .workspace-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0;
  border: 0;
  background: transparent;
}
#main .workspace-tabs .workspace-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  margin-bottom: 0;
  padding: 6px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: white;
  color: var(--ink-2);
  transition:
    background-color 0.18s ease,
    border-color 0.18s ease,
    color 0.18s ease,
    transform 0.18s ease;
}
#main .workspace-tabs .workspace-tab .action-icon {
  width: 18px;
  height: 18px;
  transition: transform 0.18s ease;
}
#main .workspace-tabs .workspace-tab:hover:not([aria-pressed="true"]) {
  border-color: var(--brand);
  color: var(--brand);
}
#main .workspace-tabs .workspace-tab[aria-pressed="true"] {
  border-color: var(--brand);
  background: var(--brand);
  color: white;
  transform: translateY(-1px);
}
#main .workspace-tabs .workspace-tab[aria-pressed="true"] .action-icon {
  transform: scale(1.1);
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
.work-menu {
  position: relative;
  display: flex;
  justify-content: flex-end;
}
#main .work-menu-trigger {
  display: inline-grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin: 0;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--ink-2);
}
#main .work-menu-trigger:hover {
  border-color: var(--line);
  color: var(--ink);
}
#main .work-menu-trigger .action-icon {
  width: 20px;
  height: 20px;
}
.work-menu-list {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 20;
  display: grid;
  gap: 2px;
  min-width: 176px;
  margin: 0;
  padding: 6px;
  list-style: none;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: white;
  box-shadow: 0 10px 28px rgb(15 23 20 / 12%);
}
#main .work-menu-list :is(a, button) {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 40px;
  margin: 0;
  padding: 6px 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: center;
  text-decoration: none;
}
#main .work-menu-list :is(a, button):hover {
  background: #f3f6f4;
}
#main .work-menu-list .workspace-danger {
  color: var(--danger-ink);
}
.work-item-controls > :last-child {
  margin-bottom: 0;
}
#main .workspace-card {
  margin-bottom: 88px;
}
#main .workspace-fab {
  position: fixed;
  right: 24px;
  bottom: 16px;
  z-index: 31;
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: #fff;
  background: var(--brand);
  box-shadow: 0 6px 18px rgb(15 110 86 / 24%);
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease;
}
#main .workspace-fab:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 10px 24px rgb(15 110 86 / 30%);
}
#main .workspace-fab:disabled {
  opacity: 0.6;
}
#main .workspace-fab .action-icon {
  width: 24px;
  height: 24px;
}
@media (max-width: 640px) {
  .work-item {
    grid-template-columns: minmax(0, 1fr);
    padding: 14px;
    gap: 8px;
  }
  #main .workspace-fab {
    right: 16px;
  }
}
@media (prefers-reduced-motion: reduce) {
  #main .workspace-tabs .workspace-tab,
  #main .workspace-tabs .workspace-tab .action-icon,
  #main .workspace-fab {
    transition: none;
  }
  #main .workspace-tabs .workspace-tab[aria-pressed="true"],
  #main .workspace-fab:hover:not(:disabled) {
    transform: none;
  }
}
</style>
