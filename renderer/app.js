// Giao diện ClipNest: danh sách tải bên trái, trình duyệt YouTube / TikTok bên phải.
import Choices from 'choices.js';
import { $, esc, ICO, toast, confirmBox, closeDialogsOnBackdrop, initTooltips, themeButton } from '../shared/ui/ui.js';
import { siteOf, clipUrl } from '../src/clip-url.js';

const cn = window.cn;
const SV = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
const IC = {
  video: SV('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>'),
  audio: SV('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  down: SV('<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>'),
  play: SV('<path d="M7 4v16l13-8z"/>'),
  folder: SV('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  folderOpen: SV('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"/><path d="M3 19 5.5 11h16L19 19z"/>'),
  stop: SV('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  retry: SV('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  list: SV('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
};
const SITE_NAME = { youtube: 'YouTube', tiktok: 'TikTok' };
const ONLY = 'Chỉ tải được link YouTube, TikTok';
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
const fmtDur = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? `${h}:${String(m).padStart(2, '0')}` : m) + ':' + String(x).padStart(2, '0'); };
const fmtSize = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : (b / 1048576).toFixed(1) + ' MB');

let st = null;
let mode = 'video', quality = '1080', abr = '320';
const items = [];
const MAX_RUN = 2, MAX_INFO = 2;

/* ---------------- Khởi động ---------------- */

async function init() {
  st = await cn.state();
  mode = st.prefs.mode || 'video';
  quality = 'best';
  abr = '320';
  initTooltips('.row');
  closeDialogsOnBackdrop();
  themeButton($('themeBtn'), () => st.prefs.theme, (t) => { st.prefs.theme = t; cn.setPrefs({ theme: t }); });
  for (const it of st.items) items.push({ ...it, pct: it.state === 'done' ? 100 : 0 });
  cn.on('menu:update', updateYtdlp);
  cn.on('dl:progress', onProgress);
  cn.on('clipboard:url', (u) => { if (!$('url').value.trim() && u !== lastPasted && !items.some((x) => x.url === (clipUrl(u) || u))) { $('url').value = u; lastPasted = u; toast('Đã dán link từ bộ nhớ tạm, nhấn Enter để thêm', 'info'); } });
  cn.on('web:state', onWebState);
  cn.on('web:add', (o) => addClip(o.url, o.title, true));
  paintDirs();
  initOptions();
  paintRows();
  initWeb();
  $('stRight').innerHTML = '<span><kbd>Enter</kbd> thêm link</span><span>Rê chuột lên clip bên phải rồi bấm <b>Thêm</b></span>';
  cn.ytdlpVersion().then(() => { $('stLeft').textContent = ''; }).catch(() => { $('stLeft').textContent = 'Không chạy được bộ tải video'; });
  for (const it of items) if (!it.ready && (it.state === 'new' || it.state === 'err')) { it.state = 'new'; it.error = null; fetchInfoFor(it); }
  $('url').focus();
}

/* ---------------- Nơi lưu ---------------- */

function paintDirs() {
  for (const site of ['youtube', 'tiktok']) {
    const d = st.prefs.dirs[site] || '';
    const b = document.querySelector(`.dir-btn[data-site="${site}"]`);
    b.innerHTML = `${IC.folder}<span>${esc(d)}</span>`;
    b.title = `${d} - bấm để đổi`;
    b.removeAttribute('data-tip');
  }
  document.querySelectorAll('[data-open]').forEach((b) => { b.innerHTML = IC.folderOpen; });
}
document.querySelectorAll('.dir-btn').forEach((b) => {
  b.onclick = async () => {
    const d = await cn.pickDir(b.dataset.site).catch((e) => { toast(e.message, 'error'); return null; });
    if (d) { st.prefs.dirs[b.dataset.site] = d; paintDirs(); toast(`Đã đổi thư mục lưu ${SITE_NAME[b.dataset.site]}`); }
  };
});
document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => cn.openDir(b.dataset.open); });

/* ---------------- Định dạng, chất lượng ---------------- */

let fmtChoices = null, qChoices = null;
const QLABEL = { best: 'Tốt nhất', 2160: '2160p (4K)', 1440: '1440p (2K)', 1080: '1080p (Full HD)', 720: '720p', 480: '480p', 360: '360p' };
function qList() {
  if (mode === 'audio') return ['320', '128'];
  return ['best', ...st.heights.map(String)];
}
const qValue = () => (mode === 'audio' ? abr : quality);
const chOpts = { allowHTML: false, searchEnabled: true, itemSelectText: '', shouldSort: false, position: 'top', searchPlaceholderValue: 'Tìm…', noResultsText: 'Không có mục nào khớp' };

