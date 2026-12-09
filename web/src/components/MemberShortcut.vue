<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";

// Keep the shared project icon geometry for favorites, creation, documents, coins and cases.
const paths = {
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 13h4",
  coin: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 8v8M9 10.5c.8-.8 5.2-.8 6 0M9 13.5c.8.8 5.2.8 6 0",
  favorite:
    "m12 4 2.5 5 5.5.8-4 4 .9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-4L9.5 9 12 4Z",
  create:
    "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM12 8v8M8 12h8",
  draft:
    "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8M8 12h8M8 16h5",
  shield: "M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6zm-3 9 2 2 4-4",
  cases: "M4 6h16v10H9l-5 4V6ZM8 10h8M8 13h5",
  lock: "M7 10h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2ZM8 10V7a4 4 0 0 1 8 0v3M12 14v2",
};
defineProps<{
  to: RouteLocationRaw;
  label: string;
  description?: string;
  icon: keyof typeof paths;
}>();
</script>

<template>
  <RouterLink :to="to" class="member-shortcut">
    <span class="shortcut-icon" :class="'icon-' + icon">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path :d="paths[icon]" />
      </svg>
    </span>
    <span class="shortcut-copy">
      <strong>{{ label }}</strong>
      <small v-if="description">{{ description }}</small>
    </span>
    <slot />
    <svg
      class="shortcut-chevron"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m9 5 7 7-7 7" />
    </svg>
  </RouterLink>
</template>

<style scoped>
#main .member-shortcut {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 64px;
  padding: 10px 14px;
  color: var(--ink);
  text-decoration: none;
}
#main .member-shortcut:hover {
  background: var(--soft);
  text-decoration: none;
}
.member-shortcut:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: -3px;
}
.shortcut-icon {
  display: grid;
  place-items: center;
  width: 35px;
  height: 35px;
  border-radius: 9px;
  background: var(--soft);
  color: var(--brand);
}
.icon-bell {
  background: #e9efff;
  color: #244ca3;
}
.icon-cases {
  background: #f1ebfa;
  color: #5a4394;
}
.icon-coin {
  background: #fff7dd;
  color: #705617;
}
.shortcut-icon,
.shortcut-chevron {
  flex: none;
}
.member-shortcut svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.shortcut-copy {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.shortcut-copy strong,
.shortcut-copy small {
  display: block;
}
.shortcut-copy small {
  color: var(--ink-2);
  font-size: 12px;
}
.member-shortcut .shortcut-chevron {
  width: 14px;
  color: var(--ink-2);
}
</style>
