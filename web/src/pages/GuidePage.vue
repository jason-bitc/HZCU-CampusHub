<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useRoute } from "vue-router";
import ActionIcon from "../components/ActionIcon.vue";

interface Entry {
  q: string;
  a: string;
}
interface Chapter {
  id: string;
  title: string;
  icon: "user" | "search" | "favorite" | "write" | "lock";
  items: Entry[];
  action?: { to: string; label: string };
}

const chapters: Chapter[] = [
  {
    id: "login",
    title: "注册与登录",
    icon: "user",
    items: [
      {
        q: "怎么注册城院帮账号？",
        a: "在登录页选择注册，填写校园邮箱（学生 @stu.hzcu.edu.cn，教师 @hzcu.edu.cn）并获取邮箱验证码，填入邮件里的 6 位数字后设置 8–64 个字符的密码即可。",
      },
      {
        q: "收不到验证码怎么办？",
        a: "先确认邮箱后缀没有写错，再翻一下垃圾邮件。验证码有有效期，页面会显示到期时间；过期或误删后等倒计时结束重新获取，并使用最新邮件里的验证码。",
      },
      {
        q: "忘记密码怎么办？",
        a: "在登录页选择“忘记密码？”，用同一个校园邮箱获取验证码后重设密码。",
      },
      {
        q: "不登录能看文章吗？",
        a: "可以。公开经验不登录也能免费读完；收藏、点赞和投币需要登录，评论与回复还需要完成校园邮箱验证。",
      },
    ],
    action: { to: "/account", label: "前往登录或注册" },
  },
  {
    id: "read",
    title: "查找与阅读",
    icon: "search",
    items: [
      {
        q: "怎么找到想看的经验？",
        a: "在发现页输入关键词搜索标题和摘要，或按岗位、专业、公司和主题组合筛选；首页的岗位入口可以直接进入对应筛选。",
      },
      {
        q: "阅读页有哪些工具？",
        a: "右上角可以打开目录跳到指定小节，A− 与 A＋ 调整字号，旁边的进度显示已读比例；键盘按 J、K 可以跳到下一节和上一节。",
      },
      {
        q: "字号和阅读主题会保留吗？",
        a: "会。字号和阅读主题保存在本机浏览器里，下次打开文章时继续使用，也可以随时切回标准。",
      },
      {
        q: "手机上怎么读更舒服？",
        a: "手机浏览器打开同一网址即可。目录收在右上角，底部是互动栏；离开文章时会记录阅读位置，下次打开可以一键继续。",
      },
    ],
    action: { to: "/discover", label: "去发现页" },
  },
  {
    id: "interact",
    title: "收藏与互动",
    icon: "favorite",
    items: [
      {
        q: "收藏的文章在哪里看？",
        a: "文章底部的互动栏点收藏，之后在收藏页按时间查看；暂时不可读的文章会单独标注，并可以一键移除。",
      },
      {
        q: "点赞、投币和评论有什么用？",
        a: "它们是读者对作者的认可。登录后可以点赞、收藏和投币；查看评论与回复需要登录并完成校园邮箱验证。",
      },
      {
        q: "为什么我发不了评论？",
        a: "未登录或账号受限时会提示原因。登录后仍无法评论，可在个人中心查看认证状态与申诉入口。",
      },
    ],
    action: { to: "/favorites", label: "查看我的收藏" },
  },
  {
    id: "write",
    title: "创作与发布",
    icon: "write",
    items: [
      {
        q: "怎么写一篇经验？",
        a: "登录后进入创作区，点“写一篇经验”创建草稿。标题、摘要、正文、分类和来源说明都可以随时修改并保存。",
      },
      {
        q: "发布前需要注意什么？",
        a: "先在预览里确认排版，再核对来源说明。经验来自本人经历或公开资料时如实填写，不写未核实的数字和承诺。",
      },
      {
        q: "发布受限怎么办？",
        a: "账号认证或行为受限时会提示原因。此时仍可保存草稿，并从创作区或个人中心进入申诉入口。",
      },
    ],
    action: { to: "/workspace", label: "进入创作区" },
  },
  {
    id: "account",
    title: "账号与安全",
    icon: "lock",
    items: [
      {
        q: "校园认证是什么？",
        a: "注册时用校园邮箱验证码完成验证，就获得校园认证。认证状态可以在个人中心的校园认证页查看。",
      },
      {
        q: "认证被撤销了怎么办？",
        a: "认证页会显示撤销理由。可以用原校园邮箱重新认证，或按页面提示提交申诉等待复核。",
      },
      {
        q: "怎么保护自己的账号？",
        a: "密码单独设置，不要与邮箱密码相同；在公共电脑上用完记得退出登录。",
      },
    ],
    action: { to: "/me", label: "打开个人中心" },
  },
];

