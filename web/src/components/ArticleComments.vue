<script setup lang="ts">
import ConfirmDialog from "./ConfirmDialog.vue";
import OperationFeedback from "./OperationFeedback.vue";
import ActionIcon from "./ActionIcon.vue";
import { operationFailure, type Feedback } from "../lib/feedback";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { ApiError, get, message, request, send } from "../lib/api";
import { readPrivate, removePrivate, writePrivate } from "../lib/session";
import { dateText } from "../lib/content";
import type { ImageAsset, Page } from "../types";
import CommentImage from "./PrivateImage.vue";

interface Commenter {
  nickname: string;
  authorId?: number;
}
interface Comment {
  commentId: number;
  articleId: number;
  rootCommentId: number;
  available: boolean;
  canDelete: boolean;
  replyCount: number;
  commenter?: Commenter | null;
  replyTo?: { available: boolean; commenter?: Commenter | null };
  createdAt?: string;
  body?: string;
  images?: ImageAsset[];
}
interface CommentRequest {
  requestId: string;
  body: string;
  imageIds: string[];
  replyToCommentId: number | null;
}
const props = defineProps<{ articleId: number }>();
const emit = defineEmits<{ editingChange: [open: boolean] }>();
const path = `/articles/${props.articleId}/comments`;
const key = `comment:${props.articleId}`;
const roots = ref<Page<Comment>>();
const route = useRoute();
const linkedRoot = ref<Comment>();
const visibleRoots = computed(() => {
  const items = roots.value?.items ?? [];
  const root = linkedRoot.value;
  if (!root) return items;
  return items.some((row) => row.commentId === root.commentId)
    ? items.map((row) => row.commentId === root.commentId ? root : row)
    : [root, ...items];
});
type ThreadPage = Page<Comment> & { root: Comment };
const pageSize = 20;
const replies = ref<Record<number, Page<Comment>>>({});
const expanded = ref<Record<number, boolean>>({});
const linked = ref<{ root: number; comment: number }>();
const located = ref<number>();
const locationNotice = ref("");
const target = ref<Comment>();
const replyId = ref<number | null>(null);
const body = ref("");
const imageIds = ref<string[]>([]);
const pending = ref<CommentRequest>();
const upload = ref<{ file: File; requestId: string; preview: string }>();
const showComposer = ref(false);
watch(showComposer, (open) => emit("editingChange", open));
const composerHost = computed(() => {
  const root = target.value?.rootCommentId;
  return root && visibleRoots.value.some((row) => row.commentId === root)
    ? `#comment-editor-${root}`
    : "#comment-editor-main";
});
const busy = ref(false);
const error = ref("");
const notice = ref("");
const confirmation = ref<InstanceType<typeof ConfirmDialog>>();
const composerFeedback = ref<Feedback>();
const composerBusy = ref("");
const deleting = ref<number>();
const deletedMessage = ref("");
const rowFeedback = ref<Record<number, Feedback>>({});
let asking = false;
const composer = ref<HTMLTextAreaElement>();
let mounted = true;
async function perform(action: () => Promise<void>) {
  if (busy.value) return;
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
async function readRoots(page = 1) {
  try {
    const result = await get<Page<Comment>>(`${path}?page=${page}&size=${pageSize}`, true);
    roots.value = result;
    linkedRoot.value = undefined;
    replies.value = {};
    expanded.value = {};
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      roots.value = undefined;
      linkedRoot.value = undefined;
      replies.value = {};
    }
    throw e;
  }
}
async function readReplies(root: number, page = 1, append = false) {
  const result = await get<ThreadPage>(
    `/comments/${root}/replies?page=${page}&size=${pageSize}`,
    true,
  );
  if (result.root?.articleId !== props.articleId || result.root.commentId !== root)
    throw new Error("相关讨论暂不可查看。");
  const items = new Map(
    (append ? replies.value[root]?.items ?? [] : []).map((row) => [row.commentId, row]),
  );
  for (const row of result.items) items.set(row.commentId, row);
  replies.value[root] = { ...result, items: [...items.values()] };
  expanded.value[root] = true;
  if (linkedRoot.value?.commentId === root) linkedRoot.value = result.root;
  if (roots.value)
    roots.value.items = roots.value.items.map((row) => row.commentId === root ? result.root : row);
  return result.root;
}
function positiveId(value: unknown) {
  const id = typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}