function initOptions() {
  $('fmtSel').value = mode;
  fmtChoices = new Choices($('fmtSel'), chOpts);
  $('fmtSel').addEventListener('change', (e) => { mode = e.target.value; cn.setPrefs({ mode }); paintOptions(); });
  paintOptions();
}
function paintOptions() {
  if (!st) return;
  const eff = qValue();
  const choices = qList().map((v) => {
    const label = mode === 'audio' ? `MP3 ${v} kbps` : QLABEL[v] || v + 'p';
    return { value: v, label, selected: v === eff };
  });
  if (qChoices) qChoices.destroy();
  $('qSel').innerHTML = '';
  qChoices = new Choices($('qSel'), { ...chOpts, choices });
  $('qSel').onchange = (e) => {
    const v = e.target.value;
    if (mode === 'audio') abr = v; else quality = v;
    cn.setPrefs(mode === 'audio' ? { abr } : { quality });
  };
}

/* ---------------- Thêm vào danh sách ---------------- */

let lastPasted = '';
function addClip(raw, title = '', fromWeb = false) {
  const url0 = String(raw || '').trim();
  if (!url0) { toast('Dán link YouTube hoặc TikTok vào ô trên', 'info'); $('url').focus(); return null; }
  if (!/^https?:\/\/\S+$/.test(url0)) { toast('Link phải bắt đầu bằng http:// hoặc https://', 'error'); return null; }
  const site = siteOf(url0);
  if (!site) { toast(ONLY, 'error'); return null; }
  const url = clipUrl(url0) || url0;
  const dup = items.find((x) => x.url === url && x.state !== 'done');
  if (dup) { toast('Clip này đã có trong danh sách', 'info'); flash(dup); return dup; }
  const it = { id: newId(), url, site, title: title || '', thumbnail: ytThumb(url), uploader: '', duration: 0, ready: false, state: 'new', pct: 0 };
  items.unshift(it);
  paintRows();
  save();
  fetchInfoFor(it);
  toast(fromWeb ? `Đã thêm vào danh sách (${items.filter((x) => x.state === 'new').length} chờ tải)` : 'Đã thêm vào danh sách');
  return it;
}
const ytThumb = (url) => { const m = /(?:v=|shorts\/)([\w-]{6,})/.exec(url); return siteOf(url) === 'youtube' && m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : ''; };
function flash(it) { const el = document.querySelector(`.row[data-id="${it.id}"]`); if (el) { el.scrollIntoView({ block: 'nearest' }); el.animate([{ borderColor: 'var(--accent)' }, { borderColor: 'var(--line)' }], 900); } }

$('addBtn').onclick = () => { if (addClip($('url').value)) $('url').value = ''; };
$('url').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('addBtn').click(); } };
$('pasteBtn').onclick = async () => {
  const t = (await cn.readClipboard()).trim();
  if (!t) return toast('Bộ nhớ tạm trống', 'info');
  $('url').value = t;
  $('addBtn').click();
};

// Lấy thông tin (tên, ảnh, thời lượng) từng mục, tối đa 2 mục cùng lúc
const infoQ = [];
let infoRun = 0;
function fetchInfoFor(it) { it.loading = true; infoQ.push(it); paintRow(it); pumpInfo(); }
function pumpInfo() {
  while (infoRun < MAX_INFO && infoQ.length) {
    const it = infoQ.shift();
    if (!items.includes(it)) continue;
    infoRun++;
    cn.info(it.url).then((r) => {
      if (r.kind === 'playlist') return openPlaylist(r, it);
      Object.assign(it, { title: r.title || it.title, thumbnail: r.thumbnail || it.thumbnail, uploader: r.uploader, duration: r.duration, ready: true, error: null });
      if (r.url && clipUrl(r.url) && siteOf(r.url) === it.site) it.url = clipUrl(r.url);
      if (!r.hasVideo && it.site === 'tiktok' && it.state === 'new') { it.state = 'err'; it.error = 'Bài này không có video (có thể là bài ảnh)'; }
    }).catch((err) => {
      if (it.state === 'new') { it.state = 'err'; it.error = err.message; }
    }).finally(() => {
      it.loading = false;
      infoRun--;
      paintRow(it);
      save();
      pumpInfo();
    });
  }
}

