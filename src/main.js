'use strict';

// ClipNest: tải video / âm thanh YouTube, TikTok bằng yt-dlp + ffmpeg.
const { app, Menu, dialog, ipcMain, shell, clipboard, nativeTheme, protocol, net, session, WebContentsView } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { createLog, createSettings, createMainWindow } = require('../shared/main/app-shell.js');
const { startUpdater } = require('../shared/main/updater.js');
const { siteOf, clipUrl } = require('./clip-url.js');

const PRODUCT = 'clipnest';
const DIST = __dirname;
const RENDERER = path.join(DIST, 'renderer');
const ICON = path.join(DIST, '..', 'build', 'icon.png');
const THEMES = ['system', 'light', 'dark'];
const HEIGHTS = [2160, 1440, 1080, 720, 480, 360];
const SITES = {
  youtube: { name: 'YouTube', home: 'https://www.youtube.com/' },
  tiktok: { name: 'TikTok', home: 'https://www.tiktok.com/' },
};
const WEB_MIN = 50, WEB_MAX = 65, WEB_DEF = 65;
// Đổi bề rộng trình duyệt đã lưu thành bề rộng dùng.
function webPctFrom(saved, migrated) {
  if (!Number.isFinite(saved) || (!migrated && saved === 40)) return WEB_DEF;
  return Math.min(WEB_MAX, Math.max(WEB_MIN, Math.round(saved)));
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'cn', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
if (process.env.CLIPNEST_DATA) app.setPath('userData', path.resolve(process.env.CLIPNEST_DATA));

let win = null, settings, log, BIN;
const jobs = new Map();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.whenReady().then(start);
}

/* ---------------- Bộ tải ---------------- */

// Đường dẫn file chạy đi kèm (yt-dlp.exe, ffmpeg.exe).
function bundled(name) {
  const packed = path.join(process.resourcesPath || '', 'bin', name);
  if (app.isPackaged && fs.existsSync(packed)) return packed;
  return name === 'ffmpeg.exe'
    ? path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')
    : path.join(__dirname, '..', 'node_modules', 'youtube-dl-exec', 'bin', 'yt-dlp.exe');
}

function prepareBin() {
  const dir = path.join(app.getPath('userData'), 'bin');
  fs.mkdirSync(dir, { recursive: true });
  const yt = path.join(dir, 'yt-dlp.exe');
  const src = bundled('yt-dlp.exe');
  let ytRun = yt;
  try {
    if (!fs.existsSync(yt) || (fs.existsSync(src) && fs.statSync(src).mtimeMs > fs.statSync(yt).mtimeMs + 1000)) fs.copyFileSync(src, yt);
  } catch (err) {
    log(`Không chép được bộ tải sang ${yt}: ${err.message}`);
    if (!fs.existsSync(yt)) ytRun = src;
  }
  const work = path.join(app.getPath('userData'), 'work');
  fs.mkdirSync(work, { recursive: true });
  BIN = { yt: ytRun, ffmpeg: bundled('ffmpeg.exe'), work, cache: path.join(app.getPath('userData'), 'cache') };
}

// Tìm Node hoặc Deno trên máy cho yt-dlp.
let jsRuntime;
function findJsRuntime() {
  if (jsRuntime !== undefined) return jsRuntime;
  jsRuntime = null;
  for (const [name, exe] of [['deno', 'deno.exe'], ['node', 'node.exe']]) {
    try {
      const p = execFileSync('where', [exe], { encoding: 'utf8', windowsHide: true, timeout: 4000 }).split(/\r?\n/)[0].trim();
      if (p && fs.existsSync(p)) { jsRuntime = `${name}:${p}`; break; }
    } catch { }
  }
  log(`Trình chạy JavaScript cho yt-dlp: ${jsRuntime || 'không có'}`);
  return jsRuntime;
}

function ytArgs(extra) {
  const a = ['--no-color', '--encoding', 'utf-8', '--ffmpeg-location', path.dirname(BIN.ffmpeg), '--no-mtime', '--extractor-retries', '3', '--cache-dir', BIN.cache];
  const js = findJsRuntime();
  if (js) a.push('--js-runtimes', js);
  return a.concat(extra);
}

