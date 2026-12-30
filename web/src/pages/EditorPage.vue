<script setup lang="ts">
import WritingPrompts from "../components/WritingPrompts.vue";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { onBeforeRouteLeave, useRoute } from "vue-router";
import { ApiError, get, message, request, send } from "../lib/api";
import {
  readPrivate,
  removePrivate,
  session,
  writePrivate,
} from "../lib/session";
import {
  fromDraft,
  publishChecklist,
  sourceName,
  stateName,
} from "../lib/content";
import type { Catalog, Category, Draft, Form, ImageAsset } from "../types";
import MemberGate from "../components/MemberGate.vue";
import MarkdownView from "../components/MarkdownView.vue";
import ActionIcon from "../components/ActionIcon.vue";
import ArticleTagInput from "../components/ArticleTagInput.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import OperationFeedback from "../components/OperationFeedback.vue";
import { operationFailure, type Feedback } from "../lib/feedback";

interface PublishRequest {
  requestId: string;
  expectedRevision: number;
}
interface UploadRequest {
  requestId: string;
  name: string;
  hash: string;
}
interface Recovery {
  form: Form;
  baseRevision: number;
  pendingPublish: PublishRequest | null;
  pendingUpload: UploadRequest | null;
}
const route = useRoute();
const id = String(route.params.id);
const form = ref<Form>();
const draft = ref<Draft>();
const showReadingPreview = ref(false);
const focusWriting = ref(false);
const wordCount = computed(
  () => Array.from((form.value?.body || "").replace(/\s/g, "")).length,
);
function keyboardSave(event: KeyboardEvent) {
  if (
    !(event.ctrlKey || event.metaKey) ||
    event.key.toLowerCase() !== "s" ||
    event.altKey ||
    event.shiftKey ||
    event.isComposing
  )
    return;
  if (
    !form.value ||
    publishedView.value ||
    preview.value ||
    document.querySelector("dialog[open]")
  )
    return;
  event.preventDefault();
  if (!event.repeat && dirty.value && !locked.value && !uploading.value)
    void save();
}
function pasteImage(event: ClipboardEvent) {
  const data = event.clipboardData;
  if (!data || data.files.length === 0 || data.getData("text/plain")) return;
  event.preventDefault();
  if (data.files.length !== 1 || uploading.value) {
    uploadFeedback.value = {
      kind: "error",
      text: uploading.value
        ? "上一张图片正在上传，请稍后再粘贴。"
        : "请一次粘贴一张图片。",
    };
    return;
  }
  void upload(data.files[0]);
}
const catalog = ref<Catalog>();
const revision = ref(0);
const saved = ref("");
const busy = ref(false);
const saving = ref(false);
const uploading = ref(false);
const publishing = ref(false);
const saveFeedback = ref<Feedback>();
const uploadFeedback = ref<Feedback>();
const publishFeedback = ref<Feedback>();
const confirmation = ref<InstanceType<typeof ConfirmDialog>>();
const serverMissing = ref<string[]>([]);
// 未达要求的字段：点「发布」才校验，标红并抖动；补齐后自动清除。
const invalidFields = ref<string[]>([]);
const shakeVariant = ref<"a" | "b">("a");
const fieldHints: Record<string, string> = {
  title: "还没填写标题",
  body: "还没填写正文或上传图片",
  jobIds: "请至少选择一个目标岗位",
  majorIds: "请至少选择一个适用专业",
  experienceStage: "请填写经历发生阶段",
  sourceType: "请选择内容来源",
  sourceNote: "资料整理需要补充来源说明",
};
function isInvalid(field: string) {
  return invalidFields.value.includes(field);
}
function rowState(...fields: string[]) {
  const invalid = fields.some((field) => invalidFields.value.includes(field));
  return {
    "form-row-invalid": invalid,
    "shake-a": invalid && shakeVariant.value === "a",
    "shake-b": invalid && shakeVariant.value === "b",
  };
}
const issues = computed(() =>
  form.value ? publishChecklist(form.value, serverMissing.value) : [],
);
const showAllDifferences = ref(false);
const comparedFields = computed(() =>
  showAllDifferences.value
    ? comparison.value
    : comparison.value.filter((field) => field.changed),
);
const previewPanel = ref<HTMLElement>();
const publishTrigger = ref<HTMLButtonElement>();
let active = true;
const error = ref("");
const notice = ref("");
const preview = ref(false);
const recovery = ref<Recovery | null>(null);
const conflict = ref<Draft>();
const pendingPublish = ref<PublishRequest | null>(null);
const pendingUpload = ref<UploadRequest | null>(null);
const savedAt = ref("");
const bodyInput = ref<HTMLTextAreaElement>();
const uploadInput = ref<HTMLInputElement>();
const publishedView = ref(false);
const publishHeading = ref<HTMLElement>();
const publishedHeading = ref<HTMLElement>();
const conflictPanel = ref<HTMLElement>();
const backupStored = ref(false);
const saveStatus = computed(() => {
  if (saving.value) return "正在保存到云端…";
  if (pendingPublish.value) return "发布结果待核对";
  if (conflict.value) return "云端草稿有新版本";
  if (dirty.value) {
    return backupStored.value
      ? "已保留在本标签页 · 尚未保存到云端"
      : "修改尚未保存到云端";
  }
  return savedAt.value ? `已保存到云端 · ${savedAt.value}` : "已读取云端草稿";
});
let uploadFile: File | undefined;
const dirty = computed(
  () => !!form.value && JSON.stringify(form.value) !== saved.value,
);
const readOnly = computed(
  () => !draft.value || ["ADMIN_HIDDEN", "DELETED"].includes(draft.value.state),
);
const customTagNames = ref<Record<string, string>>({});
const tagBusy = ref<Record<string, boolean>>({});
const tagErrors = ref<Record<string, string>>({});
const addingTag = computed(() => Object.values(tagBusy.value).some(Boolean));
const locked = computed(
  () =>
    busy.value ||
    readOnly.value ||
    !!conflict.value ||
    !!pendingPublish.value ||
    !!recovery.value,
);
const tagGroups = [
  { group: "jobs", field: "jobIds", kind: "JOB", label: "目标岗位", optional: false },
  { group: "majors", field: "majorIds", kind: "MAJOR", label: "文章适用专业", optional: false },
  { group: "companies", field: "companyIds", kind: "COMPANY", label: "公司", optional: true },
  { group: "topics", field: "topicIds", kind: "TOPIC", label: "主题", optional: true },
] as const;
function editTag(field: string, value: string) {
  customTagNames.value[field] = value;
  tagErrors.value[field] = "";
}
async function addCustomTag(
  group: (typeof tagGroups)[number],
  rawName: string,
) {
  if (locked.value || !form.value || tagBusy.value[group.field]) return;
  const name = rawName.trim();
  if (!name) {
    tagErrors.value[group.field] = "请输入标签名称";
    return;
  }
  if (Array.from(name).length > 30) {
    tagErrors.value[group.field] = "标签名称最多 30 个字";
    return;
  }
  if (/[,，、]/.test(name)) {
    tagErrors.value[group.field] = "标签名称不能包含逗号或顿号";
    return;
  }
  tagErrors.value[group.field] = "";
  const existing = catalog.value?.[group.group].find(
    (tag) => tag.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  );
  if (existing) {
    if (form.value[group.field].includes(existing.id))
      tagErrors.value[group.field] = "这个标签已添加。";
    else form.value[group.field].push(existing.id);
    customTagNames.value[group.field] = "";
    return;
  }
  const epoch = session.epoch;
  const currentForm = form.value;
  const stillEditing = () => active && epoch === session.epoch && currentForm === form.value;
  tagBusy.value[group.field] = true;
  try {
    const created = await send<Category>("/me/tags", "POST", {
      kind: group.kind,
      name,
    });
    if (!stillEditing() || !catalog.value || !form.value) return;
    const list = catalog.value[group.group];
    if (!list.some((tag) => tag.id === created.id)) list.push(created);
    if (!form.value[group.field].includes(created.id))
      form.value[group.field].push(created.id);
    customTagNames.value[group.field] = "";
  } catch (e) {
    if (stillEditing()) tagErrors.value[group.field] = message(e);
  } finally {
    tagBusy.value[group.field] = false;
  }
}
function removeCustomTag(group: (typeof tagGroups)[number], tagId: number) {
  if (locked.value || tagBusy.value[group.field] || !form.value) return;
  const ids = form.value[group.field];
  const index = ids.indexOf(tagId);
  if (index >= 0) ids.splice(index, 1);
  tagErrors.value[group.field] = "";
}
const comparison = computed(() => {
  if (!form.value || !conflict.value) return [];
  const fields = (value: Form) => {
    const tags = tagGroups.map((group) => ({
      label: group.label,
      text:
        value[group.field]
          .map(
            (id) =>
              catalog.value?.[group.group].find((tag) => tag.id === id)?.name ||
              `当前目录未找到（${id}）`,
          )
          .join("、") || "未选择",
    }));
    return [
      { label: "标题", text: value.title || "未填写" },
      { label: "摘要", text: value.summary || "未填写" },
      ...tags,
      { label: "经历发生阶段", text: value.experienceStage || "未填写" },
      {
        label: "内容来源",
        text: sourceName[value.sourceType || ""] || "未选择",
      },
      { label: "来源说明", text: value.sourceNote || "未填写" },
      {
        label: "资料链接",
        text:
          value.sourceLinks
            .map((link) => `${link.label}\n${link.url}`)
            .join("\n\n") || "未添加",
      },
      { label: "完整正文（Markdown）", text: value.body || "未填写" },
    ];
  };
  const local = fields(form.value);
  const server = fields(fromDraft(conflict.value));
  return local.map((field, index) => ({
    label: field.label,
    local: field.text,
    server: server[index]?.text || "",
    changed: field.text !== server[index]?.text,
  }));
});
function checkpoint() {
  if (!form.value || recovery.value || session.status !== "ready") return;
  try {
    writePrivate(`draft:${id}`, {
      form: form.value,
      baseRevision: revision.value,
      pendingPublish: pendingPublish.value,
      pendingUpload: pendingUpload.value,
    });
    backupStored.value = true;
  } catch {
    backupStored.value = false;
    error.value = "本机副本保存失败，请先下载副本并保持此页面。";
  }
}
function apply(value: Draft) {
  draft.value = value;
  revision.value = value.revision;
  form.value = fromDraft(value);
  saved.value = JSON.stringify(form.value);
  customTagNames.value = {};
  tagErrors.value = {};
}
async function load() {
  if (session.status !== "ready") return;
  busy.value = true;
  error.value = "";
  try {
    const [value, categories] = await Promise.all([
      get<Draft>(`/me/articles/${id}/draft`, true),
      get<Catalog>("/catalog"),
    ]);
    catalog.value = categories;
    apply(value);
    const backup = readPrivate<Recovery>(`draft:${id}`);
    if (
      backup &&
      (JSON.stringify(backup.form) !== saved.value ||
        backup.pendingPublish ||
        backup.pendingUpload)
    )
      recovery.value = backup;
  } catch (e) {
    error.value = message(e);
  } finally {
    busy.value = false;
  }
}
function restoreBackup() {
  const value = recovery.value;
  if (!value) return;
  form.value = JSON.parse(JSON.stringify(value.form)) as Form;
  pendingPublish.value = value.pendingPublish;
  pendingUpload.value = value.pendingUpload;
  if (value.baseRevision !== revision.value && !value.pendingPublish)
    conflict.value = draft.value;
  revision.value = value.baseRevision;
  recovery.value = null;
  notice.value = "已恢复本机副本，尚未覆盖服务器草稿。";
}
async function discardBackup() {
  if (
    !(await confirmation.value?.ask({
      title: "从服务器草稿继续？",
      detail:
        "本标签页的本机副本和待确认请求将被移除。你可以先取消并下载副本。",
      action: "移除本机副本",
    }))
  )
    return;
  recovery.value = null;
  removePrivate(`draft:${id}`);
}
function downloadBackup() {
  downloadJson(
    recovery.value || {
      form: form.value,
      baseRevision: revision.value,
      pendingPublish: pendingPublish.value,
      pendingUpload: pendingUpload.value,
    },
    `城院帮-草稿-${id}.json`,
  );
}
function downloadServerBackup() {
  if (conflict.value)
    downloadJson(
      {
        form: fromDraft(conflict.value),
        baseRevision: conflict.value.revision,
      },
      `城院帮-服务器草稿-${id}.json`,
    );
}
function downloadJson(value: unknown, filename: string) {
  const content = JSON.stringify(value, null, 2);
  const url = URL.createObjectURL(
    new Blob([content], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function save(): Promise<boolean> {
  if (locked.value || uploading.value || !form.value) return false;
  busy.value = true;
  saving.value = true;
  saveFeedback.value = undefined;
  try {
    if (new TextEncoder().encode(form.value.body).length > 1048576)
      throw new Error("正文超过 1MiB，请保留副本并缩短内容");
    checkpoint();
    const result = await send<Draft>(`/me/articles/${id}/draft`, "PUT", {
      ...form.value,
      expectedRevision: revision.value,
    });
    apply(result);
    savedAt.value = new Date().toLocaleTimeString("zh-CN");
    saveFeedback.value = { kind: "success", text: "草稿已保存到服务器。" };
    checkpoint();
    return true;
  } catch (e) {
    saveFeedback.value = operationFailure(
      e,
      "保存结果待确认，本机输入已保留。",
    );
    if (e instanceof ApiError && e.status === 409) {
      try {
        conflict.value = await get<Draft>(`/me/articles/${id}/draft`, true);
      } catch (r) {
        saveFeedback.value.text += " " + message(r);
      }
    }
    return false;
  } finally {
    saving.value = false;
    busy.value = false;
  }
}
function prepareMerge() {
  if (!conflict.value) return;
  revision.value = conflict.value.revision;
  draft.value = conflict.value;
  saved.value = JSON.stringify(fromDraft(conflict.value));
  conflict.value = undefined;
  pendingPublish.value = null;
  checkpoint();
  notice.value = "本机编辑已保留，请对照下载的服务器版本手动合并，再保存。";
  void focusEditor();
}
async function focusEditor() {
  await changeMode(false);
  await nextTick();
  bodyInput.value?.focus();
}
async function useServer() {
  if (
    !conflict.value ||
    !(await confirmation.value?.ask({
      title: "使用服务器版本？",
      detail:
        "编辑区将替换为服务器草稿。需要保留当前输入时，请先取消并下载本机副本。",
      action: "替换为服务器版本",
    }))
  )
    return;
  apply(conflict.value);
  conflict.value = undefined;
  pendingPublish.value = null;
  checkpoint();
  await focusEditor();
}
// 发布按钮常驻：点下去才校验，未达要求的字段标红并抖动，同时滚到第一项。
async function showInvalid(fields: string[] = []) {
  serverMissing.value = fields;
  const missing = issues.value.map((issue) => issue.field);
  if (!missing.length) return;
  invalidFields.value = missing;
  shakeVariant.value = shakeVariant.value === "a" ? "b" : "a";
  publishFeedback.value = {
    kind: "error",
    text: `还有 ${missing.length} 项未达到要求，已在下方标红。`,
  };
  await nextTick();
  const first = missing[0];
  document
    .getElementById(
      first === "title" || first === "body" ? "row-content" : "row-" + first,
    )
    ?.scrollIntoView({ block: "center" });
}
async function locateField(field: string) {
  if (field === "body" || field === "title") {
    preview.value = false;
    await changeMode(false);
  }
  await nextTick();
  const group = document.getElementById("draft-" + field);
  const target =
    group?.querySelector<HTMLElement>("input, textarea, select, button") ||
    group;
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "center" });
}
// 发布信息改成独立步骤：写作页只负责写，点「发布」再进来补信息。
async function openPublishStep() {
  if (pendingPublish.value) {
    await submitPublish();
    return;
  }
  if (!form.value || locked.value || uploading.value) return;
  publishFeedback.value = undefined;
  serverMissing.value = [];
  invalidFields.value = [];
  preview.value = true;
}
function showWritingPrompts() {
  const prompts = document.querySelector<HTMLDetailsElement>("#editor-prompts");
  if (!prompts) return;
  prompts.open = true;
  prompts.querySelector("summary")?.focus();
}
async function publish() {
  if (pendingPublish.value) {
    await submitPublish();
    return;
  }
  if (!form.value || locked.value || uploading.value) return;
  publishFeedback.value = undefined;
  if (pendingUpload.value) {
    publishFeedback.value = {
      kind: "pending",
      text: "请先核对待确认的图片上传，再发布文章。",
    };
    return;
  }
  if (addingTag.value) return;
  const pending = tagGroups.find(group => customTagNames.value[group.field]?.trim());
  if (pending) {
    tagErrors.value[pending.field] ||= "请先添加这个标签，或清空输入后再发布。";
    await locateField(pending.field);
    return;
  }
  if (publishChecklist(form.value).length) {
    await showInvalid();
    return;
  }
  if (dirty.value && !(await save())) return;
  busy.value = true;
  publishing.value = true;
  let passed = false;
  try {
    const result = await get<{
      canPublish: boolean;
      missingFields: string[];
      blockedBy?: string;
    }>(`/me/articles/${id}/preview?expectedRevision=${revision.value}`, true);
    if (!result.canPublish) {
      if (result.missingFields.length)
        await showInvalid(result.missingFields);
      if (result.blockedBy === "BEHAVIOR_RESTRICTED")
        publishFeedback.value = {
          kind: "denied",
          text: "当前账号发布受限，请查看限制与申诉。",
        };
      else if (!issues.value.length)
        publishFeedback.value = {
          kind: "error",
          text: "服务器未通过发布检查。请核对正文、分类和来源。",
        };
      return;
    }
    passed = true;
  } catch (e) {
    publishFeedback.value = operationFailure(e);
    if (e instanceof ApiError && e.code === "REVISION_CONFLICT") {
      try {
        conflict.value = await get<Draft>(`/me/articles/${id}/draft`, true);
      } catch (readError) {
        publishFeedback.value = operationFailure(readError);
      }
    }
  } finally {
    publishing.value = false;
    busy.value = false;
  }
  // 检查已通过：这个步骤本身就是确认页，直接发布，不再跳到二次确认页。
  if (passed) await confirmPublish();
}
async function confirmPublish() {
  if (!form.value || locked.value) return;
  try {
    const value = {
      expectedRevision: revision.value,
      requestId: crypto.randomUUID(),
    };
    writePrivate(`draft:${id}`, {
      form: form.value,
      baseRevision: revision.value,
      pendingPublish: value,
      pendingUpload: pendingUpload.value,
    });
    pendingPublish.value = value;
    await submitPublish();
  } catch (e) {
    publishFeedback.value = operationFailure(e);
  }
}
async function submitPublish() {
  if (!pendingPublish.value || busy.value || uploading.value) return;
  busy.value = true;
  publishing.value = true;
  publishFeedback.value = undefined;
  let confirmed = false;
  try {
    await send(`/me/articles/${id}/publish`, "POST", pendingPublish.value);
    confirmed = true;
    const result = await get<Draft>(`/me/articles/${id}/draft`, true);
    apply(result);
    pendingPublish.value = null;
    preview.value = false;
    publishedView.value = result.state === "PUBLISHED";
    publishFeedback.value = {
      kind: "success",
      text: `发布回执已确认，当前状态为${stateName[result.state]}。`,
    };
    checkpoint();
    if (publishedView.value) {
      await nextTick();
      window.scrollTo({ top: 0 });
      publishedHeading.value?.focus({ preventScroll: true });
    }
  } catch (e) {
    publishFeedback.value = confirmed
      ? {
          kind: "pending",
          text: "已收到发布回执，当前文章状态待刷新。可以使用原请求重新核对。",
        }
      : operationFailure(e, "发布结果待确认，重试会使用原请求。");
    if (!confirmed && e instanceof ApiError && e.code === "REVISION_CONFLICT") {
      try {
        conflict.value = await get<Draft>(`/me/articles/${id}/draft`, true);
      } catch {
        /* Keep original request for retry. */
      }
    }
    preview.value = false;
  } finally {
    publishing.value = false;
    busy.value = false;
  }
}
async function upload(file?: File) {
  if (!file || locked.value || uploading.value) return;
  uploading.value = true;
  uploadFeedback.value = undefined;
  const epoch = session.epoch;
  const originalBody = form.value?.body;
  const originalCursor = captureCursor();
  let sent = false;
  try {
    if (
      !["image/jpeg", "image/png"].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    )
      throw new Error("请选择不超过 10MiB 的 JPEG 或 PNG 图片");
    const bitmap = await createImageBitmap(file);
    const pixels = bitmap.width * bitmap.height;
    bitmap.close();
    if (pixels > 25000000)
      throw new Error("图片像素超过 2500 万，请缩小后上传");
    const hash = [
      ...new Uint8Array(
        await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
      ),
    ]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("");
    if (!active || epoch !== session.epoch) return;
    if (pendingUpload.value && pendingUpload.value.hash !== hash)
      throw new Error(
        "上次上传结果未确认，请重新选择同一张原图，保持原请求键重试。",
      );
    if (!pendingUpload.value)
      pendingUpload.value = {
        requestId: crypto.randomUUID(),
        name: file.name,
        hash,
      };
    uploadFile = file;
    checkpoint();
    const data = new FormData();
    data.set("requestId", pendingUpload.value.requestId);
    data.set("file", uploadFile);
    sent = true;
    const image = await request<ImageAsset>(`/me/articles/${id}/images`, {
      method: "POST",
      auth: true,
      form: data,
    });
    if (!active || epoch !== session.epoch || !form.value) return;
    const cursor = captureCursor();
    const markup = `\n\n![${file.name.replace(/[\[\]\\\r\n]/g, "")}](${image.url})\n`;
    if (!form.value.body.includes("](" + image.url + ")")) {
      // Preserve typing during a slow upload and never replace a selection.
      const at =
        originalCursor && originalBody === form.value.body
          ? originalCursor.end
          : form.value.body.length;
      form.value.body =
        form.value.body.slice(0, at) + markup + form.value.body.slice(at);
      if (cursor && cursor.start >= at) {
        cursor.start += markup.length;
        cursor.end += markup.length;
      }
    }
    pendingUpload.value = null;
    uploadFile = undefined;
    uploadFeedback.value = {
      kind: "success",
      text: "图片已加入正文，请保存草稿。",
    };
    checkpoint();
    await nextTick();
    if (!showReadingPreview.value) restoreCursor(cursor);
  } catch (e) {
    if (!active || epoch !== session.epoch) return;
    if (
      sent &&
      e instanceof ApiError &&
      [400, 413, 415, 422].includes(e.status)
    ) {
      pendingUpload.value = null;
      uploadFile = undefined;
      checkpoint();
    }
    uploadFeedback.value = operationFailure(
      e,
      sent && pendingUpload.value
        ? "上传结果待确认，请使用同一张原图和原请求重试。"
        : undefined,
    );
  } finally {
    uploading.value = false;
    if (uploadInput.value) uploadInput.value.value = "";
  }
}
function captureCursor() {
  const input = bodyInput.value;
  return (
    input && {
      start: input.selectionStart,
      end: input.selectionEnd,
      direction: input.selectionDirection,
      top: input.scrollTop,
    }
  );
}
function restoreCursor(cursor: ReturnType<typeof captureCursor>) {
  const input = bodyInput.value;
  if (!cursor || !input) return;
  input.setSelectionRange(cursor.start, cursor.end, cursor.direction);
  input.scrollTop = cursor.top;
}
let writingCursor: ReturnType<typeof captureCursor>;
let previewScroll = 0;
let sourcePageScroll: number | undefined;
let previewPageScroll: number | undefined;
async function changeMode(show: boolean) {
  if (showReadingPreview.value === show) return;
  if (show) {
    writingCursor = captureCursor();
    sourcePageScroll = window.scrollY;
  } else {
    previewScroll = previewPanel.value?.scrollTop || 0;
    previewPageScroll = window.scrollY;
  }
  showReadingPreview.value = show;
  await nextTick();
  if (show && previewPanel.value) {
    previewPanel.value.scrollTop = previewScroll;
    if (previewPageScroll !== undefined) window.scrollTo(0, previewPageScroll);
  } else {
    restoreCursor(writingCursor);
    if (sourcePageScroll !== undefined) window.scrollTo(0, sourcePageScroll);
  }
}
function insert(before: string, after = "", placeholder = "") {
  if (!form.value || locked.value) return;
  const input = bodyInput.value;
  const start = input?.selectionStart ?? form.value.body.length;
  const end = input?.selectionEnd ?? start;
  const selection = form.value.body.slice(start, end);
  const inserted = selection || placeholder;
  form.value.body =
    form.value.body.slice(0, start) +
    before +
    inserted +
    after +
    form.value.body.slice(end);
  void nextTick(() => {
    if (!input) return;
    input.focus({ preventScroll: true });
    const textStart = start + before.length;
    const textEnd = textStart + inserted.length;
    const position = textEnd + after.length;
    if (placeholder && !selection) input.setSelectionRange(textStart, textEnd);
    else input.setSelectionRange(position, position);
  });
}
function beforeUnload(e: BeforeUnloadEvent) {
  if (
    dirty.value ||
    recovery.value ||
    uploading.value ||
    pendingPublish.value ||
    pendingUpload.value
  ) {
    checkpoint();
    e.preventDefault();
    e.returnValue = "";
  }
}
watch(
  form,
  () => {
    if (dirty.value) checkpoint();
    if (serverMissing.value.length) serverMissing.value = [];
    // 补齐一项就摘掉一项标红；没点过发布的字段不会突然变红。
    if (invalidFields.value.length) {
      const still = new Set<string>(
        issues.value.map((issue) => issue.field),
      );
      invalidFields.value = invalidFields.value.filter((field) =>
        still.has(field),
      );
      if (!invalidFields.value.length) publishFeedback.value = undefined;
    }
  },
  { deep: true },
);
watch(preview, async (value) => {
  await nextTick();
  // 发布步骤里底部有常驻的「发布文章」，让全局回到顶部按钮让位。
  document.body.classList.toggle("publish-step-open", value);
  if (value) {
    // 发布前检查作为整页步骤呈现：回到页首并把焦点交给标题。
    window.scrollTo({ top: 0 });
    publishHeading.value?.focus({ preventScroll: true });
  } else if (!conflict.value)
    publishTrigger.value?.focus({ preventScroll: true });
});
watch(conflict, async (value) => {
  if (!value) return;
  await nextTick();
  conflictPanel.value?.focus();
});
watch(
  () => session.status,
  (status) => {
    if (status === "ready" && !form.value) void load();
  },
);
onMounted(() => {
  void load();
  window.addEventListener("beforeunload", beforeUnload);
  window.addEventListener("keydown", keyboardSave);
});
onBeforeUnmount(() => {
  window.removeEventListener("beforeunload", beforeUnload);
  window.removeEventListener("keydown", keyboardSave);
  document.body.classList.remove("publish-step-open");
  active = false;
  uploadFile = undefined;
});
onBeforeRouteLeave(() => {
  if (
    dirty.value ||
    recovery.value ||
    uploading.value ||
    pendingPublish.value ||
    pendingUpload.value
  ) {
    checkpoint();
    return (
      confirmation.value?.ask({
        title: "离开创作页？",
        detail:
          "有未保存的输入或待确认操作。本标签页会保留已有副本，下次打开这篇草稿时可以继续。",
        action: "离开创作页",
      }) ?? false
    );
  }
  return true;
});
</script>
<template>
  <MemberGate title="登录后继续创作"
    ><ConfirmDialog ref="confirmation" />
    <div
      class="author-editor"
      :class="{ 'focus-writing': focusWriting && !showReadingPreview }"
    >
      <nav class="breadcrumb author-back" aria-label="作品导航">
        <RouterLink to="/workspace">‹ 我的作品</RouterLink>
      </nav>
      <template v-if="publishedView && draft?.state === 'PUBLISHED'">
        <section class="panel published-card" aria-label="发布回执">
          <span class="publish-mark" aria-hidden="true">✓</span>
          <h1 ref="publishedHeading" tabindex="-1">经验已公开</h1>
          <p class="receipt-title">{{ form?.title }}</p>
          <p class="hint" role="status">发布回执已确认 · 修订 {{ revision }}</p>
          <div class="card-actions">
            <RouterLink
              class="button primary"
              :to="`/articles/${draft.articleId}`"
              >查看公开经验</RouterLink
            ><RouterLink class="button" to="/workspace"
              >返回作品列表</RouterLink
            >
          </div>
        </section>
      </template>
      <template v-else-if="preview && form">
        <div class="publish-intro">
          <div class="page-heading editor-heading">
            <div>
              <h1 ref="publishHeading" tabindex="-1">发布文章</h1>
              <p>{{ form.title || "未命名草稿" }} · 修订 {{ revision }}</p>
            </div>
          </div>
          <p class="hint">
            标 <span class="req">*</span> 的为必选。发布后标题、正文、图片、分类与来源将向游客公开，不会公开你的邮箱或已关闭的联系方式。
          </p>
          <p class="hint tag-input-help">
            输入关键词查找标签，按回车或逗号添加。新标签会加入共享标签库，点 × 仅从本篇移除。
          </p>
        </div>
        <OperationFeedback
          :feedback="publishFeedback"
          :processing="publishing ? '正在核对发布…' : undefined"
        />
        <section class="panel publish-details" aria-label="发布信息">
          <fieldset :disabled="locked" class="publish-form">
            <div
              v-if="isInvalid('title') || isInvalid('body')"
              id="row-content"
              class="form-row"
              :class="rowState('title', 'body')"
            >
              <div class="form-label">
                <span class="req">*</span>标题与正文<span
                  class="field-badge badge-required"
                  >必选</span
                >
              </div>
              <div class="form-control">
                <p class="field-error">
                  {{
                    isInvalid("title")
                      ? "还没填写标题"
                      : "还没填写正文或上传图片"
                  }}
                </p>
                <button
                  type="button"
                  class="text-button"
                  @click="locateField(isInvalid('title') ? 'title' : 'body')"
                >
                  回到编辑页补上
                </button>
              </div>
            </div>
            <div
              v-for="group in tagGroups"
              :id="'row-' + group.field"
              :key="group.field"
              class="form-row"
              :class="rowState(group.field)"
            >
              <div class="form-label">
                <span v-if="!group.optional" class="req">*</span
                >{{ group.label
                }}<span
                  class="field-badge"
                  :class="group.optional ? 'badge-optional' : 'badge-required'"
                  >{{ group.optional ? "可选" : "必选" }}</span
                >
              </div>
              <div class="form-control">
                <ArticleTagInput
                  :id="'draft-' + group.field"
                  :label="group.label"
                  :choices="catalog?.[group.group] || []"
                  :selected="form[group.field]"
                  :value="customTagNames[group.field] || ''"
                  :busy="!!tagBusy[group.field]"
                  :error="tagErrors[group.field] || ''"
                  :invalid="isInvalid(group.field)"
                  :required="!group.optional"
                  @input="editTag(group.field, $event)"
                  @add="addCustomTag(group, $event)"
                  @remove="removeCustomTag(group, $event)"
                />
                <p v-if="isInvalid(group.field) && !tagErrors[group.field]" class="field-error">
                  {{ fieldHints[group.field] }}
                </p>
              </div>
            </div>
            <div
              id="row-experienceStage"
              class="form-row"
              :class="rowState('experienceStage')"
            >
              <div class="form-label">
                <span class="req">*</span>经历发生阶段<span
                  class="field-badge badge-required"
                  >必选</span
                >
              </div>
              <div class="form-control">
                <input
                  id="draft-experienceStage"
                  v-model="form.experienceStage"
                  maxlength="64"
                  placeholder="例如：大三暑假"
                />
                <p v-if="isInvalid('experienceStage')" class="field-error">
                  {{ fieldHints.experienceStage }}
                </p>
              </div>
            </div>
            <div
              id="row-sourceType"
              class="form-row"
              :class="rowState('sourceType')"
            >
              <div class="form-label">
                <span class="req">*</span>内容来源<span
                  class="field-badge badge-required"
                  >必选</span
                >
              </div>
              <div class="form-control">
                <div
                  id="draft-sourceType"
                  class="source-choices"
                  role="radiogroup"
                  aria-label="内容来源"
                >
                  <label
                    class="source-choice"
                    :class="{ selected: form.sourceType === 'FIRST_HAND' }"
                  >
                    <input
                      v-model="form.sourceType"
                      type="radio"
                      value="FIRST_HAND"
                    />亲历分享
                  </label>
                  <label
                    class="source-choice"
                    :class="{ selected: form.sourceType === 'CURATED' }"
                  >
                    <input
                      v-model="form.sourceType"
                      type="radio"
                      value="CURATED"
                    />资料整理
                  </label>
                </div>
                <p v-if="isInvalid('sourceType')" class="field-error">
                  {{ fieldHints.sourceType }}
                </p>
              </div>
            </div>
            <div
              id="row-sourceNote"
              class="form-row"
              :class="rowState('sourceNote')"
            >
              <div class="form-label">
                <span v-if="form.sourceType === 'CURATED'" class="req">*</span
                >来源说明<span
                  class="field-badge"
                  :class="
                    form.sourceType === 'CURATED'
                      ? 'badge-required'
                      : 'badge-optional'
                  "
                  >{{ form.sourceType === "CURATED" ? "必选" : "可选" }}</span
                >
              </div>
              <div class="form-control">
                <textarea
                  id="draft-sourceNote"
                  v-model="form.sourceNote"
                  rows="3"
                  maxlength="2000"
                  placeholder="公开显示在文章末尾，说明资料出处与整理方式"
                ></textarea>
                <p v-if="isInvalid('sourceNote')" class="field-error">
                  {{ fieldHints.sourceNote }}
                </p>
              </div>
            </div>
            <div class="form-row">
              <div class="form-label">
                摘要<span class="field-badge badge-optional">可选</span>
              </div>
              <div class="form-control">
                <textarea
                  v-model="form.summary"
                  rows="2"
                  maxlength="1000"
                  placeholder="让读者知道这篇经验适合什么起点"
                ></textarea>
                <p class="field-counter">{{ form.summary.length }}/1000</p>
              </div>
            </div>
          </fieldset>
          <details id="editor-links" class="author-source-links">
            <summary>
              资料链接<span class="field-badge badge-optional">可选</span>
            </summary>
            <fieldset :disabled="locked">
              <div
                v-for="(link, index) in form.sourceLinks"
                :key="index"
                class="source-link-fields"
              >
                <label
                  >资料名称<input v-model="link.label" maxlength="200"
                /></label>
                <label
                  >HTTP / HTTPS 地址<input
                    v-model="link.url"
                    type="url"
                    maxlength="2000"
                /></label>
                <button
                  type="button"
                  class="text-button"
                  @click="form.sourceLinks.splice(index, 1)"
                >
                  移除此资料链接
                </button>
              </div>
              <button
                type="button"
                @click="form.sourceLinks.push({ label: '', url: '' })"
              >
                添加资料链接
              </button>
            </fieldset>
          </details>
        </section>
        <div class="publish-actions">
          <button :disabled="busy || addingTag" @click="preview = false">取消</button>
          <button
            class="primary publish-confirm"
            :disabled="busy || uploading || addingTag"
            @click="publish"
          >
            <ActionIcon name="send" />
            {{ pendingPublish ? "核对上次发布" : "发布文章" }}
          </button>
        </div>
      </template>
      <template v-else>
        <div class="page-heading editor-heading">
          <div>
            <h1>{{ showReadingPreview ? "阅读预览" : "编辑经验" }}</h1>
            <p role="status">
              {{
                draft ? saveStatus : error ? "未能读取草稿" : "正在读取草稿…"
              }}
              <span v-if="draft"> · 修订 {{ revision }}</span>
            </p>
          </div>
          <div v-if="form" class="draft-metrics">
            <span>{{ wordCount }} 字</span
            ><button
              v-if="!showReadingPreview"
              class="focus-toggle"
              :aria-pressed="focusWriting"
              @click="focusWriting = !focusWriting"
            >
              {{ focusWriting ? "恢复分栏" : "专注写作" }}
            </button>
          </div>
        </div>
        <p v-if="error" class="error" role="alert">
          {{ error }}
          <button v-if="!form" class="text-button" @click="load">
            重新读取草稿
          </button>
        </p>
        <p v-if="notice" class="success" role="status">{{ notice }}</p>
        <OperationFeedback
          :feedback="saveFeedback"
          :processing="saving ? '正在保存草稿…' : undefined"
        />
        <section v-if="recovery" class="panel recovery-panel">
          <h2>发现本标签页保存的副本</h2>
          <p>
            本机副本基于修订 {{ recovery.baseRevision }}，服务器为修订
            {{ revision }}。请先核对，恢复不会自动覆盖云端。
          </p>
          <div class="card-actions">
            <button @click="downloadBackup">下载本机副本</button
            ><button class="primary" @click="restoreBackup">
              恢复本机编辑与待确认请求</button
            ><button @click="discardBackup">以服务器草稿继续</button>
          </div>
        </section>
        <p v-if="readOnly && draft" class="notice">
          当前文章为{{ stateName[draft.state] }}，不能编辑或发布。
        </p>
        <div v-if="form" class="editor-layout">
          <fieldset
            v-show="!showReadingPreview"
            :disabled="locked"
            class="editor-title"
          >
            <label for="draft-title">文章标题</label>
            <textarea
              id="draft-title"
              rows="1"
              :value="form.title"
              @keydown.enter.prevent
              @input="
                form.title = (
                  $event.target as HTMLTextAreaElement
                ).value.replace(/[\r\n]+/g, ' ')
              "
              maxlength="200"
              placeholder="为这段经历起一个具体的标题"
            />
          </fieldset>
          <div
            class="author-mode segmented"
            role="group"
            aria-label="切换正文编辑和预览"
          >
            <button
              type="button"
              :aria-pressed="!showReadingPreview"
              @click="changeMode(false)"
            >
              写正文
            </button>
            <button
              type="button"
              :aria-pressed="showReadingPreview"
              @click="changeMode(true)"
            >
              看预览
            </button>
          </div>
          <div
            class="editor-split"
            :class="
              showReadingPreview
                ? 'writing-preview-only'
                : 'writing-source-only'
            "
          >
            <section class="editor-source" aria-label="Markdown 正文">
              <div class="editor-pane-head">
                <h2>Markdown 正文</h2>
                <small>可粘贴图片 · Ctrl / ⌘ + S 保存</small>
              </div>
              <fieldset :disabled="locked" class="editor-tools-fieldset">
                <div
                  class="editor-tools"
                  role="group"
                  aria-label="Markdown 工具"
                >
                  <button type="button" @click="insert('## ')">
                    <b aria-hidden="true">H₂</b> 标题
                  </button>
                  <button type="button" @click="insert('**', '**')">
                    <b aria-hidden="true">B</b> 加粗</button
                  ><button
                    type="button"
                    @click="insert('[', '](https://example.com)', '资料名称')"
                  >
                    链接</button
                  ><button
                    type="button"
                    :disabled="uploading"
                    @click="uploadInput?.click()"
                  >
                    {{ pendingUpload ? "选择原图重试" : "插入图片" }}
                  </button>
                  <details class="editor-more" v-if="!locked">
                    <summary>更多</summary>
                    <div class="editor-more-options">
                      <button type="button" @click="insert('\n> ')">
                        引用
                      </button>
                      <button type="button" @click="insert('\n- ')">
                        列表
                      </button>
                      <button
                        type="button"
                        @click="insert('\n```\n', '\n```\n')"
                      >
                        代码
                      </button>
                    </div>
                  </details>
                  <input
                    ref="uploadInput"
                    hidden
                    type="file"
                    accept="image/png,image/jpeg"
                    aria-label="上传正文图片"
                    @change="
                      upload(($event.target as HTMLInputElement).files?.[0])
                    "
                  />
                </div>
              </fieldset>
              <OperationFeedback
                :feedback="uploadFeedback"
                :processing="
                  uploading ? '正在上传图片，可以继续编辑正文…' : undefined
                "
              />
              <p
                v-if="pendingUpload && !uploading"
                class="notice editor-inline-note"
              >
                {{ pendingUpload.name }}
                的上传结果待确认。重试需沿用原图和原请求。
                <button
                  v-if="uploadFile"
                  class="text-button"
                  :disabled="locked"
                  @click="upload(uploadFile)"
                >
                  重试这张图片
                </button>
              </p>
              <label class="source-editor"
                ><span class="sr-only">Markdown 编辑</span
                ><textarea
                  id="draft-body"
                  ref="bodyInput"
                  v-model="form.body"
                  @paste="pasteImage"
                  :disabled="locked"
                  spellcheck="false"
                  placeholder="从当时的起点写起，记录准备、投递、面试和复盘…"
                ></textarea>
              </label>
            </section>
            <section
              ref="previewPanel"
              class="preview-column"
              aria-label="正文安全预览"
            >
              <div v-if="!showReadingPreview" class="editor-pane-head">
                <h2>实时预览</h2>
              </div>
              <div class="preview-body">
                <h2 v-if="showReadingPreview" class="reading-preview-title">
                  {{ form.title || "未命名草稿" }}
                </h2>
                <p
                  v-if="showReadingPreview && form.summary"
                  class="preview-summary"
                >
                  {{ form.summary }}
                </p>
                <MarkdownView
                  v-if="form.body.trim()"
                  :body="form.body"
                  private-images
                />
                <p v-else class="hint">写下正文后，即可在这里预览。</p>
              </div>
            </section>
          </div>
          <div class="author-actions" role="group" aria-label="草稿操作">
            <button
              type="button"
              title="Ctrl / ⌘ + S"
              :disabled="locked || uploading || !dirty"
              @click="save"
            >
              保存草稿
            </button>
            <button type="button" @click="changeMode(!showReadingPreview)">
              {{ showReadingPreview ? "继续编辑" : "阅读预览" }}
            </button>
            <button
              v-if="!readOnly"
              type="button"
              class="author-settings-shortcut"
              @click="showWritingPrompts"
            >
              写作提示
            </button>
            <button
              ref="publishTrigger"
              type="button"
              class="primary publish-trigger"
              :disabled="
                busy ||
                uploading ||
                (readOnly && !pendingPublish) ||
                !!conflict ||
                !!recovery
              "
              @click="openPublishStep"
            >
              <ActionIcon name="send" />
              {{ pendingPublish ? "核对上次发布" : "发布" }}
            </button>
          </div>
          <div class="editor-sections">
            <WritingPrompts v-if="!readOnly" id="editor-prompts" />
            <section
              v-if="conflict && form"
              ref="conflictPanel"
              id="editor-conflict"
              tabindex="-1"
              class="panel conflict-panel"
              role="alert"
            >
              <h2>草稿版本有冲突，请手动合并</h2>
              <p>
                本机修改基于修订 {{ revision }}，服务器已是修订
                {{ conflict.revision }}。两份内容均未自动覆盖。
              </p>
              <button
                type="button"
                :aria-pressed="showAllDifferences"
                @click="showAllDifferences = !showAllDifferences"
              >
                {{ showAllDifferences ? "只看差异" : "查看全部字段" }}
              </button>
              <p v-if="!comparedFields.length">
                服务器修订已变化，两份可编辑字段内容相同。
              </p>
              <div v-if="comparedFields.length" class="compare-grid">
                <div>
                  <h3>本机编辑 · 基于修订 {{ revision }}</h3>
                  <dl class="compare-fields">
                    <template v-for="field in comparedFields" :key="field.label"
                      ><dt>
                        {{ field.label
                        }}<span v-if="field.changed">有差异</span>
                      </dt>
                      <dd :class="{ changed: field.changed }">
                        {{ field.local }}
                      </dd></template
                    >
                  </dl>
                </div>
                <div>
                  <h3>服务器版本 · 修订 {{ conflict.revision }}</h3>
                  <dl class="compare-fields">
                    <template v-for="field in comparedFields" :key="field.label"
                      ><dt>
                        {{ field.label
                        }}<span v-if="field.changed">有差异</span>
                      </dt>
                      <dd :class="{ changed: field.changed }">
                        {{ field.server }}
                      </dd></template
                    >
                  </dl>
                </div>
              </div>
              <div class="card-actions">
                <button @click="downloadBackup">下载本机副本</button
                ><button @click="downloadServerBackup">下载服务器副本</button
                ><button @click="useServer">使用服务器版本</button
                ><button class="primary" @click="prepareMerge">
                  保留本机内容，按新修订手动合并
                </button>
              </div>
            </section>
          </div>
          <button class="text-button editor-backup" @click="downloadBackup">
            下载完整草稿副本
          </button>
        </div>
      </template>
    </div>
  </MemberGate>
</template>

<style scoped>
.author-editor {
  max-width: 1120px;
  margin-inline: auto;
}
#main .author-back {
  margin-bottom: 12px;
}
#main .author-back a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}
#main .author-editor .editor-heading {
  margin-bottom: 14px;
}
#main .editor-title {
  padding: 14px 18px 16px;
  margin: 0 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: white;
}
#main .editor-title label {
  display: block;
  margin-bottom: 6px;
  color: var(--ink-2);
  font-size: 14px;
}
#main .editor-title textarea {
  padding: 4px 0;
  border: 0;
  font-size: clamp(18px, 2vw, 23px);
  font-weight: 650;
}
#main .author-mode {
  display: none;
  margin: 0 0 12px;
}
#main .author-mode button,
#main .author-actions button,
#main .publish-actions button,
#main .published-card .button,
#main .editor-tools button,
.editor-more summary,
.author-settings summary,
.author-editor :deep(#editor-prompts summary) {
  min-height: 44px;
}
#main .writing-preview-only {
  grid-template-columns: minmax(0, 1fr);
}
#main .writing-preview-only .editor-source {
  display: none;
}
#main .writing-preview-only .preview-column {
  border: 0;
  min-height: 0;
}
#main .writing-preview-only .preview-body,
#main .publish-preview {
  width: min(100%, 760px);
  margin: 0 auto;
  padding: clamp(18px, 4vw, 42px);
}
#main .writing-preview-only .markdown {
  font-size: 16px;
  line-height: 1.85;
}
#main .preview-column .reading-preview-title {
  margin: 0 0 12px;
  font-size: clamp(22px, 3vw, 30px);
  overflow-wrap: anywhere;
}
.preview-summary {
  color: var(--ink-2);
}
.editor-more summary {
  display: grid;
  place-items: center;
  min-width: 52px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--soft);
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
}
.editor-more-options {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding-top: 4px;
}
.editor-source :deep(.operation-feedback) {
  margin: 10px 16px 0;
}
.author-actions,
#main .publish-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px;
  margin-top: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: white;
}
.author-actions .primary {
  margin-left: auto;
}
/* 发布按钮：图案 + 文字，写作页与发布信息步骤都放在最显眼的位置。 */
#main .publish-trigger,
#main .publish-confirm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 48px;
  padding: 0 26px;
  border-radius: 999px;
  font-size: 16px;
  font-weight: 650;
  box-shadow: 0 6px 18px rgba(15, 92, 66, 0.24);
}
#main .publish-trigger .action-icon,
#main .publish-confirm .action-icon {
  width: 20px;
  height: 20px;
}
/* 发布信息步骤的操作条放在表单末尾，不悬浮，避免滚动时盖住正在填写的行。 */
#main .publish-actions {
  width: min(100%, 760px);
  margin: 16px auto 0;
  padding: 12px;
}
#main .publish-actions .primary {
  margin-left: auto;
}
.publish-intro,
.publish-details {
  width: min(100%, 760px);
  margin: 0 auto 12px;
}
.publish-details {
  padding: clamp(16px, 3vw, 28px);
}
/* 发布表单：左标签右控件，必选标 *，未达要求的行标红并抖动。 */
.publish-form {
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  border: 0;
}
.form-row {
  display: grid;
  grid-template-columns: 168px minmax(0, 1fr);
  align-items: start;
  gap: 10px 16px;
  padding: 14px 12px;
  border: 1px solid transparent;
  border-radius: 12px;
}
.form-row + .form-row {
  border-top-color: var(--line);
}
.form-label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 8px;
  color: var(--ink);
  font-size: 15px;
  font-weight: 600;
}
.form-control {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.form-control > :is(input, textarea) {
  width: 100%;
}
.form-control > .text-button {
  justify-self: start;
}
.req {
  color: #d93025;
  font-weight: 700;
}
.field-badge {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.6;
  white-space: nowrap;
}
.badge-required {
  background: #fdeceb;
  color: #b3261e;
}
.badge-optional {
  background: var(--soft);
  color: var(--ink-2);
}
.field-error {
  margin: 0;
  color: #b3261e;
  font-size: 13px;
}
.field-counter {
  margin: 0;
  color: var(--ink-2);
  font-size: 12px;
  text-align: right;
}
.source-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.source-choice {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 6px 16px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: #fff;
  white-space: nowrap;
  cursor: pointer;
}
.source-choice.selected {
  border-color: var(--brand);
  background: var(--soft);
  color: var(--brand);
  font-weight: 600;
}
.form-row.form-row-invalid {
  border-color: #e5484d;
  background: #fff6f5;
}
.form-row-invalid .form-label {
  color: #b3261e;
}
.shake-a {
  animation: row-shake-a 0.42s ease;
}
.shake-b {
  animation: row-shake-b 0.42s ease;
}
@keyframes row-shake-a {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-7px);
  }
  40% {
    transform: translateX(6px);
  }
  60% {
    transform: translateX(-4px);
  }
  80% {
    transform: translateX(3px);
  }
}
@keyframes row-shake-b {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-7px);
  }
  40% {
    transform: translateX(6px);
  }
  60% {
    transform: translateX(-4px);
  }
  80% {
    transform: translateX(3px);
  }
}
@media (max-width: 640px) {
  .form-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .form-row {
    padding-inline: 0;
  }
  .form-label {
    padding-top: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .shake-a,
  .shake-b {
    animation: none;
  }
}
#main .author-editor .success {
  line-height: 1.55;
}
.author-editor :is(.publish-checklist, .conflict-panel) {
  scroll-margin-top: calc(var(--member-header-height, 65px) + 12px);
}
.author-settings {
  margin: 0;
}
.author-settings summary,
.author-editor :deep(#editor-prompts summary) {
  padding-block: 10px;
  color: var(--ink);
  font-weight: 600;
  cursor: pointer;
  scroll-margin-top: calc(var(--member-header-height, 65px) + 12px);
}
.author-settings .settings-check {
  min-height: 44px;
  margin-top: 12px;
}
.author-source-links {
  border-top: 1px solid var(--line);
}
.publication-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 12px 0;
  padding: 0;
  list-style: none;
}
.publication-tags li {
  padding: 4px 10px;
  border-radius: 6px;
  color: var(--brand);
  background: var(--soft);
}
.publication-source {
  margin-top: 24px;
  overflow-wrap: anywhere;
  border-top: 1px solid var(--line);
}
#main .published-card {
  max-width: 760px;
  padding: clamp(20px, 4vw, 44px);
}
.published-card h1 {
  margin: 4px 0 8px;
  font-size: clamp(24px, 3.5vw, 32px);
}
.publish-mark {
  color: var(--brand);
  font-size: 24px;
  font-weight: 700;
}
.receipt-title {
  overflow-wrap: anywhere;
}
#main .published-card .card-actions {
  flex-direction: row;
  flex-wrap: wrap;
}
@media (min-width: 1025px) {
  #main .writing-source-only > section {
    height: clamp(360px, 46vh, 620px);
    min-height: 0;
    overflow-y: auto;
  }
  #main .writing-source-only .source-editor textarea {
    min-height: 240px;
  }
}
@media (max-width: 1024px) {
  #main .author-mode {
    display: inline-flex;
  }
  #main .editor-split > section {
    min-height: auto;
  }
  #main .source-editor textarea {
    min-height: 260px;
    font-size: 16px;
  }
  #main .writing-preview-only .preview-column {
    border-top: 0;
  }
}
@media (max-width: 640px) {
  #main .author-mode {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  #main .editor-split .editor-pane-head,
  #main .editor-tools,
  #main .source-editor {
    padding-inline: 12px;
  }
  #main .editor-tools {
    gap: 4px;
  }
  #main .editor-tools button,
  .editor-more summary {
    min-width: 44px;
    padding-inline: 6px;
  }
  .author-actions {
    position: sticky;
    bottom: 0;
    z-index: 2;
    padding: 8px 6px max(8px, env(safe-area-inset-bottom));
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  #main .author-actions .publish-trigger {
    grid-column: 1 / -1;
    order: -1;
  }
  #main .publish-actions .primary {
    flex: 1;
    min-width: 0;
  }
  .author-actions button {
    padding-inline: 4px;
    line-height: 1.35;
  }
  .author-actions .primary {
    margin: 0;
  }
  .author-settings-shortcut {
    display: none;
  }
  #main .published-card .card-actions > a {
    flex: 1 1 100%;
  }
}
</style>