async function focusComment(id: number) {
  await nextTick();
  if (!mounted) return;
  const row = document.getElementById(`comment-${id}`);
  row?.scrollIntoView({ block: "start" });
  row?.focus({ preventScroll: true });
}
async function locate(again = false) {
  const target = linked.value;
  if (!target) return;
  locationNotice.value = "";
  const start = again ? (replies.value[target.root]?.page ?? 0) + 1 : 1;
  for (let page = start; page < start + 3; page++) {
    let root: Comment;
    try {
      root = await readReplies(target.root, page, page > 1);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 404) throw e;
      delete replies.value[target.root];
      if (linkedRoot.value?.commentId === target.root) linkedRoot.value = undefined;
      linked.value = undefined;
      locationNotice.value = "相关讨论暂不可查看。";
      await nextTick();
      document.getElementById("discussion-title")?.scrollIntoView({ block: "start" });
      return;
    }
    if (!mounted) return;
    linkedRoot.value = root;
    const thread = replies.value[target.root];
    const row =
      root.commentId === target.comment
        ? root
        : thread.items.find((item) => item.commentId === target.comment);
    if (row?.available) {
      located.value = row.commentId;
      linked.value = undefined;
      locationNotice.value = "已定位到相关评论。";
      await focusComment(row.commentId);
      return;
    }
    if (row || thread.page * thread.size >= thread.total) {
      linked.value = undefined;
      locationNotice.value = "这条评论暂不可查看。";
      await focusComment(target.root);
      return;
    }
  }
  locationNotice.value = "当前已展开部分回复。可继续定位。";
  await focusComment(target.root);
}
async function toggleThread(root: number) {
  if (expanded.value[root]) {
    expanded.value[root] = false;
    return;
  }
  await perform(() => readReplies(root).then(() => undefined));
}
async function reopen() {
  await perform(async () => {
    pending.value = readPrivate<CommentRequest>(key) ?? undefined;
    if (pending.value) {
      body.value = pending.value.body;
      imageIds.value = pending.value.imageIds;
      replyId.value = pending.value.replyToCommentId;
      showComposer.value = true;
    }
    const root = positiveId(route.query.thread);
    if (root) linked.value = { root, comment: positiveId(route.query.comment) || root };
    await readRoots();
    if (linked.value) await locate();
  });
}
async function startWriting(comment?: Comment) {
  if (pending.value) return;
  target.value = comment;
  replyId.value = comment?.commentId ?? null;
  showComposer.value = true;
  await nextTick();
  composer.value?.focus();
}
async function closeComposer() {
  showComposer.value = false;
  await nextTick();
  document.getElementById("write-article-comment")?.focus();
}
function initial(comment: Comment) {
  return Array.from(comment.commenter?.nickname.trim() || "城")[0];
}
function clearUpload() {
  if (upload.value) URL.revokeObjectURL(upload.value.preview);
  upload.value = undefined;
}
function markFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || upload.value || pending.value) return;
  if (
    !["image/jpeg", "image/png"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  ) {
    composerFeedback.value = {
      kind: "error",
      text: "请选择不超过 10MiB 的 JPEG 或 PNG 图片。",
    };
    return;
  }
  upload.value = { file, requestId: crypto.randomUUID(), preview: URL.createObjectURL(file) };
  void uploadImage();
}
async function uploadImage() {
  const selected = upload.value;
  if (!selected) return;
  if (composerBusy.value) return;
  composerBusy.value = "正在上传评论图片…";
  composerFeedback.value = undefined;
  try {
    const form = new FormData();
    form.set("file", selected.file);
    form.set("requestId", selected.requestId);
    const image = await request<ImageAsset>(
      `/articles/${props.articleId}/comment-images`,
      { method: "POST", auth: true, form },
    );
    imageIds.value.push(image.imageId);
    clearUpload();
    composerFeedback.value = {
      kind: "success",
      text: "图片已添加到本条评论。",
    };
  } catch (e) {
    composerFeedback.value = operationFailure(
      e,
      "图片上传待确认，重试会使用原图和原请求。",
    );
  } finally {
    composerBusy.value = "";
  }
}
async function submit() {
  if (composerBusy.value || busy.value) return;
  composerBusy.value = "正在提交评论…";
  composerFeedback.value = undefined;
  try {
    notice.value = "";
    if (!pending.value) {
      if (upload.value || (!body.value.trim() && !imageIds.value.length))
        return;
      const value = {
        requestId: crypto.randomUUID(),
        body: body.value,
        imageIds: [...imageIds.value],
        replyToCommentId: replyId.value,
      };
      writePrivate(key, value);
      pending.value = value;
    }
    const receipt = await send<{ rootCommentId: number; commentId: number }>(
      path,
      "POST",
      pending.value,
    );
    if (!mounted) return;
    removePrivate(key);
    pending.value = undefined;
    target.value = undefined;
    replyId.value = null;
    imageIds.value = [];
    body.value = "";
    notice.value = "评论已提交。";
    showComposer.value = false;
    await perform(async () => {
      await readRoots();
      if (receipt.rootCommentId === receipt.commentId) {
        located.value = receipt.commentId;
        await focusComment(receipt.commentId);
      } else {
        linked.value = { root: receipt.rootCommentId, comment: receipt.commentId };
        await locate();
      }
    });
  } catch (e) {
    composerFeedback.value = operationFailure(
      e,
      pending.value ? "评论提交结果待确认，原输入已保留。" : undefined,
    );
  } finally {
    composerBusy.value = "";
  }
}
async function remove(comment: Comment) {
  if (!comment.canDelete || busy.value || deleting.value || asking) return;
  asking = true;
  try {
    if (
      !(await confirmation.value?.ask({
        title: "删除评论 " + comment.commentId + "？",
        detail: "该评论将停止公开显示。请确认删除的是你选择的这条评论。",
        action: "删除评论",
      }))
    )
      return;
  } finally {
    asking = false;
  }
  deleting.value = comment.commentId;
  deletedMessage.value = "";
  delete rowFeedback.value[comment.commentId];
  try {
    await send(`/comments/${comment.commentId}`, "DELETE");
    deletedMessage.value = "已删除评论 " + comment.commentId + "。";
    await perform(async () => {
      const root = comment.rootCommentId;
      const wasExpanded = expanded.value[root];
      await readRoots(roots.value?.page);
      if (wasExpanded && roots.value?.items.some((row) => row.commentId === root))
        await readReplies(root);
    });
  } catch (e) {
    rowFeedback.value[comment.commentId] = operationFailure(
      e,
      "删除结果待确认，请重新读取评论。",
    );
  } finally {
    deleting.value = undefined;
  }
}
async function releasePending() {
  if (
    !(await confirmation.value?.ask({
      title: "结束待确认评论？",
      detail: "请先检查评论列表，避免重复发布。正文和图片会保留在编辑区。",
      action: "结束本机记录",
    }))
  )
    return;
  removePrivate(key);
  pending.value = undefined;
}
onMounted(reopen);
onBeforeUnmount(() => {
  mounted = false;
  clearUpload();
  emit("editingChange", false);
});
</script>
<template>
  <section class="article-discussion" aria-labelledby="discussion-title">
    <ConfirmDialog ref="confirmation" />
    <div class="discussion-heading">
      <h2 id="discussion-title" tabindex="-1">评论交流</h2>
      <span v-if="roots" class="hint">{{ roots.total }} 条主评论</span>
    </div>
    <p v-if="busy" class="hint" role="status">正在读取评论…</p>
    <p v-if="notice" class="success" role="status">{{ notice }}</p>
    <p v-if="deletedMessage" class="success" role="status">{{ deletedMessage }}</p>
    <p v-if="locationNotice" class="location-note" role="status">{{ locationNotice }}</p>
    <button v-if="linked" class="text-button" :disabled="busy" @click="perform(() => locate(true))"><ActionIcon name="chevron-down" />继续定位评论</button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button v-if="error" class="text-button" :disabled="busy" @click="perform(() => linked ? locate(true) : readRoots())"><ActionIcon name="refresh" />重试读取</button>
    <p v-if="roots && !roots.total" class="discussion-empty">还没有评论，欢迎分享你的看法。</p>

    <section v-for="root in visibleRoots" :key="root.commentId" class="discussion-thread">
      <article
        v-for="comment in [root, ...(expanded[root.commentId] ? replies[root.commentId]?.items ?? [] : [])]"
        :key="comment.commentId"
        :id="'comment-' + comment.commentId"
        class="discussion-row"
        :class="{ 'discussion-reply': comment.commentId !== root.commentId, 'located-comment': located === comment.commentId }"
        tabindex="-1"
      >
        <template v-if="comment.available">
          <span class="comment-avatar" aria-hidden="true">{{ initial(comment) }}</span>
          <div class="comment-copy">
            <div class="comment-byline">
              <RouterLink v-if="comment.commenter?.authorId" :to="'/authors/' + comment.commenter.authorId">{{ comment.commenter.nickname }}</RouterLink>
              <strong v-else>{{ comment.commenter?.nickname || "校园用户" }}</strong>
              <time v-if="comment.createdAt" :datetime="comment.createdAt">{{ dateText(comment.createdAt) }}</time>
            </div>
            <p v-if="comment.replyTo" class="reply-context">回复 {{ comment.replyTo.available ? comment.replyTo.commenter?.nickname || "校园用户" : "不可用评论" }}</p>
            <p v-if="comment.body" class="discussion-copy">{{ comment.body }}</p>
            <div v-if="comment.images?.length" class="comment-attachments">
              <CommentImage v-for="image in comment.images" :key="image.imageId" :image-id="image.imageId" />
            </div>
            <div class="comment-actions">
              <button class="text-button reply-action" :disabled="busy || !!pending || !!composerBusy" @click="startWriting(comment)"><ActionIcon name="reply" />回复</button>
              <details class="comment-menu">
                <summary :aria-label="(comment.commenter?.nickname || '校园用户') + '的评论，更多操作'"><ActionIcon name="more" />更多</summary>
                <div class="comment-menu-options">
                  <RouterLink :to="{ path: '/me/cases/new', query: { type: 'COMMENT', target: comment.commentId } }"><ActionIcon name="flag" />举报评论</RouterLink>
                  <button v-if="comment.canDelete" type="button" class="text-button" :disabled="busy || !!deleting" @click="remove(comment)"><ActionIcon name="trash" />删除本人评论</button>
                </div>
              </details>
            </div>
            <OperationFeedback :feedback="rowFeedback[comment.commentId]" :processing="deleting === comment.commentId ? '正在删除评论…' : undefined" />
          </div>
        </template>
        <p v-else class="hint comment-unavailable">这条评论暂不可查看。</p>
      </article>
      <div class="thread-actions">
        <button
          v-if="root.replyCount || expanded[root.commentId]"
          class="text-button"
          :aria-expanded="Boolean(expanded[root.commentId])"
          :disabled="busy"
          @click="toggleThread(root.commentId)"
        ><ActionIcon :name="expanded[root.commentId] ? 'chevron-up' : 'chevron-down'" />{{ expanded[root.commentId] ? "收起回复" : "查看 " + root.replyCount + " 条回复" }}</button>
        <button
          v-if="expanded[root.commentId] && replies[root.commentId] && replies[root.commentId].page * replies[root.commentId].size < replies[root.commentId].total"
          class="text-button"
          :disabled="busy"
          @click="perform(() => readReplies(root.commentId, replies[root.commentId].page + 1, true).then(() => undefined))"
        ><ActionIcon name="chevron-down" />加载更多回复</button>
      </div>
      <div :id="'comment-editor-' + root.commentId"></div>
    </section>

    <nav v-if="roots && roots.total > roots.size" class="pagination" aria-label="评论翻页">
      <button :disabled="busy || roots.page <= 1" @click="perform(() => readRoots(roots!.page - 1))"><ActionIcon name="chevron-left" />上一页评论</button>
      <span>第 {{ roots.page }} 页</span>
      <button :disabled="busy || roots.page * roots.size >= roots.total" @click="perform(() => readRoots(roots!.page + 1))">下一页评论<ActionIcon name="chevron-right" /></button>
    </nav>
    <div class="discussion-footer">
      <button v-if="roots" class="text-button refresh-comments" :disabled="busy" @click="perform(() => readRoots())"><ActionIcon name="refresh" />刷新评论</button>
      <button v-if="!showComposer || target" id="write-article-comment" class="primary" :disabled="busy || !!pending || !!composerBusy" @click="startWriting()"><ActionIcon name="write" />写评论</button>
    </div>
    <div id="comment-editor-main"></div>

    <Teleport v-if="showComposer" :to="composerHost" defer>
      <form class="comment-editor" @submit.prevent="submit">
        <div class="comment-editor-heading">
          <label for="comment-body">{{ target ? "回复 " + (target.commenter?.nickname || "校园用户") : replyId ? "回复这条评论" : "写评论" }}</label>
          <button v-if="replyId && !pending" type="button" class="text-button" @click="startWriting()"><ActionIcon name="close" />取消回复</button>
          <button v-else-if="!pending" type="button" class="text-button" :disabled="!!composerBusy" @click="closeComposer"><ActionIcon name="chevron-up" />收起编辑</button>
        </div>
        <textarea id="comment-body" ref="composer" v-model="body" rows="3" maxlength="10000" :placeholder="replyId ? '写下你的追问…' : '分享经验，或问一个具体的问题…'" :disabled="!!composerBusy || busy || !!pending" />
        <div v-if="imageIds.length" class="comment-attachments">
          <div v-for="imageId in imageIds" :key="imageId" class="uploaded-comment-image">
            <CommentImage :image-id="imageId" />
            <button type="button" class="text-button" :disabled="!!composerBusy || busy || !!pending" @click="imageIds = imageIds.filter((id) => id !== imageId)">移除图片</button>
          </div>
        </div>
        <div v-if="upload" class="comment-upload" :class="{ 'upload-error': !composerBusy }">
          <img :src="upload.preview" alt="待添加的评论图片" />
          <div class="upload-copy">
            <strong>{{ upload.file.name }}</strong>
            <span>{{ composerBusy ? "上传中…" : "上传待确认" }}</span>
            <button type="button" class="text-button" :disabled="!!composerBusy || busy" @click="uploadImage">重试上传</button>
            <button type="button" class="text-button" :disabled="!!composerBusy || busy" @click="clearUpload">移除图片</button>
          </div>
        </div>
        <OperationFeedback :feedback="composerFeedback" :processing="composerBusy || undefined" />
        <div class="comment-editor-footer">
          <label v-if="!pending && !upload" class="attach-comment-file">
            <ActionIcon name="image" />添加图片
            <input type="file" accept="image/jpeg,image/png" :disabled="!!composerBusy || busy" @change="markFile" />
          </label>
          <button v-if="pending" type="button" class="text-button" :disabled="!!composerBusy || busy" @click="releasePending">结束待确认记录</button>
          <button class="primary" :disabled="!!composerBusy || busy || (!!upload && !pending) || (!pending && !body.trim() && !imageIds.length)"><ActionIcon :name="pending ? 'refresh' : 'send'" />{{ pending ? "按原请求核对评论" : replyId ? "发送回复" : "发表评论" }}</button>
        </div>
      </form>
    </Teleport>
  </section>
