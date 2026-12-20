// Only reader lists are allowed as destinations from untrusted URL parameters.
export function readerOrigin(raw: unknown) {
  if (typeof raw !== "string" || /[\\#\x00-\x1f]/.test(raw)) return "/";
  return /^\/(?:home|discover|favorites|authors\/\d+)?(?:\?[^#]*)?$/.test(raw)
    ? raw
    : "/";
}
export function originLabel(path: string) {
  if (path === "/home") return "返回首页";
  if (path.startsWith("/favorites")) return "返回收藏";
  if (path.startsWith("/authors/")) return "返回作者主页";
  return path === "/" || path === "/discover" ? "返回发现" : "返回筛选结果";
}
let lastCard: { list: string; id: number; top: number } | undefined;
export function rememberCard(list: string, id: number) {
  const card = document.getElementById("experience-" + id);
  if (card) lastCard = { list, id, top: card.getBoundingClientRect().top };
}
export function restoreCard(list: string) {
  if (lastCard?.list !== list) return;
  const saved = lastCard;
  lastCard = undefined;
  const card = document.getElementById("experience-" + saved.id);
  if (card) {
    window.scrollBy(0, card.getBoundingClientRect().top - saved.top);
    card.querySelector("a")?.focus({ preventScroll: true });
  }
}
export function readSize(value: string | null) {
  const n = Number(value);
  return [16, 18, 20, 22].includes(n) ? n : 18;
}
