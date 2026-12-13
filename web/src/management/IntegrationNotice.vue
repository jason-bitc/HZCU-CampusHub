<script setup lang="ts">
defineProps<{ feature: string; preview?: boolean }>();
</script>
<template>
  <p v-if="!preview" class="console-integration" role="status">
    {{ feature }}暂不可用，请稍后重试。
  </p>
</template>