</template>

<style scoped>
.article-discussion { color: var(--ink, #202b27); scroll-margin-top: var(--member-header-height, 72px); }
.discussion-heading, .comment-byline, .comment-editor-heading, .comment-editor-footer, .discussion-footer {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
}
.discussion-heading { padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.discussion-heading h2 { margin: 0; }
.comment-editor-heading button, .comment-editor-footer .primary, .discussion-footer .primary { margin-left: auto; }
.discussion-footer { margin-top: 12px; }
.discussion-empty { padding: 16px 0; color: var(--ink-2); }
.discussion-thread + .discussion-thread { border-top: 1px solid var(--line); }
.discussion-row {
  display: grid; grid-template-columns: 34px minmax(0, 1fr); column-gap: 11px;
  padding: 13px 7px 5px; scroll-margin-top: calc(var(--member-header-height, 65px) + 18px);
}
.discussion-reply { margin-left: 16px; padding-left: 14px; border-left: 2px solid var(--line); grid-template-columns: 28px minmax(0, 1fr); }
.located-comment { border-radius: 9px; background: var(--soft, #eaf3ee); }
.comment-unavailable { grid-column: 1 / -1; margin: 0; }
.comment-avatar {
  display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%;
  background: var(--soft, #eaf3ee); color: var(--brand, #0d6b57); font-size: 14px; font-weight: 700;
}
.discussion-reply .comment-avatar { width: 28px; height: 28px; font-size: 12px; }
.comment-byline { justify-content: space-between; font-size: 14px; overflow-wrap: anywhere; }
.comment-byline time { color: var(--ink-2); font-size: 12px; }
.comment-copy, .upload-copy { min-width: 0; }
.reply-context { margin: 4px 0; color: var(--brand, #0d6b57); font-size: 13px; }
.discussion-copy { margin: 6px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15px; line-height: 1.65; }
.comment-actions, .thread-actions, .comment-attachments { display: flex; flex-wrap: wrap; gap: 5px 12px; align-items: center; }
.article-discussion .action-icon { width: 16px; height: 16px; }
.comment-actions button, .comment-menu summary, .thread-actions button, .refresh-comments { min-height: 44px; font-size: 14px; }
.comment-menu summary { display: flex; align-items: center; gap: 4px; cursor: pointer; color: var(--ink-2); }
.comment-menu summary::-webkit-details-marker { display: none; }
.comment-menu-options { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 0 7px; border-radius: 8px; background: var(--soft, #eaf3ee); }
.comment-menu-options a { display: inline-flex; align-items: center; gap: 4px; min-height: 44px; }
.thread-actions { margin-left: 35px; }
.thread-actions:empty { display: none; }
.location-note { padding: 9px 12px; border-radius: 8px; color: var(--brand, #0d6b57); background: var(--soft, #eaf3ee); }
.comment-attachments { margin-top: 8px; align-items: flex-start; }
.comment-attachments :deep(img) { max-width: min(220px, 100%); height: auto; }
.comment-editor { margin: 10px 0 18px; padding-top: 10px; border-top: 1px solid var(--line); }
.comment-editor textarea { display: block; width: 100%; min-height: 76px; margin: 5px 0; resize: vertical; scroll-margin-top: calc(var(--member-header-height, 65px) + 16px); }
.comment-editor-heading label { font-weight: 700; color: var(--brand, #0d6b57); }
.comment-editor-footer { margin-top: 8px; }
.comment-upload { display: flex; align-items: flex-start; gap: 10px; margin-top: 8px; padding: 9px; border-radius: 8px; background: var(--soft, #eaf3ee); }
.comment-upload.upload-error { background: #fff0ed; color: #8b2828; }
.comment-upload img { width: 76px; height: 58px; object-fit: contain; border-radius: 5px; }
.upload-copy strong, .upload-copy span { display: block; font-size: 13px; overflow-wrap: anywhere; }
.attach-comment-file { display: inline-flex; gap: 6px; min-height: 44px; align-items: center; color: var(--brand, #0d6b57); position: relative; cursor: pointer; }
.attach-comment-file input { position: absolute; opacity: 0; width: 100%; height: 100%; inset: 0; cursor: pointer; }
.attach-comment-file:focus-within { outline: 2px solid var(--brand, #0d6b57); outline-offset: 2px; }
@media (max-width: 500px) {
  .discussion-row { padding-inline: 4px; column-gap: 8px; }
  .discussion-reply { margin-left: 9px; padding-left: 9px; }
}
</style>
