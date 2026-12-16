// GitHub Pages 静态展示适配：仅响应公开只读的示例数据请求。
// 数据取自 miniprogram/services/demo-data.js（DEMO 标记），不代表真实用户经历。
import type { Article, Catalog, Detail, Page } from "../types";
import data from "./static-demo-data.json";

interface StaticDemoData {
  catalog: Catalog;
  articles: Detail[];
}

const store = data as unknown as StaticDemoData;

function positiveInt(raw: string | null, fallback: number, max: number) {
  if (raw === null || !/^[1-9]\d{0,8}$/.test(raw)) return fallback;
  return Math.min(max, Number(raw));
}

function matchesCategory(
  article: Detail,
  group: keyof Catalog,
  raw: string | null,
) {
  if (raw === null) return true;
  if (!/^[0-9]{1,19}$/.test(raw)) return false;
  const id = Number(raw);
  return article.categories[group].some((item) => item.id === id);
}

function summaryOf(article: Detail): Article {
  return {
    id: article.id,
    title: article.title,
    summary: article.summary,
    categories: article.categories,
    experienceStage: article.experienceStage,
    sourceType: article.sourceType,
    publishedAt: article.publishedAt,
    updatedAt: article.updatedAt,
    counts: article.counts,
  };
}

export function staticDemoLookup(method: string, path: string): unknown {
  if (method !== "GET") return undefined;
  const separator = path.indexOf("?");
  const route = separator === -1 ? path : path.slice(0, separator);
  const query = new URLSearchParams(
    separator === -1 ? "" : path.slice(separator + 1),
  );
  if (route === "/catalog") return store.catalog;
  if (route === "/articles") {
    const keyword = (query.get("keyword") || "").trim().toLowerCase();
    const matched = store.articles.filter((article) => {
      if (
        keyword &&
        !`${article.title}\n${article.summary}`.toLowerCase().includes(keyword)
      )
        return false;
      return (
        matchesCategory(article, "jobs", query.get("jobId")) &&
        matchesCategory(article, "majors", query.get("majorId")) &&
        matchesCategory(article, "companies", query.get("companyId")) &&
        matchesCategory(article, "topics", query.get("topicId"))
      );
    });
    const latest = query.get("sort") === "latest";
    matched.sort((left, right) => {
      if (!latest) {
        const coins =
          right.counts.effectiveCoins - left.counts.effectiveCoins;
        if (coins) return coins;
        const likes =
          right.counts.effectiveLikes - left.counts.effectiveLikes;
        if (likes) return likes;
      }
      const published = right.publishedAt.localeCompare(left.publishedAt);
      return published || right.id - left.id;
    });
    const page = positiveInt(query.get("page"), 1, 1_000_000);
    const size = positiveInt(query.get("size"), 20, 100);
    const start = (page - 1) * size;
    const result: Page<Article> = {
      items: matched.slice(start, start + size).map(summaryOf),
      total: matched.length,
      page,
      size,
    };
    return result;
  }
  const detail = /^\/articles\/([0-9]{1,19})$/.exec(route);
  if (detail)
    return store.articles.find(
      (article) => article.id === Number(detail[1]),
    );
  return undefined;
}