// Thành phần giao diện dùng chung: tooltip, hộp thoại, thông báo, giao diện sáng / tối.

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ICO = {
  plus: '<svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg class="i" viewBox="0 0 24 24" style="width:14px;height:14px"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  trash: '<svg class="i" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  sun: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg class="i" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  monitor: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  key: '<svg class="i" viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M17 6l2.5 2.5M14.5 8.5 16.5 10.5"/></svg>',
  lock: '<svg class="i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  export: '<svg class="i" viewBox="0 0 24 24"><path d="M12 4v11M7 9l5-5 5 5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/></svg>',
  info: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  edit: '<svg class="i" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
};

/* ---------------- Thông báo ---------------- */

const TOAST_ICO = {
  success: '<path d="m5 12 5 5L20 7"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
  warn: '<path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};
export function toast(msg, opt, label = 'Hoàn tác') {
  let o = {};
  if (typeof opt === 'function') o = { action: opt, label };
  else if (typeof opt === 'string') o = { type: opt };
  else if (opt) o = opt;
  const type = TOAST_ICO[o.type] ? o.type : 'success';
  const t = $('toast');
  t.classList.remove('show', 't-success', 't-error', 't-warn', 't-info');
  t.classList.add('t-' + type);
  t.innerHTML = `<svg class="i t-ico" viewBox="0 0 24 24">${TOAST_ICO[type]}</svg><span>${esc(msg)}</span>${o.action ? `<button>${esc(o.label || label)}</button>` : ''}`;
  if (t.hasAttribute('popover') && t.showPopover) {
    try { t.hidePopover(); } catch { }
    t.showPopover();
    const slot = t.closest('.tb-center');
    if (slot) {
      const place = () => {
        const r = slot.getBoundingClientRect();
        t.style.left = r.left + r.width / 2 + 'px';
        t.style.maxWidth = Math.max(240, r.width - 8) + 'px';
      };
      place();
      if (!slot.__ro) (slot.__ro = new ResizeObserver(() => t.classList.contains('show') && place())).observe(slot);
    }
  }
  void t.offsetWidth;
  t.classList.add('show');
  if (o.action) t.querySelector('button').onclick = () => { t.classList.remove('show'); o.action(); };
  clearTimeout(toast.t);
  toast.t = setTimeout(() => {
    t.classList.remove('show');
    if (t.hasAttribute('popover')) setTimeout(() => { if (!t.classList.contains('show')) try { t.hidePopover(); } catch { } }, 250);
  }, o.action ? 8000 : type === 'error' ? 6000 : 4000);
}

/* ---------------- Hộp thoại xác nhận ---------------- */

export function confirmBox({ title, message, extra = '', ok = 'Đồng ý', danger = false, icon = 'trash' }) {
  return new Promise((resolve) => {
    const d = $('modal');
    $('mIco').innerHTML = ICO[icon] || ICO.info;
    $('mIco').className = 'dlg-ico' + (danger ? ' danger' : '');
    $('mTitle').textContent = title;
    $('mMsg').textContent = message;
    $('mExtra').innerHTML = extra;
    $('mOk').textContent = ok;
    $('mOk').className = 'btn ' + (danger ? 'danger-fill' : 'primary');
    $('mNo').hidden = ok === null;
    const finish = (v) => {
      d.onclose = null;
      if (d.open) d.close();
      resolve(v);
    };
    $('mOk').onclick = () => finish(true);
    $('mNo').onclick = () => finish(false);
    d.onclose = () => finish(false);
    d.showModal();
    (danger ? $('mNo') : $('mOk')).focus();
  });
}

// Đóng hộp thoại khi bấm ra ngoài.
export function closeDialogsOnBackdrop() {
  for (const d of document.querySelectorAll('dialog')) {
    d.addEventListener('mousedown', (e) => {
      if (e.target === d && !d.classList.contains('busy')) d.close();
    });
  }
}

/* ---------------- Tooltip ---------------- */

// Tooltip thay cho tooltip mặc định của Windows.
let tipEl = null, tipTimer = 0;
export function hideTip() {
  clearTimeout(tipTimer);
  tipEl = null;
  const tip = $('tip');
  tip.classList.remove('show');
  if (tip.hasAttribute('popover')) {
    try { tip.hidePopover(); } catch { }
    tip.removeAttribute('popover');
    tip.style.inset = tip.style.margin = tip.style.border = tip.style.overflow = '';
  }
}
function showTip(el) {
  if (!el.isConnected || el !== tipEl) return;
  const tip = $('tip');
  const m = el.dataset.tip.match(/^(.*\S)\s*\(([^()]{1,10})\)$/);
  tip.innerHTML = m ? `${esc(m[1])}<kbd>${esc(m[2])}</kbd>` : esc(el.dataset.tip);
  if (el.closest('dialog') && tip.showPopover) {
    tip.setAttribute('popover', 'manual');
    tip.style.inset = 'auto'; tip.style.margin = '0'; tip.style.border = '0'; tip.style.overflow = 'visible';
    try { tip.showPopover(); } catch { }
  }
  const r = el.getBoundingClientRect();
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let top = r.bottom + 8;
  const above = top + h > innerHeight - 8 || r.top + r.height / 2 > innerHeight * 0.6;
  if (above) top = r.top - h - 8;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  tip.classList.toggle('above', above);
  tip.classList.add('show');
}
export function initTooltips(slowSelector = '.tile, .src') {
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[title], [data-tip]');
    if (el === tipEl) return;
    hideTip();
    if (!el || el.closest('.psv-container')) return;
    if (el.hasAttribute('title')) {
      el.dataset.tip = el.getAttribute('title');
      el.removeAttribute('title');
    }
    if (!el.dataset.tip) return;
    tipEl = el;
    tipTimer = setTimeout(() => showTip(el), el.matches(slowSelector) ? 700 : 350);
  });
  document.documentElement.addEventListener('mouseleave', hideTip);
  addEventListener('mousedown', hideTip, true);
  addEventListener('wheel', hideTip, { capture: true, passive: true });
  addEventListener('keydown', hideTip, true);
  addEventListener('blur', hideTip);
}

/* ---------------- Sáng / tối ---------------- */

export const THEMES = { system: ['Theo Windows', ICO.monitor], light: ['Sáng', ICO.sun], dark: ['Tối', ICO.moon] };
export function themeButton(btn, getTheme, saveTheme) {
  const paint = () => {
    const t = THEMES[getTheme()] ? getTheme() : 'system';
    btn.innerHTML = THEMES[t][1];
    btn.dataset.tip = `Giao diện: ${THEMES[t][0]}`;
  };
  btn.onclick = () => {
    const order = Object.keys(THEMES);
    const next = order[(order.indexOf(getTheme()) + 1) % order.length];
    saveTheme(next);
    paint();
    toast(`Giao diện: ${THEMES[next][0]}`);
  };
  paint();
}

/* ---------------- Định dạng ---------------- */

export function mb(bytes) {
  if (!bytes) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
export const dateVN = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