// Mở hộp chọn video cần thêm từ danh sách phát.
function openPlaylist(pl, placeholder) {
  const i = items.indexOf(placeholder);
  if (i >= 0) items.splice(i, 1);
  paintRows();
  const d = $('plDlg');
  $('plHead').innerHTML = `${pl.thumbnail ? `<img src="${esc(pl.thumbnail)}" alt="">` : `<span class="noimg">${IC.list}</span>`}
    <div class="pl-meta"><small>Danh sách phát · ${pl.entries.length} video</small><b>${esc(pl.title)}</b><span>${esc(pl.uploader)}</span></div>`;
  $('plList').innerHTML = pl.entries.map((e, k) => `<label class="pl-row"><input type="checkbox" data-i="${k}" checked><span class="n">${k + 1}</span><span class="t">${esc(e.title)}</span><span class="d">${e.duration ? fmtDur(e.duration) : ''}</span></label>`).join('');
  const count = () => { $('plOk').textContent = `Thêm ${d.querySelectorAll('#plList input:checked').length} video`; };
  $('plAll').checked = true;
  $('plAll').onchange = (e) => { d.querySelectorAll('#plList input').forEach((c) => { c.checked = e.target.checked; }); count(); };
  $('plList').onchange = count;
  count();
  $('plNo').onclick = () => d.close();
  $('plOk').onclick = () => {
    const picked = [...d.querySelectorAll('#plList input:checked')].map((c) => pl.entries[+c.dataset.i]);
    if (!picked.length) return toast('Chưa chọn video nào', 'info');
    let n = 0;
    for (const e of picked.reverse()) {
      const url = clipUrl(e.url) || e.url;
      if (!siteOf(url) || items.some((x) => x.url === url && x.state !== 'done')) continue;
      items.unshift({ id: newId(), url, site: siteOf(url), title: e.title, thumbnail: e.thumbnail || ytThumb(url), uploader: e.uploader || pl.uploader, duration: e.duration, ready: true, state: 'new', pct: 0 });
      n++;
    }
    d.close();
    paintRows();
    save();
    toast(`Đã thêm ${n} video vào danh sách`);
  };
  d.showModal();
}

/* ---------------- Tải ---------------- */

// Mục đã tải được chưa.
const canDl = (x) => x.ready || clipUrl(x.url) === x.url;
const pending = () => items.filter((x) => ['new', 'err', 'stop'].includes(x.state) && canDl(x));
const active = () => items.filter((x) => x.state === 'run' || x.state === 'wait');
function queue(list) {
  if (!list.length) return toast('Không có mục nào chờ tải', 'info');
  const take = list;
  const o = { mode, quality, abr };
  for (const it of take) Object.assign(it, { state: 'wait', pct: 0, error: null, post: false, opt: o });
  paintRows();
  pump();
  toast(take.length > 1 ? `Bắt đầu tải ${take.length} mục` : 'Bắt đầu tải');
}
$('dlAll').onclick = () => queue(pending().reverse());

function pump() {
  while (items.filter((j) => j.state === 'run').length < MAX_RUN) {
    const j = [...items].reverse().find((x) => x.state === 'wait');
    if (!j) break;
    run(j);
  }
}

async function run(j) {
  j.state = 'run'; j.pct = 0; j.error = null; j.post = false; j.convert = false;
  paintRow(j);
  try {
    const r = await cn.download({ id: j.id, url: j.url, title: j.title, ...j.opt });
    Object.assign(j, { state: 'done', pct: 100, file: r.file, size: r.size, quality: r.quality, mode: j.opt.mode, format: r.format, vcodec: r.vcodec, at: r.at });
  } catch (err) {
    j.state = err.message === 'Đã dừng' ? 'stop' : 'err';
    j.error = err.message;
  }
  paintRow(j);
  save();
  pump();
}

function onProgress(p) {
  const j = items.find((x) => x.id === p.id);
  if (!j) return;
  if (p.post) { j.post = true; if (p.convert) j.convert = true; } else {
    const two = j.site === 'youtube' && j.opt && j.opt.mode === 'video';
    j.pct = two ? Math.min(99, (p.phase ? 85 : 0) + p.pct * (p.phase ? 0.15 : 0.85)) : p.pct;
    j.speed = p.speed; j.eta = p.eta;
  }
  paintRow(j);
}

/* ---------------- Danh sách ---------------- */

