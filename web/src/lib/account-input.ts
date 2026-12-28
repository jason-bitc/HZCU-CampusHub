const campusEmail =
  /^[a-z0-9](?:[a-z0-9._+%\-]{0,62}[a-z0-9])?@(?:stu\.hzcu\.edu\.cn|hzcu\.edu\.cn)$/;

export function normalizeCampusEmail(value: string) {
  const normalized = value.trim().toLowerCase();
  return campusEmail.test(normalized) && !normalized.includes("..")
    ? normalized
    : "";
}

export function newPasswordError(password: string) {
  const characters = [...password];
  if (characters.length < 8) return "请设置至少 8 个字符的密码。";
  if (characters.length > 64 || new TextEncoder().encode(password).length > 72)
    return "密码太长，请缩短后重试。部分字符占用的空间较多。";
  if (characters.some((c) => /^[\uD800-\uDFFF]$/u.test(c)))
    return "密码中含有无法识别的字符，请修改后重试。";
  return "";
}

const accountTargets =
  /^\/(?:articles\/[0-9]+|authors\/[0-9]+|editor\/[0-9]+|workspace|discover|guide|favorites|me(?:\/(?:profile|wallet|notifications|certification|appeals(?:\/[0-9]+)?|cases(?:\/(?:new|[0-9]+))?))?)?$/;

export function accountTarget(raw: unknown) {
  if (typeof raw !== "string" || /[\\\x00-\x1F\x7F]/.test(raw)) return "/";
  const path = raw.split(/[?#]/, 1)[0];
  return accountTargets.test(path) ? raw : "/";
}
