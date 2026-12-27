<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import MemberGate from "../components/MemberGate.vue";
import OperationFeedback from "../components/OperationFeedback.vue";
import { ApiError, get, send } from "../lib/api";
import { operationFailure, type Feedback } from "../lib/feedback";
import { session } from "../lib/session";
import type { Catalog, Contact, Profile } from "../types";

type Section = "profile" | "contact";
const labels = { profile: "个人资料", contact: "联系设置" };
const paths = { profile: "/me/profile", contact: "/me/contact-settings" };
const confirmation = ref<InstanceType<typeof ConfirmDialog>>();
const profile = ref<Profile>();
const contact = ref<Contact>();
const majors = ref<Catalog["majors"]>();
const catalogLoading = ref(false);
const catalogError = ref(false);
const contactTypeField = ref<HTMLSelectElement>();
const contactValueField = ref<HTMLInputElement>();
const nicknameField = ref<HTMLInputElement>();
const loading = ref<Partial<Record<Section, boolean>>>({});
const saving = ref<Partial<Record<Section, boolean>>>({});
const conflicts = ref<Partial<Record<Section, boolean>>>({});
const feedback = ref<Partial<Record<Section, Feedback>>>({});
const snapshots = ref<Partial<Record<Section, string>>>({});
const retiredMajor = computed(
  () =>
    profile.value?.majorId != null &&
    majors.value !== undefined &&
    !majors.value.some(({ id }) => id === profile.value?.majorId),
);
// 预览只展示读者能看到的身份信息：专业和阶段合成一行，缺少的项直接省略。
const identityLine = computed(() => {
  const major = majors.value?.find((m) => m.id === profile.value?.majorId)?.name;
  const stage =
    profile.value?.currentStage === "ENROLLED"
      ? "在读"
      : profile.value?.currentStage === "GRADUATED"
        ? "已毕业"
        : "";
  return [major, stage].filter(Boolean).join(" · ");
});
const dirty = (kind: Section) => {
  const row = kind === "profile" ? profile.value : contact.value;
  return !!row && JSON.stringify(row) !== snapshots.value[kind];
};
const hasEdits = computed(() => dirty("profile") || dirty("contact"));
const isSaving = computed(() => saving.value.profile || saving.value.contact);

async function readCatalog() {
  if (catalogLoading.value) return;
  catalogLoading.value = true;
  catalogError.value = false;
  try {
    majors.value = (await get<Catalog>("/catalog")).majors;
  } catch {
    catalogError.value = true;
  } finally {
    catalogLoading.value = false;
  }
}

async function read(kind: Section, explicit = false) {
  if (session.status !== "ready" || loading.value[kind] || saving.value[kind])
    return;
  if (
    explicit &&
    dirty(kind) &&
    !(await confirmation.value?.ask({
      title: "重新读取" + labels[kind] + "？",
      detail: "服务器记录将覆盖这块表单中的未保存输入。",
      action: "读取服务器版本",
    }))
  )
    return;
  loading.value[kind] = true;
  delete feedback.value[kind];
  try {
    if (kind === "profile") {
      profile.value = await get<Profile>(paths.profile, true);
      snapshots.value.profile = JSON.stringify(profile.value);
    } else {
      contact.value = await get<Contact>(paths.contact, true);
      snapshots.value.contact = JSON.stringify(contact.value);
    }
    delete conflicts.value[kind];
    if (explicit)
      feedback.value[kind] = {
        kind: "success",
        text: "已重新读取" + labels[kind] + "。",
      };
  } catch (error) {
    feedback.value[kind] = operationFailure(error);
  } finally {
    loading.value[kind] = false;
  }
}

function validateContact(item: Contact) {
  const value = item.value?.trim() || null;
  if (!item.type && (item.enabled || value)) {
    contactTypeField.value?.focus();
    throw new Error("请选择联系方式类型。");
  }
  if (item.type && !value) {
    contactValueField.value?.focus();
    throw new Error("请输入联系信息。");
  }
  if (
    item.value &&
    ([...item.value].length > (item.type === "WEB" ? 2000 : 200) ||
      /\p{Cc}/u.test(item.value))
  ) {
    contactValueField.value?.focus();
    throw new Error("联系信息过长或包含控制字符。");
  }
  if (item.type === "WEB" && value) {
    const url = URL.canParse(value) ? new URL(value) : undefined;
    if (
      !url ||
      !/^https?:\/\//i.test(value) ||
      url.username ||
      url.password ||
      !url.hostname
    ) {
      contactValueField.value?.focus();
      throw new Error("请输入完整的 http 或 https 网址。");
    }
  }
  return { enabled: item.enabled, type: item.type, value };
}

