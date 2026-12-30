<script setup lang="ts">
import { computed, ref } from "vue";

const props = defineProps<{
  id: string;
  label: string;
  choices: { id: number; name: string }[];
  selected: number[];
  value: string;
  busy?: boolean;
  error?: string;
  invalid?: boolean;
  required: boolean;
}>();
const emit = defineEmits<{
  input: [value: string];
  add: [name: string];
  remove: [id: number];
}>();
const expanded = ref(false);
const input = ref<HTMLInputElement>();
let composing = false;
const query = computed(() => props.value.trim().toLocaleLowerCase());
const chosen = computed(() =>
  props.selected.map(
    (id) =>
      props.choices.find((tag) => tag.id === id) ?? {
        id,
        name: "已停用标签 " + id,
      },
  ),
);
const available = computed(() =>
  props.choices.filter((tag) => !props.selected.includes(tag.id)),
);
const matches = computed(() =>
  available.value.filter((tag) =>
    tag.name.toLocaleLowerCase().includes(query.value),
  ),
);
const exact = computed(() =>
  props.choices.some((tag) => tag.name.toLocaleLowerCase() === query.value),
);
const shown = computed(() =>
  expanded.value ? matches.value : matches.value.slice(0, 4),
);
function edit(value: string) {
  expanded.value = false;
  emit("input", value);
}
function submit(name: string) {
  const cleaned = name.trim();
  if (!cleaned || props.busy) return;
  expanded.value = false;
  emit("add", cleaned);
  input.value?.focus();
}
function remove(id: number) {
  if (props.busy) return;
  emit("remove", id);
  input.value?.focus();
}
function acceptInput(value: string) {
  if (!composing) {
    const split = value.match(/^([^,，、]+)[,，、]$/);
    if (split) {
      const token = split[1].trim();
      edit(token);
      if (token) submit(token);
      return;
    }
  }
  edit(value);
}
function update(event: Event) {
  if (props.busy) return;
  const target = event.target as HTMLInputElement;
  if (composing || (event as InputEvent).isComposing) {
    edit(target.value);
    return;
  }
  acceptInput(target.value);
}
function compositionStart() {
  composing = true;
}
function compositionEnd(event: CompositionEvent) {
  composing = false;
  acceptInput((event.target as HTMLInputElement).value);
}
function keydown(event: KeyboardEvent) {
  if (
    props.busy ||
    composing ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return;
  if (["Enter", ",", "，", "、"].includes(event.key)) {
    event.preventDefault();
    if (!event.repeat && query.value) submit(props.value);
  } else if (
    event.key === "Backspace" &&
    !props.value &&
    !event.repeat &&
    props.selected.length
  ) {
    event.preventDefault();
    remove(props.selected[props.selected.length - 1]);
  }
}
</script>

<template>
  <div class="tag-editor" role="group" :aria-label="label" :aria-busy="!!busy">
    <div
      class="entry"
      :class="{ problem: invalid || error }"
      @click="input?.focus()"
    >
      <button
        v-for="tag in chosen"
        :key="tag.id"
        type="button"
        class="chip"
        :disabled="busy"
        :aria-label="'移除' + label + '标签 ' + tag.name"
        @click.stop="remove(tag.id)"
      >
        <span>{{ tag.name }}</span>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M4 4l8 8M12 4l-8 8"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
          />
        </svg>
      </button>
      <input
        ref="input"
        :id="id"
        :value="value"
        :readonly="busy"
        :aria-label="label"
        :aria-required="required && !selected.length"
        :aria-invalid="!!(invalid || error)"
        :aria-describedby="error ? id + '-error' : undefined"
        :placeholder="selected.length ? '继续添加标签' : '输入标签，按回车添加'"
        autocomplete="off"
        enterkeyhint="done"
        @input="update"
        @keydown="keydown"
        @compositionstart="compositionStart"
        @compositionend="compositionEnd"
      />
      <button
        v-if="query || busy"
        class="add"
        type="button"
        :disabled="busy"
        :aria-label="'添加' + label + '标签'"
        @click.stop="submit(value)"
      >
        {{ busy ? "添加中…" : exact ? "＋ 添加" : "＋ 创建" }}
      </button>
    </div>
    <p v-if="error" :id="id + '-error'" role="alert" class="field-error">
      {{ error }}
    </p>
    <div
      v-if="matches.length || query"
      class="suggestions"
      :class="{ expanded }"
    >
      <template v-if="matches.length">
        <span>{{ query ? "匹配" : "推荐" }}</span>
        <button
          v-for="tag in shown"
          :key="tag.id"
          type="button"
          class="suggestion"
          :disabled="busy"
          @click="submit(tag.name)"
        >
          {{ tag.name }}
        </button>
        <button
          v-if="matches.length > 4"
          type="button"
          class="more"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          {{ expanded ? "收起" : `展开全部（${matches.length}）` }}
        </button>
      </template>
      <span v-if="query && exact && !matches.length" class="note">
        该标签已在当前文章中
      </span>
    </div>
  </div>
</template>

<style scoped>
#main .tag-editor {
  min-width: 0;
  max-width: 640px;
  font-size: 14px;
  line-height: 1.5;
}
#main .entry,
#main .suggestions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#main .entry {
  min-height: 46px;
  padding: 6px 8px;
  background: #fff;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  cursor: text;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}