// Theo dõi tiến trình con đang chạy để dừng hết khi thoát.
const procs = new Set();
function track(p) {
  procs.add(p);
  p.once('close', () => procs.delete(p));
  p.once('error', () => procs.delete(p));
  return p;
}

function runYt(args, { onLine, timeout, onSpawn } = {}) {
  return new Promise((resolve, reject) => {
    const p = track(spawn(BIN.yt, ytArgs(args), { windowsHide: true, cwd: BIN.work, env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', TMP: BIN.work, TEMP: BIN.work } }));
    if (onSpawn) onSpawn(p);
    let out = '', err = '', buf = '';
    const t = timeout ? setTimeout(() => { killTree(p); reject(new Error('Quá thời gian chờ')); }, timeout) : null;
    p.stdout.on('data', (d) => {
      const s = d.toString('utf8');
      out += s;
      if (onLine) { buf += s; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); } }
    });
    p.stderr.on('data', (d) => { err += d.toString('utf8'); });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => {
      clearTimeout(t);
      if (p.killed || p.__stopped || code === null) return reject(Object.assign(new Error('Đã dừng'), { stopped: true }));
      if (code !== 0) {
        log(`Bộ tải báo lỗi (mã ${code}): ${String(err).split(/\r?\n/).filter((l) => /^ERROR:/.test(l)).pop() || String(err).trim().slice(-400)}`);
        return reject(new Error(friendlyError(err) || `Tải không được (mã ${code})`));
      }
      resolve({ out, err });
    });
  });
}

function killTree(p) {
  if (!p || p.exitCode !== null) return;
  p.__stopped = true;
  try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); } catch { try { p.kill(); } catch { } }
}

function friendlyError(err) {
  const line = String(err).split(/\r?\n/).filter((l) => /^ERROR:/.test(l)).pop() || '';
  const m = line.replace(/^ERROR:\s*(\[[^\]]+\]\s*[^:]*:\s*)?/, '');
  if (/Private video|private/i.test(m)) return 'Video riêng tư, không tải được';
  if (/Sign in to confirm your age|age-restricted/i.test(m)) return 'Video giới hạn độ tuổi, cần đăng nhập nên không tải được';
  if (/Sign in to confirm you.re not a bot/i.test(m)) return 'YouTube đang chặn tạm thời, thử lại sau ít phút hoặc cập nhật bộ tải';
  if (/Unsupported URL|is not a valid URL/i.test(m)) return 'Link này chưa được hỗ trợ';
  if (/No video formats found/i.test(m)) return 'Bài này không có video (có thể là bài ảnh)';
  if (/Video unavailable|not available/i.test(m)) return 'Video không còn hoặc bị chặn ở Việt Nam';
  const http = /HTTP Error (\d{3})/.exec(m);
  if (http) return http[1] === '404' ? 'Không tìm thấy trang (lỗi 404), kiểm tra lại link' : http[1] === '403' ? 'Trang tạm chặn (lỗi 403), thử lại sau ít phút' : `Trang báo lỗi ${http[1]}`;
  if (/getaddrinfo|timed out|Connection|Unable to download webpage/i.test(m)) return 'Không kết nối được, kiểm tra mạng';
  if (/Permission denied|PermissionError|\.tmp'?$/i.test(m)) return 'Không ghi được file tạm, thử lại hoặc chọn thư mục lưu khác';
  return m ? 'Không tải được. Thử lại sau hoặc cập nhật bộ tải video' : '';
}

// Thử lại khi gặp lỗi tạm thời (bị chặn, mạng chập chờn, lỗi máy chủ).
const TRANSIENT = /403|429|lỗi 5\d\d|Không kết nối được|Quá thời gian chờ/i;
const stopErr = () => Object.assign(new Error('Đã dừng'), { stopped: true });
async function withRetry(site, fn, { retries = 2, onRetry, stopped = () => false } = {}) {
  for (let k = 0; ; k++) {
    if (stopped()) throw stopErr();
    try { return await fn(); } catch (err) {
      if (k >= retries || err.stopped || !TRANSIENT.test(err.message) || (site !== 'tiktok' && retries <= 2)) throw err;
      log(`${site === 'tiktok' ? 'TikTok' : 'YouTube'}: ${err.message}, thử lại lần ${k + 1}/${retries}`);
      if (onRetry) onRetry(k + 1, retries);
      for (let t = Math.min(8000, 3000 + k * 1000); t > 0 && !stopped(); t -= 200) await new Promise((r) => setTimeout(r, 200));
    }
  }
}