async function save(kind: Section) {
  if (
    session.status !== "ready" ||
    saving.value[kind] ||
    loading.value[kind] ||
    conflicts.value[kind]
  )
    return;
  delete feedback.value[kind];
  try {
    if (kind === "profile" && profile.value) {
      const { revision, ...data } = profile.value;
      data.nickname = data.nickname.trim();
      if (
        !data.nickname ||
        [...data.nickname].length > 40 ||
        /\p{Cc}/u.test(data.nickname)
      ) {
        nicknameField.value?.focus();
        throw new Error("请输入 1–40 个字符的昵称。");
      }
      if ([...data.bio].length > 1000)
        throw new Error("个人简介最多 1000 个字符。");
      if (retiredMajor.value)
        throw new Error("原专业已停用，请选择其他专业或暂不设置。");
      saving.value.profile = true;
      const receipt = await send<{ revision: number }>(paths.profile, "PUT", {
        ...data,
        expectedRevision: revision,
      });
      profile.value = { ...data, revision: receipt.revision };
      snapshots.value.profile = JSON.stringify(profile.value);
    } else if (kind === "contact" && contact.value) {
      const data = validateContact(contact.value);
      saving.value.contact = true;
      contact.value = await send<Contact>(paths.contact, "PUT", {
        ...data,
        expectedRevision: contact.value.revision,
      });
      snapshots.value.contact = JSON.stringify(contact.value);
    } else return;
    feedback.value[kind] = { kind: "success", text: labels[kind] + "已保存。" };
  } catch (error) {
    if (error instanceof ApiError && error.code === "REVISION_CONFLICT") {
      conflicts.value[kind] = true;
      feedback.value[kind] = {
        kind: "error",
        text:
          "服务器上的" +
          labels[kind] +
          "已有更新。当前输入已保留，请重新读取后再保存。",
      };
    } else {
      const attempted = saving.value[kind];
      const result = operationFailure(
        error,
        attempted ? "保存结果待确认。" : undefined,
      );
      feedback.value[kind] = {
        ...result,
        text: result.text + (attempted ? " 当前输入已保留。" : ""),
      };
    }
  } finally {
    saving.value[kind] = false;
  }
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (!hasEdits.value && !isSaving.value) return;
  event.preventDefault();
  event.returnValue = "";
}
watch(
  () => session.status,
  (status) => {
    if (status !== "ready") return;
    void read("profile");
    void read("contact");
    void readCatalog();
  },
  { immediate: true },
);
onMounted(() => window.addEventListener("beforeunload", beforeUnload));
onBeforeUnmount(() => window.removeEventListener("beforeunload", beforeUnload));
onBeforeRouteLeave(() => {
  if (isSaving.value) return false;
  if (!hasEdits.value || session.status !== "ready") return true;
  return (
    confirmation.value?.ask({
      title: "离开我的资料？",
      detail: "还有未保存的修改。离开后，这些修改将丢失。",
      action: "放弃修改并离开",
    }) ?? false
  );
});
</script>

