function email(value) {
  const result = String(value || '').trim().toLowerCase();
  return /^[a-z0-9](?:[a-z0-9._+%\-]{0,62}[a-z0-9])?@(?:stu\.hzcu\.edu\.cn|hzcu\.edu\.cn)$/.test(result) && !result.includes('..') ? result : '';
}
function bytes(value) { return unescape(encodeURIComponent(value)).length; }
function password(value) { try { const n = Array.from(value).length; return n >= 8 && n <= 64 && bytes(value) <= 72; } catch (_) { return false; } }
module.exports = { email, password, bytes };