<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import type { Article } from "../types";
import { cardDate, sourceName } from "../lib/content";
import FavoriteButton from "./FavoriteButton.vue";
const props = defineProps<{
  article: Article;
  backTo?: string;
  showFavorite?: boolean;
  highlight?: string;
}>();
function parts(text: string) {
  const term = props.highlight?.trim();
  if (!term) return [text];
  return text.split(
    new RegExp(
      "(" + term.replace(/[.*+?^${}()|[\]\\]/g, (ch) => "\\" + ch) + ")",
      "ig",
    ),
  );
}
const emit = defineEmits<{ open: [] }>();
const router = useRouter();
const destination = computed(() => {
  const query: Record<string, string> = {};
  if (props.backTo) query.from = props.backTo;
  return { path: `/articles/${props.article.id}`, query };
});
function open(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  if (
    (event.target as Element).closest("a,button,input,select,textarea,label") ||
    window.getSelection()?.toString()
  )
    return;
  emit("open");
  void router.push(destination.value);
}
</script>
<template>
  <article
    :id="backTo ? `experience-${article.id}` : undefined"
    class="article-card panel"
    @click="open"
  >
    <div class="article-card-heading">
      <h2>
        <RouterLink :to="destination"
          ><template v-for="(part, i) in parts(article.title)" :key="i"
            ><mark v-if="i % 2">{{ part }}</mark
            ><template v-else>{{ part }}</template></template
          ></RouterLink
        >
      </h2>
    </div>
    <p class="summary">
      <template v-for="(part, i) in parts(article.summary || '')" :key="i"
        ><mark v-if="i % 2">{{ part }}</mark
        ><template v-else>{{ part }}</template></template
      >
    </p>
    <p class="article-tags">
      <span
        v-for="category in [
          ...article.categories.jobs,
          ...article.categories.majors,
          ...article.categories.companies,
          ...article.categories.topics,
        ]"
        :key="category.id"
        >{{ category.name }}</span
      ><span>{{ article.experienceStage }}</span>
    </p>
    <div class="article-card-footer">
      <p class="meta">
        <span>{{ sourceName[article.sourceType] || "来源待确认" }}</span
        ><time :datetime="article.publishedAt">{{
          cardDate(article.publishedAt)
        }}</time>
      </p>
      <div class="article-card-actions">
        <slot name="actions"
          ><FavoriteButton v-if="showFavorite" :article-id="article.id"
        /></slot>
        <span class="card-read" aria-hidden="true">阅读</span>
      </div>
    </div>
  </article>
</template>