<template>
  <MemberGate title="登录后查看我的资料">
    <div class="account-profile">
      <ConfirmDialog ref="confirmation" />
      <RouterLink class="profile-back" to="/me">‹ 返回我的</RouterLink>
      <h1>我的资料</h1>
      <section v-if="profile" class="identity-preview">
        <span class="reader-avatar" aria-hidden="true">{{
          [...profile.nickname.trim()][0] || "我"
        }}</span>
        <div class="identity-preview-body">
          <small>作者资料预览{{ hasEdits ? " · 有未保存的修改" : "" }}</small>
          <h2>{{ profile.nickname.trim() || "填写昵称" }}</h2>
          <p v-if="identityLine" class="identity-preview-meta">
            {{ identityLine }}
          </p>
          <p v-if="profile.bio" class="identity-preview-bio">{{ profile.bio }}</p>
        </div>
        <p v-if="contact" class="identity-preview-note">
          {{
            contact.enabled
              ? "联系方式仅向已认证读者开放"
              : "联系方式仅自己可见"
          }}
        </p>
      </section>

      <section class="panel profile-card" aria-labelledby="profile-details">
        <h2 id="profile-details">个人资料</h2>
        <p class="hint">昵称和介绍用于展示你的作者资料。</p>
        <form class="profile-form" @submit.prevent="save('profile')">
          <fieldset
            v-if="profile"
            :disabled="saving.profile || loading.profile"
          >
            <div class="profile-fields profile-fields-triple">
              <label
                >昵称 <span class="field-note">· 必填</span>
                <input
                  ref="nicknameField"
                  v-model="profile.nickname"
                  required
                  maxlength="80"
                />
              </label>
              <label
                >本人专业
                <select v-model="profile.majorId" :disabled="!majors">
                  <option :value="null">暂不设置</option>
                  <option
                    v-if="profile.majorId != null && (!majors || retiredMajor)"
                    :value="profile.majorId"
                  >
                    {{ retiredMajor ? "原专业已停用" : "保留当前专业" }}
                  </option>
                  <option
                    v-for="major in majors"
                    :key="major.id"
                    :value="major.id"
                  >
                    {{ major.name }}
                  </option>
                </select>
              </label>
              <label
                >当前阶段
                <select v-model="profile.currentStage">
                  <option value="UNSET">暂不设置</option>
                  <option value="ENROLLED">在读</option>
                  <option value="GRADUATED">已毕业</option>
                </select>
              </label>
            </div>
            <div v-if="catalogError" class="catalog-note">
              <span role="status">专业列表暂时无法读取，已选专业会保留。</span>
              <button class="text-button" type="button" @click="readCatalog">
                重试专业列表
              </button>
            </div>
            <label
              >个人简介 <span class="field-note">· 选填</span>
              <textarea
                v-model="profile.bio"
                rows="4"
                maxlength="2000"
              ></textarea
              ><small :class="{ 'field-error': [...profile.bio].length > 1000 }"
                >{{ [...profile.bio].length }} / 1000</small
              >
            </label>
          </fieldset>
          <OperationFeedback
            :feedback="feedback.profile"
            :processing="
              saving.profile
                ? '正在保存个人资料…'
                : loading.profile
                  ? '正在读取个人资料…'
                  : undefined
            "
          />
          <div class="profile-actions">
            <button
              type="button"
              :disabled="loading.profile || saving.profile"
              @click="read('profile', true)"
            >
              重新读取个人资料
            </button>
            <button
              v-if="profile"
              class="primary"
              type="submit"
              :disabled="loading.profile || saving.profile || conflicts.profile"
            >
              保存个人资料
            </button>
          </div>
        </form>
      </section>

      <section class="panel profile-card" aria-labelledby="profile-contact">
        <h2 id="profile-contact">联系设置</h2>
        <p class="hint">是否公开你的站外联系方式，由你决定。</p>
        <form class="profile-form" @submit.prevent="save('contact')">
          <fieldset
            v-if="contact"
            :disabled="saving.contact || loading.contact"
          >
            <label class="contact-visibility">
              <span>
                <strong>向已认证用户开放联系入口</strong>
                <small>{{
                  contact.enabled
                    ? "保存后，已认证读者可通过联系入口查看。"
                    : "关闭时，仅你可以查看已保存的联系方式。"
                }}</small>
              </span>
              <input
                v-model="contact.enabled"
                type="checkbox"
                role="switch"
                aria-label="向已认证用户开放联系入口"
              />
            </label>
            <div class="profile-fields">
              <label
                >联系方式类型
                <select ref="contactTypeField" v-model="contact.type">
                  <option :value="null">不设置</option>
                  <option value="WECHAT">微信</option>
                  <option value="QQ">QQ</option>
                  <option value="WEB">网页</option>
                </select>
              </label>
              <label
                >联系信息
                <input
                  ref="contactValueField"
                  v-model="contact.value"
                  maxlength="4000"
                  autocomplete="off"
                />
              </label>
            </div>
          </fieldset>
          <OperationFeedback
            :feedback="feedback.contact"
            :processing="
              saving.contact
                ? '正在保存联系设置…'
                : loading.contact
                  ? '正在读取联系设置…'
                  : undefined
            "
          />
          <div class="profile-actions">
            <button
              type="button"
              :disabled="loading.contact || saving.contact"
              @click="read('contact', true)"
            >
              重新读取联系设置
            </button>
            <button
              v-if="contact"
              class="primary"
              type="submit"
              :disabled="loading.contact || saving.contact || conflicts.contact"
            >
              保存联系设置
            </button>
          </div>
        </form>
      </section>
    </div>
  </MemberGate>