function rowSub(j) {
  const ok = (s) => s && !/Unknown|N\/A/.test(s);
  if (j.loading) return '<i class="spin"></i>Đang lấy thông tin…';
  if (j.state === 'wait') return 'Đang chờ…';
  if (j.state === 'run') return j.convert ? 'Đang chuyển sang MP4 xem được mọi nơi…' : j.post ? 'Đang ghép, chuyển đổi…' : `Đang tải ${Math.floor(j.pct)}%${ok(j.speed) ? ' · ' + j.speed : ''}${ok(j.eta) ? ' · còn ' + j.eta : ''}`;
  if (j.state === 'done') return `${j.mode === 'audio' ? 'MP3 ' : 'MP4 '}${esc(j.quality || '')}${j.size ? ' · ' + fmtSize(j.size) : ''}`;
  if (j.state === 'stop') return 'Đã dừng';
  if (j.state === 'err') return `<span class="err">${esc(j.error || 'Lỗi')}</span>`;
  return esc([SITE_NAME[j.site], j.duration ? fmtDur(j.duration) : '', j.uploader].filter(Boolean).join(' · '));
}
function rowHtml(j) {
  const rm = `<button data-act="rm" class="del" title="Xoá khỏi danh sách${j.state === 'done' ? ' (file vẫn còn)' : ''}">${ICO.x}</button>`;
  const acts = j.state === 'done'
    ? `<button data-act="open" title="Mở">${IC.play}</button><button data-act="folder" title="Mở thư mục">${IC.folder}</button>${rm}`
    : j.state === 'run' || j.state === 'wait' ? `<button data-act="stop" title="Dừng">${IC.stop}</button>`
      : j.state === 'new' ? `<button data-act="dl" class="go" title="Tải mục này">${IC.down}</button>${rm}`
        : `<button data-act="dl" title="${j.ready ? 'Tải lại' : 'Lấy lại thông tin'}">${IC.retry}</button>${rm}`;
  const ph = j.mode === 'audio' ? IC.audio : IC.video;
  const busy = j.state === 'run' || j.state === 'wait';
  return `<div class="row ${j.state}${picked.has(j.id) ? ' picked' : ''}" data-id="${j.id}">
    <label class="tick pick" ${busy ? 'title="Đang tải, dừng rồi mới xoá được"' : ''}><input type="checkbox" data-pick ${picked.has(j.id) ? 'checked' : ''} ${busy ? 'disabled' : ''}><span class="box"></span></label>
    <div class="thumb">${j.thumbnail ? `<img src="${esc(j.thumbnail)}" alt="" loading="lazy">` : ph}<span class="site-ico ${j.site === 'tiktok' ? 'tt' : 'yt'}"></span></div>
    <div class="row-mid"><div class="row-title" title="${esc(j.title || j.url)}">${esc(j.title || j.url)}</div><div class="row-sub">${rowSub(j)}</div>
      ${j.state === 'run' || j.state === 'wait' ? `<div class="bar"><i style="width:${j.post ? 100 : j.pct}%"></i></div>` : ''}</div>
    <div class="row-acts">${acts}</div></div>`;
}
function paintRows() {
  $('rows').innerHTML = items.map(rowHtml).join('') || '<div class="empty">Chưa có clip nào.<br>Dán link ở ô trên, hoặc rê chuột lên clip trong trình duyệt bên phải rồi bấm <b>Thêm</b>.</div>';
  paintCount();
}
function paintRow(j) {
  const el = document.querySelector(`.row[data-id="${j.id}"]`);
  if (!el) return paintRows();
  el.outerHTML = rowHtml(j);
  paintCount();
}
function paintCount() {
  for (const id of picked) if (!items.some((x) => x.id === id && !['run', 'wait'].includes(x.state))) picked.delete(id);
  const can = items.filter((x) => !['run', 'wait'].includes(x.state));
  $('pickAll').checked = !!can.length && picked.size === can.length;
  $('pickAll').indeterminate = picked.size > 0 && picked.size < can.length;
  $('pickAllBox').hidden = !items.length;
  $('pickBar').hidden = !picked.size;
  $('normalActs').hidden = !!picked.size;
  $('pickN').textContent = picked.size;
  const run = active().length, wait = pending().length, done = items.filter((x) => x.state === 'done').length;
  $('listCount').textContent = items.length ? [`${items.length} mục`, run ? `${run} đang tải` : '', done ? `${done} đã tải` : ''].filter(Boolean).join(' · ') : '';
  $('dlAll').innerHTML = `${IC.down}${run && !wait ? `Đang tải ${run} mục…` : `Tải tất cả${wait ? ` (${wait})` : ''}`}`;
  $('dlAll').disabled = !wait;
  $('clearDoneBtn').disabled = !done;
}
const picked = new Set();
$('rows').onchange = (e) => {
  const c = e.target.closest('[data-pick]');
  if (!c) return;
  const row = c.closest('.row');
  if (c.checked) picked.add(row.dataset.id); else picked.delete(row.dataset.id);
  row.classList.toggle('picked', c.checked);
  paintCount();
};
$('pickAll').onchange = (e) => {
  picked.clear();
  if (e.target.checked) for (const x of items) if (!['run', 'wait'].includes(x.state)) picked.add(x.id);
  paintRows();
};
$('pickNone').onclick = () => { picked.clear(); paintRows(); };
$('pickDel').onclick = () => {
  const n = picked.size;
  for (let i = items.length - 1; i >= 0; i--) if (picked.has(items[i].id)) items.splice(i, 1);
  picked.clear();
  paintRows();
  save();
  toast(`Đã xoá ${n} mục khỏi danh sách`);
};
$('rows').onclick = (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const j = items.find((x) => x.id === b.closest('.row').dataset.id);
  if (!j) return;
  const a = b.dataset.act;
  if (a === 'open') cn.openFile(j.file);
  else if (a === 'folder') cn.showInFolder(j.file);
  else if (a === 'stop') { if (j.state === 'wait') { j.state = 'stop'; j.error = 'Đã dừng'; paintRow(j); } else cn.stop(j.id); }
  else if (a === 'dl' && !j.ready && j.state === 'err') { j.state = 'new'; j.error = null; fetchInfoFor(j); }
  else if (a === 'dl' && !canDl(j)) { if (j.loading) toast('Đang lấy thông tin, chờ một chút rồi tải', 'info'); else fetchInfoFor(j); }
  else if (a === 'dl') queue([j]);
  else if (a === 'rm') { items.splice(items.indexOf(j), 1); picked.delete(j.id); paintRows(); save(); }
};
$('rows').ondblclick = (e) => { const r = e.target.closest('.row.done'); if (r) { const j = items.find((x) => x.id === r.dataset.id); if (j) cn.openFile(j.file); } };
$('clearDoneBtn').onclick = () => {
  const n = items.filter((x) => x.state === 'done').length;
  if (!n) return;
  for (let i = items.length - 1; i >= 0; i--) if (items[i].state === 'done') items.splice(i, 1);
  paintRows();
  save();
  toast(`Đã bỏ ${n} mục đã tải khỏi danh sách`);
};
$('clearAllBtn').onclick = async () => {
  const del = items.filter((x) => !['run', 'wait'].includes(x.state));
  if (!del.length) return;
  const ok = await confirmBox({ title: 'Xoá hết danh sách?', message: `Bỏ ${del.length} mục khỏi danh sách. Các file đã tải vẫn còn trong thư mục.`, ok: 'Xoá hết', danger: true });
  if (!ok) return;
  for (let i = items.length - 1; i >= 0; i--) if (!['run', 'wait'].includes(items[i].state)) items.splice(i, 1);
  paintRows();
  save();
};