#main .entry:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px rgba(14, 115, 85, 0.12);
}
#main .entry.problem {
  border-color: #b74936;
}
#main .entry input {
  flex: 1 1 140px;
  width: 0;
  min-width: min(100%, 112px);
  height: 32px;
  min-height: 0;
  padding: 0 4px;
  border: 0;
  outline: none;
  background: transparent;
  box-shadow: none;
  color: var(--ink);
  font-size: 14px;
}
#main .tag-editor button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  max-width: 100%;
  min-height: 30px;
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  box-shadow: none;
  color: var(--brand);
  font: inherit;
  line-height: 1.4;
  white-space: normal;
  overflow-wrap: anywhere;
  cursor: pointer;
}
#main .tag-editor button:disabled {
  opacity: 0.55;
  cursor: default;
}
#main .tag-editor .chip {
  background: var(--soft);
  color: var(--brand);
  font-weight: 600;
}
#main .tag-editor .chip:hover:not(:disabled) {
  background: #d2eee5;
}
#main .chip svg {
  flex: none;
  opacity: 0.72;
}
#main .chip:hover svg {
  opacity: 1;
}
#main .tag-editor .add {
  margin-left: auto;
  background: var(--brand);
  color: #fff;
  font-weight: 600;
}
#main .tag-editor .add:hover:not(:disabled) {
  filter: brightness(0.94);
  color: #fff;
}
#main .suggestions {
  margin-top: 8px;
  color: #64756e;
  font-size: 13px;
}
#main .suggestions > span {
  margin-right: 2px;
}
#main .suggestions.expanded {
  align-content: flex-start;
  max-height: 172px;
  padding: 2px 4px 2px 0;
  overflow-y: auto;
}
#main .tag-editor .suggestion {
  min-height: 28px;
  padding: 3px 10px;
  background: #f3f6f5;
  color: #364c43;
  font-size: 13px;
}
#main .tag-editor .suggestion:hover:not(:disabled) {
  background: var(--soft);
  color: var(--brand);
}
#main .tag-editor .more {
  min-height: 28px;
  padding: 3px 4px;
  font-size: 13px;
}
#main .tag-editor .note {
  color: var(--ink-2);
  font-size: 13px;
}
#main .tag-editor button:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
#main .tag-editor .field-error {
  margin: 6px 0 0;
  color: #a43525;
}
@media (max-width: 640px) {
  #main .tag-editor button {
    min-height: 36px;
  }
  #main .entry input {
    font-size: 16px;
  }
}
</style>