// Chuyển video H.265 sang H.264.
function toH264(file, job) {
  return new Promise((resolve, reject) => {
    const tmp = file.replace(/\.mp4$/i, '') + '.h264.tmp.mp4';
    const p = track(spawn(BIN.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264',
      '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', tmp], { windowsHide: true, cwd: BIN.work }));
    job.proc = p;
    let err = '';
    p.stderr.on('data', (d) => { err += d.toString(); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (p.__stopped || code === null) { fs.rmSync(tmp, { force: true }); return reject(Object.assign(new Error('Đã dừng'), { stopped: true })); }
      if (code !== 0) { fs.rmSync(tmp, { force: true }); log(`Chuyển H.264 lỗi: ${err}`); return resolve(false); }
      try { fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); log(`Không thay được file sau khi chuyển H.264: ${e.message}`); return resolve(false); }
      resolve(true);
    });
  });
}

// Đọc chiều cao thật của video.
function probeHeight(file) {
  return new Promise((resolve) => {
    const p = track(spawn(BIN.ffmpeg, ['-hide_banner', '-i', file], { windowsHide: true, cwd: BIN.work }));
    let err = '';
    p.stderr.on('data', (d) => { err += d.toString(); });
    p.on('error', () => resolve(0));
    p.on('close', () => { const m = /Video:.*?, (\d{2,5})x(\d{2,5})/.exec(err); resolve(m ? Math.min(+m[1], +m[2]) : 0); });
  });
}

/* ---------------- Khởi động ---------------- */

function defaultDirs() {
  const base = path.join(app.getPath('downloads'), 'ClipNest');
  return { youtube: path.join(base, 'YouTube'), tiktok: path.join(base, 'TikTok') };
}