const route = useRoute();
const keyword = ref("");
const current = ref(chapters[0].id);
const normalized = computed(() => keyword.value.trim().toLowerCase());
const visible = computed(() =>
  chapters
    .map((chapter) => {
      const key = normalized.value;
      if (!key) return { ...chapter, items: chapter.items };
      const titleHit = chapter.title.toLowerCase().includes(key);
      return {
        ...chapter,
        items: titleHit
          ? chapter.items
          : chapter.items.filter((item) =>
              `${item.q} ${item.a}`.toLowerCase().includes(key),
            ),
      };
    })
    .filter((chapter) => chapter.items.length > 0),
);

function jump(id: string) {
  if (!chapters.some((chapter) => chapter.id === id)) return;
  keyword.value = "";
  current.value = id;
  const behavior: ScrollBehavior = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches
    ? "auto"
    : "smooth";
  void nextTick(() => {
    document
      .getElementById(id)
      ?.scrollIntoView({ block: "start", behavior });
  });
}

watch(
  () => route.query.chapter,
  (value) => {
    if (typeof value === "string") jump(value);
  },
  { immediate: true },
);
</script>
<template>
  <div class="guide-hub">
    <div class="flow-title">
      <h1>使用指南</h1>
      <RouterLink to="/discover"
        >去发现页 <ActionIcon name="arrow-right"
      /></RouterLink>
    </div>
    <p class="guide-lead">
      按章节查看常见问题，也可以直接搜索关键词，例如“验证码”。
    </p>
    <input
      v-model="keyword"
      type="search"
      maxlength="60"
      placeholder="搜索问题，例如：验证码"
      aria-label="搜索使用指南"
    />
    <div class="guide-layout">
      <nav aria-label="指南章节">
        <RouterLink
          v-for="chapter in chapters"
          :key="chapter.id"
          :to="{ path: '/guide', query: { chapter: chapter.id } }"
          :class="{ chosen: chapter.id === current }"
          :aria-current="chapter.id === current ? 'true' : undefined"
          @click="jump(chapter.id)"
        >
          <ActionIcon :name="chapter.icon" />
          <span>{{ chapter.title }}</span>
          <small>{{ chapter.items.length }} 问</small>
        </RouterLink>
      </nav>
      <div>
        <section
          v-for="chapter in visible"
          :id="chapter.id"
          :key="chapter.id"
          class="guide-chapter"
        >
          <h2>{{ chapter.title }}</h2>
          <details
            v-for="item in chapter.items"
            :key="item.q"
            :open="normalized ? true : undefined"
          >
            <summary>{{ item.q }}</summary>
            <p>{{ item.a }}</p>
          </details>
          <RouterLink
            v-if="chapter.action"
            class="button"
            :to="chapter.action.to"
            >{{ chapter.action.label }}</RouterLink
          >
        </section>
        <p v-if="!visible.length" class="hint" role="status">
          没有匹配的问题，换一个关键词试试。
        </p>
      </div>
    </div>
  </div>
</template>
