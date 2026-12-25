'use strict';

// Nhận diện link clip YouTube / TikTok, dùng chung cho tiến trình chính, trình duyệt bên phải và giao diện.
const YT = /(^|\.)youtube\.com$/i;
const TT = /(^|\.)tiktok\.com$/i;

function siteOf(href) {
  try {
    const h = new URL(href).hostname;
    if (YT.test(h) || /^youtu\.be$/i.test(h)) return 'youtube';
    if (TT.test(h)) return 'tiktok';
  } catch { }
  return null;
}

// Rút gọn link một clip về dạng chuẩn; không phải clip thì trả về null.
function clipUrl(href, base) {
  let u;
  try { u = new URL(href, base); } catch { return null; }
  const h = u.hostname;
  if (YT.test(h)) {
    const v = u.searchParams.get('v');
    if (u.pathname === '/watch' && v && /^[\w-]{6,}$/.test(v)) return `https://www.youtube.com/watch?v=${v}`;
    const m = /^\/shorts\/([\w-]{6,})/.exec(u.pathname);
    if (m) return `https://www.youtube.com/shorts/${m[1]}`;
  }
  if (/^youtu\.be$/i.test(h)) {
    const m = /^\/([\w-]{6,})/.exec(u.pathname);
    if (m) return `https://www.youtube.com/watch?v=${m[1]}`;
  }
  if (TT.test(h)) {
    const m = /^\/@([^/]+)\/video\/(\d+)/.exec(u.pathname);
    if (m) return `https://www.tiktok.com/@${m[1]}/video/${m[2]}`;
    if (/^(vm|vt)\./i.test(h) && /^\/\w+/.test(u.pathname)) return `https://${h}${u.pathname}`;
  }
  return null;
}

module.exports = { siteOf, clipUrl };
