<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import { useRouter } from "vue-router";
import { get } from "../lib/api";
import type { Article, Catalog, Category, Page } from "../types";
import CampusScene from "../components/CampusScene.vue";
import ActionIcon from "../components/ActionIcon.vue";
import { cardDate, sourceName } from "../lib/content";
import { session } from "../lib/session";
const router = useRouter();
const latest = ref<Article[]>([]);
const state = ref<"busy" | "ok" | "error">("busy");
const jobs = ref<Category[]>([]);
const keyword = ref("");
const hero = ref<HTMLElement>();
let active = true;
let frame = 0;
async function load() {
  state.value = "busy";
  try {
    const r = await get<Page<Article>>("/articles?size=10&page=1&sort=latest");
    if (active) {
      latest.value = r.items.slice(0, 3);
      state.value = "ok";
    }
  } catch {
    if (active) state.value = "error";
  }
}
async function loadJobs() {
  try {
    const catalog = await get<Catalog>("/catalog");
    if (active) jobs.value = catalog.jobs.slice(0, 8);
  } catch {
    /* 分类读取失败时只隐藏岗位入口，首页其余内容照常显示 */
  }
}
function search() {
  const value = keyword.value.trim();
  void router.push({
    path: "/discover",
    query: value ? { keyword: value } : {},
  });
}
function onScroll() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const element = hero.value;
    if (!element) return;
    const shift = Math.min(
      34,
      Math.max(0, -element.getBoundingClientRect().top * 0.14),
    );
    element.style.setProperty("--hero-shift", `${shift.toFixed(1)}px`);
  });
}
onMounted(() => {
  void load();
  void loadJobs();
  if (window.matchMedia("(prefers-reduced-motion: no-preference)").matches)
    window.addEventListener("scroll", onScroll, { passive: true });
});
onBeforeUnmount(() => {
  active = false;
  window.removeEventListener("scroll", onScroll);
  cancelAnimationFrame(frame);
});
</script>
<template>
  <div class="hub-home">
    <section ref="hero" class="campus-hero">
      <div class="hero-intro">
        <div class="hub-kicker">城院帮 <i></i> 校园求职经验社区</div>
        <h1>下一次面试，<br />从前人的经验出发。</h1>
        <p>
          城院帮汇集实习和校招经验。按岗位、专业或公司查找面试复盘，收藏实用建议，也可以写下自己的求职经历。
        </p>
        <div class="hero-actions">
          <RouterLink class="button primary" to="/discover"
            >发现经验 <ActionIcon name="arrow-right"
          /></RouterLink>
          <RouterLink class="button" to="/guide"
            ><ActionIcon name="guide" />使用指南</RouterLink
          >
          <RouterLink
            class="button"
            :to="
              session.status === 'ready'
                ? '/workspace?new=1'
                : '/account?next=%2Fworkspace'
            "
            >分享经验</RouterLink
          >
        </div>
      </div>
      <CampusScene />
    </section>
    <section class="home-explore" aria-label="快速查找">
      <form class="explore-search" role="search" @submit.prevent="search">
        <label class="sr-only" for="home-keyword">搜索经验</label>
        <ActionIcon name="search" />
        <input
          id="home-keyword"
          v-model="keyword"
          type="search"
          maxlength="100"
          placeholder="搜索经验标题或摘要"
        />
        <button class="primary" type="submit">搜索</button>
      </form>
      <nav v-if="jobs.length" class="explore-jobs" aria-label="按岗位查看">
        <span>按岗位</span>
        <RouterLink
          v-for="job in jobs"
          :key="job.id"
          :to="`/discover?jobId=${job.id}`"
          >{{ job.name }}</RouterLink
        >
      </nav>
    </section>
    <div class="home-body">
      <section class="fresh-stories">
        <div class="flow-title">
          <h2>最新分享</h2>
          <RouterLink to="/discover?sort=latest"
            >查看全部 <ActionIcon name="arrow-right"
          /></RouterLink>
        </div>
        <p v-if="state === 'busy'" class="loading-lines" role="status">
          正在读取经验…
        </p>
        <p v-else-if="state === 'error'" role="alert">
          暂时无法读取经验。 <button @click="load">重试</button>
        </p>
        <p v-else-if="!latest.length">暂时没有公开经验。</p>
        <RouterLink
          v-for="(a, index) in latest"
          :key="a.id"
          class="fresh-story"
          :style="{ '--card-index': index }"
          :to="'/articles/' + a.id + '?from=/home'"
        >
          <span
            >{{ a.categories.jobs[0]?.name || sourceName[a.sourceType] }} ·
            {{ cardDate(a.publishedAt) }}</span
          >
          <h3>{{ a.title }}</h3>
          <p>{{ a.summary }}</p>
          <ActionIcon name="chevron-right" />
        </RouterLink>
      </section>
      <aside class="start-here">
        <h2>在这里，你可以</h2>
        <RouterLink
          v-for="entry in [
            {
              name: '查找经验',
              icon: 'search',
              to: '/discover',
              text: '组合筛选，免费阅读全文',
            },
            {
              name: '收藏与交流',
              icon: 'favorite',
              to: '/favorites',
              text: '登录后收藏、评论和回复',
            },
            {
              name: '分享经历',
              icon: 'write',
              to: '/workspace',
              text: '先存草稿，预览后再发布',
            },
          ] as const"
          :key="entry.name"
          :to="entry.to"
        >
          <ActionIcon :name="entry.icon" /><span
            ><strong>{{ entry.name }}</strong
            ><small>{{ entry.text }}</small></span
          >
        </RouterLink>
      </aside>
    </div>
  </div>
</template>
