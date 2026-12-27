<script setup lang="ts">
// 「写经验」直达入口：建好草稿后直接进文章编辑区，不再先落到作品列表。
import ActionIcon from "../components/ActionIcon.vue";
import { onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { message, send } from "../lib/api";
import {
  readPrivate,
  removePrivate,
  session,
  writePrivate,
} from "../lib/session";
import MemberGate from "../components/MemberGate.vue";

const router = useRouter();
const creating = ref(false);
const error = ref("");

async function create() {
  if (creating.value || session.status !== "ready") return;
  creating.value = true;
  error.value = "";
  try {
    // 沿用上次未确认的请求号，避免重复建出多份草稿。
    const pending = readPrivate<string>("create");
    const requestId = pending || crypto.randomUUID();
    if (!pending) writePrivate("create", requestId);
    const created = await send<{ articleId: number }>("/me/articles", "POST", {
      requestId,
    });
    removePrivate("create");
    await router.replace(`/editor/${created.articleId}`);
  } catch (e) {
    error.value = message(e);
  } finally {
    creating.value = false;
  }
}

onMounted(() => {
  void create();
});
watch(
  () => session.status,
  () => {
    void create();
  },
);
</script>

<template>
  <MemberGate title="登录后开始写经验">
    <section class="panel write-entry">
      <ActionIcon name="write" />
      <h1>正在进入文章编辑区</h1>
      <p v-if="!error" class="hint">正在为你新建一份草稿，马上就好。</p>
      <template v-else>
        <p class="error" role="alert">{{ error }}</p>
        <div class="card-actions">
          <button class="primary" :disabled="creating" @click="create">
            重试
          </button>
          <RouterLink class="button" to="/workspace">回到我的作品</RouterLink>
        </div>
      </template>
    </section>
  </MemberGate>
</template>

<style scoped>
.write-entry {
  display: grid;
  justify-items: center;
  gap: 10px;
  max-width: 520px;
  margin: 48px auto;
  padding: 36px 24px;
  text-align: center;
}
.write-entry .action-icon {
  width: 34px;
  height: 34px;
  color: var(--brand);
}
.write-entry h1 {
  margin: 0;
  font-size: 20px;
}
.write-entry .card-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
</style>