</template>

<style scoped>
.account-profile {
  width: min(900px, 100%);
  margin-inline: auto;
}
#main .account-profile > h1 {
  margin: 0 0 14px;
  font-weight: 700;
}
.profile-back {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 14px;
  font-weight: 600;
}
/* 预览卡：头像 + 身份信息一行，联系方式说明单独成行，避免几段文字挤在同一行。 */
#main .identity-preview {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px 16px;
  align-items: start;
}
.identity-preview-body {
  min-width: 0;
}
.identity-preview-meta,
.identity-preview-bio {
  margin: 0;
}
.identity-preview-meta {
  color: var(--ink-2);
  font-size: 14px;
}
#main .identity-preview-note {
  grid-column: 1 / -1;
  margin: 2px 0 0;
  padding-top: 12px;
  border-top: 1px solid #cfe3d9;
  color: var(--ink-2);
  font-size: 13px;
}
.profile-card {
  margin-bottom: 16px;
  padding: 18px 22px;
}
#main .profile-card h2 {
  margin: 0;
  font-size: 19px;
  font-weight: 650;
}
.profile-card > p {
  margin: 3px 0 14px;
}
.profile-form,
.profile-form fieldset {
  display: grid;
  min-width: 0;
  gap: 12px;
}
.profile-form fieldset {
  border: 0;
  padding: 0;
  margin: 0;
}
.profile-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.profile-fields-triple {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.profile-form label {
  min-width: 0;
  margin: 0;
}
.field-note {
  color: var(--ink-2);
  font-weight: 400;
}
.profile-form :is(input:not([type="checkbox"]), select, textarea) {
  width: 100%;
}
.profile-form textarea {
  resize: vertical;
}
.profile-form .operation-feedback {
  margin: 0;
}
.catalog-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  color: var(--ink-2);
  font-size: 13px;
}
.profile-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
}
.profile-actions button {
  min-height: 44px;
}
.profile-form .contact-visibility {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 60px;
  border-radius: var(--radius-control);
  padding: 9px 12px;
  background: var(--soft);
  cursor: pointer;
}
.contact-visibility :is(strong, small) {
  display: block;
}
.contact-visibility small {
  color: var(--ink-2);
  font-weight: 400;
}
#main .contact-visibility input[type="checkbox"] {
  appearance: none;
  flex: 0 0 42px;
  width: 42px;
  height: 25px;
  min-height: 0;
  border: 1px solid var(--ink-2);
  border-radius: 20px;
  margin: 0;
  padding: 2px;
  background: var(--surface);
  cursor: pointer;
}
#main .contact-visibility input[type="checkbox"]::before {
  content: "";
  display: block;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: var(--ink-2);
}
#main .contact-visibility input[type="checkbox"]:checked {
  background: var(--brand);
  border-color: var(--brand);
}
#main .contact-visibility input[type="checkbox"]:checked::before {
  transform: translateX(17px);
  background: var(--surface);
}
#main .contact-visibility input[type="checkbox"]:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 3px;
}
@media (max-width: 550px) {
  .profile-card {
    padding: 14px;
  }
  .profile-fields {
    grid-template-columns: minmax(0, 1fr);
  }
  #main .identity-preview {
    gap: 8px 12px;
  }
}
@media (max-width: 360px) {
  .profile-actions > button {
    flex: 1 1 100%;
  }
}
</style>