let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => cn.saveItems(items.map(({ opt, loading, post, convert, speed, eta, pct, ...x }) => x)), 300); }

/* ---------------- Trình duyệt bên phải ---------------- */

let webTab = 'youtube', webSt = {}, dragging = false;
function initWeb() {
  webTab = st.prefs.webTab || 'youtube';
  setWebPct(st.prefs.webPct || st.webDef);
  $('webTabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) selectTab(b.dataset.tab); };
  $('wBack').onclick = () => cn.web.nav('back');
  $('wFwd').onclick = () => cn.web.nav('fwd');
  $('wReload').onclick = () => cn.web.nav('reload');
  $('wHome').onclick = () => cn.web.nav('home');
  $('wAdd').onclick = () => { const s = webSt[webTab]; if (s && s.clip) addClip(s.clip, s.title.replace(/\s*[-|]\s*(YouTube|TikTok).*$/i, '').replace(/^\(\d+\)\s*/, ''), true); };
  new ResizeObserver(sendLayout).observe($('webHost'));
  addEventListener('resize', () => requestAnimationFrame(sendLayout));
  addEventListener('scroll', () => { const s = document.scrollingElement; if (s.scrollTop || s.scrollLeft) s.scrollTo(0, 0); sendLayout(); }, true);
  new MutationObserver(sendLayout).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  initSplitter();
  keepTipOffWeb();
  selectTab(webTab);
}
// Giữ tooltip không bị trình duyệt bên phải che.
function keepTipOffWeb() {
  const tip = $('tip');
  let hov = null;
  document.addEventListener('mouseover', (e) => { hov = e.target.closest ? e.target.closest('[data-tip], [title]') : null; }, true);
  new MutationObserver(() => {
    if (!tip.classList.contains('show')) return;
    const w = $('webHost').getBoundingClientRect(), t = tip.getBoundingClientRect();
    if (t.right <= w.left || t.bottom <= w.top + 1 || t.left >= w.right) return;
    if (hov && hov.closest('.cn-web')) {
      const r = hov.getBoundingClientRect();
      tip.style.top = Math.max(4, r.top - t.height - 8) + 'px';
      tip.classList.add('above');
    } else tip.style.left = Math.max(8, $('splitter').getBoundingClientRect().left - t.width - 8) + 'px';
  }).observe(tip, { attributes: true, attributeFilter: ['class', 'style'] });
}
function selectTab(k) {
  webTab = k;
  document.querySelectorAll('#webTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === k));
  cn.web.tab(k);
  paintWebBar();
}
function webVisible() { return !dragging && !document.querySelector('dialog[open]'); }
function sendLayout() {
  const r = $('webHost').getBoundingClientRect();
  cn.web.layout({ x: r.left, y: r.top, w: r.width, h: r.height, visible: webVisible() });
}
function onWebState(s) {
  webSt[s.tab] = s;
  if (s.tab === webTab) paintWebBar();
  if (s.url) $('webPh').innerHTML = '';
}
function paintWebBar() {
  const s = webSt[webTab] || {};
  $('wBack').disabled = !s.canBack;
  $('wFwd').disabled = !s.canFwd;
  $('wReload').classList.toggle('loading', !!s.loading);
  $('wAdd').disabled = !s.clip;
  $('wAdd').title = s.clip ? 'Thêm clip đang xem vào danh sách' : 'Mở một clip để thêm, hoặc rê chuột lên clip rồi bấm Thêm';
}
function setWebPct(p) {
  p = Math.min(st.webMax, Math.max(st.webMin, p));
  $('main').style.setProperty('--webw', p + '%');
  return p;
}
// Kéo thanh giữa để đổi bề rộng trình duyệt.
function initSplitter() {
  const sp = $('splitter');
  let pct = st.prefs.webPct || st.webDef;
  sp.onpointerdown = (e) => {
    e.preventDefault();
    sp.setPointerCapture(e.pointerId);
    dragging = true;
    sp.classList.add('drag');
    document.body.classList.add('dragging');
    $('webPh').innerHTML = '';
    sendLayout();
  };
  sp.onpointermove = (e) => {
    if (!dragging) return;
    const r = $('main').getBoundingClientRect();
    pct = setWebPct(((r.right - e.clientX) / r.width) * 100);
  };
  const end = () => {
    if (!dragging) return;
    dragging = false;
    sp.classList.remove('drag');
    document.body.classList.remove('dragging');
    cn.setPrefs({ webPct: pct });
    requestAnimationFrame(sendLayout);
  };
  sp.onpointerup = end;
  sp.onpointercancel = end;
  sp.ondblclick = () => { pct = setWebPct(st.webDef); cn.setPrefs({ webPct: pct }); requestAnimationFrame(sendLayout); };
}

async function updateYtdlp() {
  toast('Đang cập nhật bộ tải…', 'info');
  try {
    const r = await cn.updateYtdlp();
    $('stLeft').textContent = '';
    toast(r.changed ? 'Đã cập nhật bộ tải video' : 'Bộ tải video đã là bản mới nhất');
  } catch (err) { toast('Không cập nhật được: ' + err.message, 'error'); }
}

addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); $('url').focus(); $('url').select(); }
});

window.__app = {
  addClip, queue, get items() { return items; }, pending, selectTab, setWebPct,
  setMode: (m) => { mode = m; $('fmtSel').value = m; fmtChoices.setChoiceByValue(m); cn.setPrefs({ mode }); paintOptions(); },
  setQuality: (q) => { if (mode === 'audio') abr = q; else quality = q; paintOptions(); },
  pickQuality: (q) => { qChoices.setChoiceByValue(q); $('qSel').dispatchEvent(new Event('change')); },
  get effQuality() { return qValue(); },
};

init();