function start() {
  const data = app.getPath('userData');
  log = createLog(path.join(data, 'clipnest.log'));
  log(`Khởi động ClipNest ${app.getVersion()} - Windows ${process.getSystemVersion()}`);
  settings = createSettings(path.join(data, 'settings.json'), {
    theme: 'system', dirs: defaultDirs(), mode: 'video', quality: 'best', abr: '320',
    webPct: WEB_DEF, webTab: 'youtube', items: null, history: [],
  });
  const s0 = settings.get();
  const dirs = { ...defaultDirs(), ...(s0.dirs || {}) };
  for (const d of Object.values(dirs)) { try { fs.mkdirSync(d, { recursive: true }); } catch (e) { log(`Không tạo được thư mục ${d}: ${e.message}`); } }
  const items = Array.isArray(s0.items) ? s0.items : (s0.history || []).map((h) => ({ ...h, site: siteOf(h.url) || 'youtube', state: 'done' }));
  settings.set({ dirs, items, history: [], webPct: webPctFrom(s0.webPct, s0.webVer === 2), webVer: 2 });


  startUpdater({ product: PRODUCT, name: 'ClipNest', getWindow: () => win, log: log });
  prepareBin();
  nativeTheme.themeSource = THEMES.includes(settings.get().theme) ? settings.get().theme : 'system';
  protocol.handle('cn', async (req) => {
    const u = new URL(req.url);
    const file = path.resolve(RENDERER, ...decodeURIComponent(u.pathname).split('/').filter(Boolean));
    if (u.host !== 'app' || !file.startsWith(RENDERER + path.sep) || !fs.existsSync(file)) return new Response('Không tìm thấy', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  registerIpc();

  Menu.setApplicationMenu(Menu.buildFromTemplate([{
    label: 'ClipNest',
    submenu: [
      { label: 'Cập nhật bộ tải video', click: () => send('menu:update') },
      { label: 'Mở thư mục dữ liệu', click: () => shell.openPath(data) },
      { label: 'Mở nhật ký lỗi', click: () => shell.openPath(path.join(data, 'clipnest.log')) },
      { role: 'togglefullscreen', label: 'Toàn màn hình' },
      ...(app.isPackaged ? [] : [
        { label: 'Tải lại', accelerator: 'CmdOrCtrl+R', click: () => win && win.webContents.reload() },
        { label: 'Công cụ nhà phát triển', accelerator: 'CmdOrCtrl+Shift+I', click: () => win && win.webContents.toggleDevTools() },
      ]),
      { type: 'separator' },
      { role: 'quit', label: 'Thoát' },
    ],
  }]));

  win = createMainWindow({ title: 'ClipNest', icon: ICON, preload: path.join(DIST, 'preload.js'), url: 'cn://app/index.html' });
  win.on('closed', () => { win = null; });
  createWeb();
  win.webContents.on('did-start-loading', () => { for (const v of Object.values(web.views)) v.setVisible(false); });
  win.on('focus', () => {
    const t = clipboard.readText().trim();
    if (/^https?:\/\/\S+$/.test(t) && siteOf(t)) send('clipboard:url', t);
  });
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

/* ---------------- Trình duyệt bên phải (2 tab) ---------------- */

const web = { views: {}, tab: 'youtube', bounds: null, visible: false, full: false, added: [] };

// Kiểm tra trang có được mở trong trình duyệt bên phải.
function webAllowed(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const h = u.hostname.toLowerCase();
  return !!siteOf(url) || /(^|\.)google\.com$/.test(h) || /^accounts\.google\.(com?\.)?[a-z]{2}$/.test(h);
}
const isGoogleLogin = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.toLowerCase() === 'accounts.google.com'; } catch { return false; } };
let lastExternal = 0;
function openOutside(url) {
  if (!/^https?:\/\//i.test(url) || Date.now() - lastExternal < 1000) return;
  lastExternal = Date.now();
  shell.openExternal(url);
}

function createWeb() {
  const ses = session.fromPartition('persist:web');
  ses.setUserAgent(ses.getUserAgent().replace(/\s(?:Electron|clipnest|ClipNest)\/\S+/gi, ''), 'vi-VN,vi;q=0.9,en;q=0.8');
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(['fullscreen', 'clipboard-sanitized-write'].includes(perm)));
  ses.on('will-download', (e, item) => { e.preventDefault(); log(`Chặn trang web tải file: ${item.getURL().slice(0, 200)}`); });
  web.tab = SITES[settings.get().webTab] ? settings.get().webTab : 'youtube';
  for (const k of Object.keys(SITES)) {
    const v = new WebContentsView({ webPreferences: { session: ses, preload: path.join(DIST, 'web-preload.js'), contextIsolation: true, sandbox: true } });
    v.setBackgroundColor('#ffffff');
    v.setVisible(false);
    win.contentView.addChildView(v);
    const wc = v.webContents;
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) { if (siteOf(url) || isGoogleLogin(url)) wc.loadURL(url); else openOutside(url); }
      return { action: 'deny' };
    });
    const guardNav = (e, url, inPlace, mainFrame) => {
      if (mainFrame === false || webAllowed(url)) return;
      e.preventDefault();
      log(`Trình duyệt: chặn chuyển sang ${String(url).slice(0, 200)}`);
      if (test.blocked) test.blocked.push(url); else openOutside(url);
    };
    wc.on('will-navigate', (e, url) => guardNav(e, url));
    wc.on('will-redirect', guardNav);
    for (const ev of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading']) wc.on(ev, () => webState(k));
    wc.on('did-finish-load', () => wc.send('added', web.added));
    wc.on('did-fail-load', (_e, code, desc, url, main) => { if (main && code !== -3) log(`Trình duyệt không mở được ${url}: ${desc}`); });
    wc.on('context-menu', (_e, p) => webMenu(k, p));
    wc.on('enter-html-full-screen', () => { web.full = true; layoutWeb(); });
    wc.on('leave-html-full-screen', () => { web.full = false; layoutWeb(); });
    wc.on('before-input-event', (e, i) => {
      if (i.type !== 'keyDown') return;
      if (i.alt && i.key === 'ArrowLeft') { e.preventDefault(); if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
      else if (i.alt && i.key === 'ArrowRight') { e.preventDefault(); if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
      else if (i.key === 'F5') { e.preventDefault(); wc.reload(); }
    });
    web.views[k] = v;
  }
}

function webState(k) {
  const wc = web.views[k] && web.views[k].webContents;
  if (!wc || wc.isDestroyed()) return;
  const url = wc.getURL();
  send('web:state', {
    tab: k, url, title: wc.getTitle(), loading: wc.isLoading(), clip: clipUrl(url),
    canBack: wc.navigationHistory.canGoBack(), canFwd: wc.navigationHistory.canGoForward(),
  });
}

function layoutWeb() {
  if (!win || win.isDestroyed()) return;
  for (const [k, v] of Object.entries(web.views)) {
    const on = k === web.tab && web.visible && !!web.bounds;
    if (on) {
      const [cw, ch] = win.getContentSize();
      v.setBounds(web.full ? { x: 0, y: 0, width: cw, height: ch } : web.bounds);
      if (!v.webContents.getURL()) v.webContents.loadURL(SITES[k].home);
    }
    v.setVisible(on);
  }
}

function webMenu(k, p) {
  const wc = web.views[k].webContents;
  const link = p.linkURL && clipUrl(p.linkURL);
  const page = clipUrl(wc.getURL());
  const t = [];
  if (link) t.push({ label: 'Thêm clip này vào danh sách tải', click: () => send('web:add', { url: link, title: (p.linkText || '').trim() }) });
  else if (page) t.push({ label: 'Thêm clip đang xem vào danh sách tải', click: () => send('web:add', { url: page, title: wc.getTitle() }) });
  if (p.linkURL) t.push({ label: 'Chép link', click: () => clipboard.writeText(p.linkURL) });
  if (p.isEditable) t.push({ role: 'cut', label: 'Cắt' }, { role: 'copy', label: 'Chép' }, { role: 'paste', label: 'Dán' });
  else if (p.selectionText) t.push({ role: 'copy', label: 'Chép' });
  if (t.length) t.push({ type: 'separator' });
  t.push(
    { label: 'Quay lại', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
    { label: 'Tải lại trang', click: () => wc.reload() },
  );
  Menu.buildFromTemplate(t).popup({ window: win });
}

/* ---------------- IPC ---------------- */

function pickInfo(j) {
  const heights = [...new Set((j.formats || []).filter((f) => f.vcodec && f.vcodec !== 'none' && f.height).map((f) => f.height))].sort((a, b) => b - a);
  return {
    id: j.id, title: j.title || j.description || j.id, uploader: j.uploader || j.channel || j.creator || '', duration: j.duration || 0,
    thumbnail: j.thumbnail || (j.thumbnails && j.thumbnails.length ? j.thumbnails[j.thumbnails.length - 1].url : ''),
    url: j.webpage_url || j.original_url, site: siteOf(j.webpage_url || j.original_url || ''), heights,
    hasVideo: heights.length > 0 || (j.formats || []).some((f) => f.vcodec && f.vcodec !== 'none'),
  };
}

const ONLY = 'Chỉ tải được link YouTube, TikTok';
const test = { fail403: 0, retries: [], dryRun: false, dlFail403: 0, dlRetries: [], blocked: null };

// Xoá các file dở của một lượt tải không xong.
function cleanPartial(outDir, names, t0) {
  try {
    const dir = path.resolve(outDir);
    const stems = new Set();
    for (const n of names) {
      if (!n || !path.isAbsolute(n) || path.dirname(path.resolve(n)) !== dir) continue;
      const stem = path.basename(n).replace(/(\.f[\w-]+)?\.[^.]+$/, '');
      if (/ \[[^\]]+\]$/.test(stem)) stems.add(stem);
    }
    if (!stems.size) return;
    for (const f of fs.readdirSync(dir)) {
      if (![...stems].some((s) => f.startsWith(s + '.'))) continue;
      const full = path.join(dir, f);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && st.mtimeMs >= t0) { fs.rmSync(full, { force: true }); log(`Đã xoá file tải dở: ${f}`); }
      } catch (e) { log(`Không xoá được file tải dở ${f}: ${e.message}`); }
    }
  } catch (e) { log(`Không dọn được file tải dở: ${e.message}`); }
}

