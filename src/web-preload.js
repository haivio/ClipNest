'use strict';

// Nút "+ Thêm" trên từng clip trong trình duyệt YouTube / TikTok bên phải.
const { ipcRenderer } = require('electron');
const { clipUrl } = require('./clip-url.js');

let added = new Set();
ipcRenderer.on('added', (_, urls) => { added = new Set(urls || []); if (cur) paint(); });

let host = null, btn = null, cur = null, hideT = 0;

function ensure() {
  if (host && host.isConnected) return;
  host = document.createElement('div');
  host.setAttribute('data-clipnest', '');
  host.style.cssText = 'position:fixed;z-index:2147483647;left:0;top:0;display:none;';
  const sh = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px;
      border-radius: 8px; background: #cf4a0a; color: #fff; font: 600 13px/1 "Segoe UI", system-ui, sans-serif; cursor: pointer;
      box-shadow: 0 4px 14px rgba(0,0,0,.35); white-space: nowrap; }
    button:hover { background: #b43a08; }
    button.on { background: #16a34a; }
    svg { width: 16px; height: 16px; stroke: currentColor; fill: none; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }`;
  btn = document.createElement('button');
  btn.type = 'button';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  btn.__path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.appendChild(btn.__path);
  btn.__label = document.createElement('span');
  btn.append(svg, btn.__label);
  sh.append(style, btn);
  btn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!cur) return;
    ipcRenderer.send('web:add', { url: cur.url, title: cur.title });
  }, true);
  host.addEventListener('mouseenter', () => clearTimeout(hideT));
  host.addEventListener('mouseleave', () => hideSoon());
  (document.body || document.documentElement).appendChild(host);
}

function paint() {
  const on = added.has(cur.url);
  btn.className = on ? 'on' : '';
  btn.__path.setAttribute('d', on ? 'm5 12 5 5L20 7' : 'M12 5v14M5 12h14');
  btn.__label.textContent = on ? 'Đã thêm' : 'Thêm';
}

// Lấy tên clip.
function titleOf(a) {
  const t = a.getAttribute('title') || a.getAttribute('aria-label') || '';
  if (t.trim()) return t.trim();
  let p = a;
  for (let i = 0; i < 6 && p; i++, p = p.parentElement) {
    const el = p.querySelector('#video-title, [title], h3, [data-e2e*="desc"]');
    const s = el && (el.getAttribute('title') || el.textContent || '').trim();
    if (s) return s.replace(/\s+/g, ' ').slice(0, 200);
  }
  return (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 200);
}

function rectOf(a) {
  let r = a.getBoundingClientRect();
  if ((!r.width || !r.height) && a.firstElementChild) r = a.firstElementChild.getBoundingClientRect();
  return r;
}

function show(a, url) {
  ensure();
  clearTimeout(hideT);
  cur = { a, url, title: titleOf(a) };
  paint();
  const r = rectOf(a);
  host.style.left = Math.max(4, Math.min(innerWidth - 110, r.left + 8)) + 'px';
  host.style.top = Math.max(4, Math.min(innerHeight - 40, r.top + 8)) + 'px';
  host.style.display = 'block';
}
function hideSoon() {
  clearTimeout(hideT);
  hideT = setTimeout(() => { if (host) host.style.display = 'none'; cur = null; }, 250);
}

// Tìm link clip chứa phần tử đang rê chuột.
function findClip(target) {
  const a = target.closest && target.closest('a[href]');
  if (a) { const u = clipUrl(a.href, location.href); if (u) return [a, u]; }
  if (/tiktok\.com$/i.test(location.hostname) && target.closest) {
    const box = target.closest('article, [data-e2e="recommend-list-item-container"]');
    const l = box && [...box.querySelectorAll('a[href*="/video/"]')].map((x) => [x, clipUrl(x.href, location.href)]).find((x) => x[1]);
    if (l) return [box, l[1]];
  }
  return null;
}

document.addEventListener('mouseover', (e) => {
  if (host && e.composedPath().includes(host)) return;
  const f = findClip(e.target);
  if (f) {
    if (!cur || cur.a !== f[0]) show(f[0], f[1]); else clearTimeout(hideT);
  } else if (cur) hideSoon();
}, true);
addEventListener('scroll', () => { if (cur && host) { const r = rectOf(cur.a); host.style.top = Math.max(4, r.top + 8) + 'px'; host.style.left = Math.max(4, r.left + 8) + 'px'; } }, true);