function registerIpc() {
  const guard = (fn) => async (...a) => {
    try { return { ok: true, data: await fn(...a) }; } catch (err) {
      if (!err.stopped) log(`Lỗi: ${err && err.stack ? err.stack : err}`);
      return { ok: false, error: err.message || String(err) };
    }
  };
  const fromApp = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents;
  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!fromApp(e)) throw new Error('Không được phép'); return fn(e, ...a); });

  handle('state', () => {
    const s = settings.get();
    return {
      prefs: { theme: s.theme, dirs: s.dirs, mode: s.mode, quality: s.quality, abr: s.abr, webPct: s.webPct, webTab: web.tab },
      heights: HEIGHTS, webMin: WEB_MIN, webMax: WEB_MAX, webDef: WEB_DEF,
      items: s.items || [], test: !!process.env.CLIPNEST_TEST,
    };
  });
  handle('prefs:set', (_, patch = {}) => {
    if (THEMES.includes(patch.theme)) { settings.set({ theme: patch.theme }); nativeTheme.themeSource = patch.theme; }
    if (['video', 'audio'].includes(patch.mode)) settings.set({ mode: patch.mode });
    if (patch.quality && /^(best|\d{3,4})$/.test(patch.quality)) settings.set({ quality: patch.quality });
    if (['128', '320'].includes(patch.abr)) settings.set({ abr: patch.abr });
    if (Number.isFinite(patch.webPct)) settings.set({ webPct: Math.min(WEB_MAX, Math.max(WEB_MIN, Math.round(patch.webPct))) });
  });
  handle('items:save', (_, items) => {
    if (!Array.isArray(items)) return;
    const keep = items.slice(0, 1000).filter((x) => x && typeof x.id === 'string' && typeof x.url === 'string').map((x) => ({
      id: x.id, url: x.url, site: siteOf(x.url), title: String(x.title || '').slice(0, 300), thumbnail: String(x.thumbnail || ''),
      uploader: String(x.uploader || '').slice(0, 120), duration: +x.duration || 0, state: ['done', 'err'].includes(x.state) ? x.state : 'new',
      error: x.state === 'err' ? String(x.error || '') : undefined, file: x.file, size: x.size, quality: x.quality, mode: x.mode, at: x.at, ready: !!x.ready,
    }));
    settings.set({ items: keep });
    web.added = keep.map((x) => x.url);
    for (const v of Object.values(web.views)) if (v.webContents.getURL()) v.webContents.send('added', web.added);
  });
  handle('clipboard:write', (_, text) => { clipboard.writeText(String(text)); });
  handle('clipboard:read', () => clipboard.readText());

  handle('dir:pick', guard(async (_, site) => {
    if (!SITES[site]) throw new Error('Không rõ thư mục');
    const dirs = settings.get().dirs;
    const r = await dialog.showOpenDialog(win, { title: `Chọn thư mục lưu ${SITES[site].name}`, defaultPath: dirs[site], properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    settings.set({ dirs: { ...dirs, [site]: r.filePaths[0] } });
    return r.filePaths[0];
  }));
  handle('dir:test', guard((_, site, dir) => {
    if (!process.env.CLIPNEST_TEST || !SITES[site]) throw new Error('Không dùng được');
    fs.mkdirSync(path.resolve(dir), { recursive: true });
    settings.set({ dirs: { ...settings.get().dirs, [site]: path.resolve(dir) } });
    return path.resolve(dir);
  }));

  handle('info', guard(async (_, url) => {
    url = String(url || '').trim();
    if (!/^https?:\/\/\S+$/.test(url)) throw new Error('Link không hợp lệ');
    if (!siteOf(url)) throw new Error(ONLY);
    const one = !!clipUrl(url);
    const site = siteOf(url);
    const { out } = await withRetry(site, () => (test.fail403 > 0 && test.fail403-- ? Promise.reject(new Error('Trang tạm chặn (lỗi 403), thử lại sau ít phút')) : runYt(['-J', '--flat-playlist', '--no-warnings', ...(one ? ['--no-playlist'] : []), url], { timeout: 60000 })),
      { retries: 10, onRetry: (n) => test.retries.push(n) });
    const j = JSON.parse(out);
    if (j._type === 'playlist') {
      return {
        kind: 'playlist', id: j.id, title: j.title || 'Danh sách phát', uploader: j.uploader || j.channel || '', url: j.webpage_url || url,
        thumbnail: (j.thumbnails && j.thumbnails.length ? j.thumbnails[j.thumbnails.length - 1].url : ''),
        entries: (j.entries || []).slice(0, 1000).map((e) => ({ id: e.id, title: e.title || e.id, duration: e.duration || 0, uploader: e.uploader || e.channel || '', url: e.url && /^https?:/.test(e.url) ? e.url : (e.webpage_url || `https://www.youtube.com/watch?v=${e.id}`), thumbnail: e.thumbnails && e.thumbnails.length ? e.thumbnails[e.thumbnails.length - 1].url : '' })),
      };
    }
    return { kind: 'video', ...pickInfo(j) };
  }));

  handle('download', guard(async (_, o) => {
    const site = siteOf(o.url);
    if (!site) throw new Error(ONLY);
    const outDir = settings.get().dirs[site];
    fs.mkdirSync(outDir, { recursive: true });
    let h = o.quality === 'best' ? 0 : parseInt(o.quality, 10) || 1080;
    const kbps = String(o.abr) === '128' ? '128' : '320';
    const args = ['--newline', '--progress', '--no-playlist', '--windows-filenames', '--no-part', '--force-overwrites',
      '--progress-template', 'download:PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(info.format_id)s|%(progress.filename)s',
      '--print', 'after_move:FILE|%(height)s|%(width)s|%(format_id)s|%(vcodec)s|%(filepath)s',
      '-P', `home:${outDir}`, '-o', `%(title).120B [%(id)s].%(ext)s`];
    if (!clipUrl(o.url)) args.push('--playlist-items', '1');
    if (o.mode === 'audio') {
      args.push('-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', kbps + 'K', '--embed-metadata', '--embed-thumbnail');
    } else if (site === 'tiktok') {
      args.push('-f', 'b[format_id!=download]/b', '-S', `${h ? `res:${h}` : 'res'},vcodec:h264`);
      args.push('--embed-metadata');
    } else {
      args.push('-f', 'bv*[vcodec!^=av01]+ba/bv*+ba/b', '-S', `${h ? `res:${h}` : 'res'},vcodec:h264,acodec:m4a`, '--merge-output-format', 'mp4', '--embed-metadata');
    }
    args.push(o.url);
    if (test.dryRun) {
      const { out } = await runYt(['-s', '--print', 'DRY|%(format_id)s|%(width)s|%(height)s|%(vcodec)s', ...args], { timeout: 90000 });
      const [, format, w, hh, vcodec] = (out.split(/\r?\n/).find((l) => l.startsWith('DRY|')) || '').split('|');
      return { dry: true, format, width: +w || 0, height: +hh || 0, vcodec, count: out.split(/\r?\n/).filter((l) => l.startsWith('DRY|')).length };
    }
    const job = { stopped: false };
    jobs.set(o.id, job);
    let file = null, phase = 0, gotH = 0, fmt = '', vcodec = '';
    const t0 = Date.now(), partial = new Set();
    let dlDone = false;
    try {
      await withRetry(site, () => (test.dlFail403 > 0 && test.dlFail403-- ? Promise.reject(new Error('Trang tạm chặn (lỗi 403), thử lại sau ít phút')) : runYt(args, {
        onSpawn: (p) => { job.proc = p; if (job.stopped) killTree(p); },
        onLine: (l) => {
          if (l.startsWith('PROG|')) {
            const [, pct, speed, eta, , ...name] = l.split('|');
            if (name.length) partial.add(name.join('|').trim());
            const v = parseFloat(pct);
            if (Number.isFinite(v)) send('dl:progress', { id: o.id, pct: v, speed: (speed || '').trim(), eta: (eta || '').trim(), phase });
            if (v >= 100) phase++;
          } else if (l.startsWith('FILE|')) {
            const [, hh, ww, f, vc, ...rest] = l.split('|');
            gotH = Math.min(parseInt(hh, 10) || 0, parseInt(ww, 10) || Infinity) || parseInt(hh, 10) || 0; fmt = f; vcodec = vc; file = rest.join('|').trim();
          } else if (/^\[(Merger|ExtractAudio|EmbedThumbnail|Metadata)\]/.test(l)) send('dl:progress', { id: o.id, pct: 100, post: true });
        },
      })), { retries: site === 'tiktok' ? 10 : 2, stopped: () => job.stopped, onRetry: (n) => { if (process.env.CLIPNEST_TEST) test.dlRetries.push(n); } });
      dlDone = true;
      if (file && fs.existsSync(file) && o.mode !== 'audio' && /^(hevc|h265|hev1|hvc1|bytevc1)/i.test(vcodec || '')) {
        send('dl:progress', { id: o.id, pct: 100, post: true, convert: true });
        if (await toH264(file, job)) vcodec = 'h264';
      }
    } catch (err) {
      if (!dlDone) cleanPartial(outDir, partial, t0);
      throw err;
    } finally {
      jobs.delete(o.id);
    }
    if (!file || !fs.existsSync(file)) throw new Error('Tải xong nhưng không thấy file');
    if (!gotH && o.mode !== 'audio') gotH = await probeHeight(file);
    const quality = o.mode === 'audio' ? `${kbps} kbps` : (gotH ? `${gotH}p` : h ? `${h}p` : '');
    return { file, size: fs.statSync(file).size, quality, format: fmt, vcodec, at: Date.now() };
  }));
  handle('download:stop', (_, id) => {
    const j = jobs.get(id);
    if (!j) return;
    j.stopped = true;
    if (j.proc) killTree(j.proc);
  });

  ipcMain.on('web:layout', (e, b) => {
    if (!fromApp(e)) return;
    if (b && Number.isFinite(b.x) && b.w > 20 && b.h > 20) web.bounds = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.w), height: Math.round(b.h) };
    if (b && typeof b.visible === 'boolean') web.visible = b.visible;
    layoutWeb();
  });
  handle('web:tab', (_, k) => {
    if (!SITES[k]) return;
    web.tab = k;
    settings.set({ webTab: k });
    layoutWeb();
    webState(k);
  });
  handle('web:nav', (_, act) => {
    const wc = web.views[web.tab] && web.views[web.tab].webContents;
    if (!wc) return;
    if (act === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (act === 'fwd' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (act === 'reload') wc.reload();
    else if (act === 'home') wc.loadURL(SITES[web.tab].home);
  });
  ipcMain.on('web:add', (e, o) => {
    if (!Object.values(web.views).some((v) => v.webContents === e.sender)) return;
    const url = o && clipUrl(o.url);
    if (url) send('web:add', { url, title: String(o.title || '').slice(0, 300) });
  });

  handle('ytdlp:update', guard(async () => {
    const { out } = await runYt(['-U'], { timeout: 120000 });
    const v = (await runYt(['--version'], { timeout: 20000 })).out.trim();
    log(`Cập nhật yt-dlp: ${out.trim()}`);
    return { version: v, changed: /Updated yt-dlp/i.test(out) };
  }));
  handle('ytdlp:version', guard(async () => (await runYt(['--version'], { timeout: 20000 })).out.trim()));

  handle('shell:show', (_, file) => { if (typeof file === 'string' && fs.existsSync(file)) shell.showItemInFolder(file); });
  handle('shell:open', (_, file) => { if (typeof file === 'string' && fs.existsSync(file) && /\.(mp4|mp3|webm|m4a|mkv)$/i.test(file)) shell.openPath(file); });
  handle('shell:openDir', (_, site) => { const d = settings.get().dirs[SITES[site] ? site : 'youtube']; fs.mkdirSync(d, { recursive: true }); shell.openPath(d); });
  handle('shell:buy', () => shell.openExternal('https://genio.vn'));

  if (process.env.CLIPNEST_TEST) global.__clipnest = { web, settings, test, webAllowed, friendlyError, webPctFrom };
}

// Dừng mọi tiến trình con và ghi cài đặt khi thoát.
function stopAll() {
  for (const j of jobs.values()) j.stopped = true;
  for (const p of [...procs]) killTree(p);
  settings && settings.flush();
}
app.on('before-quit', stopAll);
app.on('window-all-closed', () => {
  stopAll();
  app.quit();
});
