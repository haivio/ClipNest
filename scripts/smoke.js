'use strict';

// Chạy thử tự động: npx electron scripts/smoke.js <thư mục kết quả>
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'userdata'), { recursive: true });
process.env.CLIPNEST_DATA = path.join(outDir, 'userdata');
process.env.CLIPNEST_TEST = '1';
const DIRS = { youtube: path.join(outDir, 'tai-ve', 'YouTube'), tiktok: path.join(outDir, 'tai-ve', 'TikTok') };
fs.writeFileSync(path.join(outDir, 'userdata', 'settings.json'), JSON.stringify({ day: new Date().toLocaleDateString('sv-SE'),  dirs: DIRS, webTab: 'youtube', quality: '480', abr: '320' }));
const report = [];
const ok = (name, cond, extra = '') => report.push(`${cond ? 'OK ' : 'LỖI'}  ${name}${extra ? ' - ' + extra : ''}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Chạy lệnh JS trong trang web, giới hạn thời gian chờ.
const vjs = (wc, code, ms = 15000) => Promise.race([wc.executeJavaScript(code), new Promise((r) => setTimeout(() => r(null), ms))]);
const URL1 = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const TT1 = 'https://www.tiktok.com/@tiktok/video/7707831843487354143';

require('../dist/main.js');

let W = null;
// Chụp cả giao diện lẫn trình duyệt bên phải.
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(label + ' quá ' + ms / 1000 + ' giây')), ms))]);
async function shot(name) {
  return withTimeout(shotRaw(name), 15000, 'chụp ' + name).catch((e) => report.push(`(không chụp được ${name}: ${e.message})`));
}
async function shotRaw(name) {
  try {
    const g = global.__clipnest;
    const main = (await W.webContents.capturePage()).toDataURL();
    const v = g.web.views[g.web.tab];
    const b = g.web.bounds;
    const side = g.web.visible && b ? (await v.webContents.capturePage()).toDataURL() : '';
    const png = await W.webContents.executeJavaScript(`(async () => {
      const load = (s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = s; });
      const m = await load(${JSON.stringify(main)});
      const c = document.createElement('canvas'); c.width = m.width; c.height = m.height;
      const x = c.getContext('2d'); x.drawImage(m, 0, 0);
      const k = m.width / innerWidth, b = ${JSON.stringify(b)};
      if (${JSON.stringify(side)}) { const s = await load(${JSON.stringify(side)}); x.drawImage(s, b.x * k, b.y * k, b.width * k, b.height * k); }
      return c.toDataURL('image/png');
    })()`);
    fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(png.split(',')[1], 'base64'));
  } catch (e) { report.push(`(không chụp được ${name}: ${e.message})`); }
}

setTimeout(() => {
  report.push('LỖI  Bị treo quá 20 phút sau bước: ' + (report.filter((l) => /^(OK|LỖI)/.test(l)).pop() || '(chưa có bước nào)'));
  fs.writeFileSync(path.join(outDir, 'report.txt'), report.join('\n') + '\n');
  console.log(report.join('\n'));
  app.exit(1);
}, 20 * 60 * 1000).unref();
app.on('browser-window-created', (_, win) => {
  if (app.__smoke) return;
  app.__smoke = true;
  W = win;
  win.webContents.once('did-finish-load', () => run(win).catch((err) => report.push('LỖI  ' + (err.stack || err))).finally(() => {
    fs.writeFileSync(path.join(outDir, 'report.txt'), report.join('\n') + '\n');
    console.log(report.join('\n'));
    app.exit(0);
  }));
});

async function until(fn, ms = 30000, step = 500) {
  const t = Date.now();
  while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await wait(step); }
  return null;
}

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const g = global.__clipnest;
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3 && !/Failed to load resource/i.test(msg)) errors.push(msg); });
  await wait(2500);
  const ver = await js(`window.cn.ytdlpVersion()`);
  ok('Chạy được bộ tải video', /^\d{4}\./.test(ver), ver);
  const foot = await js(`document.querySelector('.status').textContent`);
  ok('Footer không hiện tên công cụ bên trong', !/yt-dlp|ffmpeg/i.test(foot), foot.trim().slice(0, 80));
  const st = await js('window.cn.state()');
  ok('Có sẵn 2 thư mục lưu YouTube, TikTok', fs.existsSync(DIRS.youtube) && fs.existsSync(DIRS.tiktok) && st.prefs.dirs.youtube === DIRS.youtube, Object.values(st.prefs.dirs).map((d) => path.basename(d)).join(', '));
  const dirTxt = await js(`[...document.querySelectorAll('.dir-btn')].map((b) => b.textContent).join(' | ')`);
  ok('Hiện đường dẫn 2 thư mục ở bảng cấu hình', dirTxt.includes('YouTube') && dirTxt.includes('TikTok'), dirTxt.length + ' ký tự');

  /* ---------------- Trình duyệt bên phải ---------------- */
  const yt = g.web.views.youtube.webContents;
  await until(() => yt.getURL() && !yt.isLoading(), 30000);
  ok('Tab YouTube mở trang YouTube', /youtube\.com/.test(yt.getURL()), yt.getURL());
  const ww = await js(`(() => { const r = document.querySelector('.cn-web').getBoundingClientRect(); return Math.round(r.width / document.getElementById('main').getBoundingClientRect().width * 100); })()`);
  ok('Trình duyệt mặc định rộng 65%', Math.abs(ww - 65) <= 1, ww + '%');
  ok('Trình duyệt nằm đúng ô bên phải', g.web.visible && g.web.bounds && g.web.bounds.x > 300, JSON.stringify(g.web.bounds));
  const tipOff = async (sel, want) => {
    for (let k = 0; k < 3; k++) {
      await js(`document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
      await js(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
      await wait(600);
      await js(`(() => { const t = document.getElementById('tip'), el = document.querySelector(${JSON.stringify(sel)}); if (t.classList.contains('show')) return;
        t.textContent = el.dataset.tip || ''; const r = el.getBoundingClientRect(); t.classList.remove('above');
        t.style.left = Math.min(innerWidth - t.offsetWidth - 8, r.left + r.width / 2 - t.offsetWidth / 2) + 'px'; t.style.top = r.bottom + 8 + 'px'; t.classList.add('show'); })()`);
      await wait(150);
      const r = await js(`(() => { const t = document.getElementById('tip'), w = document.getElementById('webHost').getBoundingClientRect(), r = t.getBoundingClientRect();
        const off = r.right <= w.left || r.bottom <= w.top + 1 || r.left >= w.right; const s = t.classList.contains('show') ? t.textContent : ''; t.classList.remove('show'); return s && off ? s : ''; })()`);
      if (r.includes(want)) return r;
    }
    return '';
  };
  const tip1 = await tipOff('[data-open="youtube"]', 'Mở thư mục YouTube');
  ok('Tooltip nút mép phải không bị trình duyệt che', !!tip1, tip1);
  const tip2 = await tipOff('#wReload', 'Tải lại trang');
  ok('Tooltip trên thanh trình duyệt không bị che', !!tip2, tip2);
  await js(`document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
  await shot('01-youtube');

  yt.loadURL('https://www.youtube.com/results?search_query=me+at+the+zoo');
  await until(() => !yt.isLoading(), 30000);
  const rect = await until(() => vjs(yt, `(() => { const a = [...document.querySelectorAll('a#thumbnail[href*="watch?v="], a[href*="/watch?v="]')].find((a) => { const r = a.getBoundingClientRect(); return r.width > 80 && r.height > 50 && r.top > 60 && r.bottom < innerHeight; }); if (!a) return null; const r = a.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, href: a.href }; })()`), 20000, 1000);
  let hoverAdded = false;
  if (rect) {
    const n0 = (await js('__app.items.length'));
    const btnShown = await vjs(yt, `(async () => { const a = document.elementFromPoint(${rect.x + rect.w / 2}, ${rect.y + rect.h / 2});
      a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true })); await new Promise((r) => setTimeout(r, 300));
      const h = document.querySelector('[data-clipnest]'); return !!h && h.style.display === 'block'; })()`);
    ok('Rê chuột lên clip: hiện nút Thêm', btnShown);
    await shot('02-hover');
    const bx = Math.round(Math.max(4, rect.x + 8) + 30), by = Math.round(Math.max(4, rect.y + 8) + 16);
    yt.sendInputEvent({ type: 'mouseMove', x: bx, y: by });
    yt.sendInputEvent({ type: 'mouseDown', x: bx, y: by, button: 'left', clickCount: 1 });
    yt.sendInputEvent({ type: 'mouseUp', x: bx, y: by, button: 'left', clickCount: 1 });
    await wait(800);
    const n1 = (await js('__app.items.length'));
    hoverAdded = n1 === n0 + 1;
    ok('Bấm Thêm trên clip: vào danh sách, chưa tự tải', hoverAdded && (await js('__app.items[0].state')) === 'new', `${n0} → ${n1} mục · ${rect.href.slice(0, 60)}`);
    ok('Trang vẫn ở kết quả tìm kiếm (bấm Thêm không mở clip)', /results/.test(yt.getURL()), yt.getURL().slice(0, 70));
  } else ok('Rê chuột lên clip: hiện nút Thêm', false, 'không tìm thấy clip trong trang');

  const nRm0 = await js('__app.items.length');
  await js(`(() => { for (const x of [...__app.items]) document.querySelector('.row[data-id="' + x.id + '"] [data-act="rm"]').click(); })()`);
  await wait(300);
  ok('Xoá mục đã thêm khỏi danh sách', nRm0 > 0 && (await js('__app.items.length')) === 0, `${nRm0} → ${await js('__app.items.length')} mục`);
  yt.loadURL(URL1 + '&list=RDjNQXAC9IVRw');
  await until(() => js(`!document.getElementById('wAdd').disabled`), 30000);
  const before = await js('__app.items.length');
  await js(`document.getElementById('wAdd').click()`);
  await wait(400);
  const it0 = await js('__app.items[0]');
  ok('Nút "Thêm clip này" thêm clip đang xem (bỏ &list=)', (await js('__app.items.length')) === before + 1 && it0.url === URL1, it0.url);

  await js(`(() => { document.getElementById('url').value = ${JSON.stringify(URL1)}; document.getElementById('addBtn').click(); })()`);
  ok('Link đã có trong danh sách: không thêm trùng', (await js('__app.items.length')) === before + 1);

  const nBad = await js('__app.items.length');
  await js(`(() => { document.getElementById('url').value = 'https://www.facebook.com/watch?v=123'; document.getElementById('addBtn').click(); })()`);
  await wait(300);
  const toastTxt = await js(`document.getElementById('toast').textContent`);
  ok('Link trang khác: báo chỉ nhận YouTube, TikTok', (await js('__app.items.length')) === nBad && /YouTube, TikTok/.test(toastTxt), toastTxt);

  const info = await until(() => js(`(() => { const x = __app.items.find((i) => i.url === ${JSON.stringify(URL1)}); return x && x.ready ? x : null; })()`), 60000, 1000);
  ok('Lấy thông tin clip (tên, thời lượng)', info && /zoo/i.test(info.title) && info.duration === 19, info ? `${info.title} · ${info.duration}s` : 'không có');
  await wait(1500);
  await shot('03-danh-sach');

  const nRm = await js('__app.items.length');
  await js(`(() => { for (const x of [...__app.items]) if (x.url !== ${JSON.stringify(URL1)}) document.querySelector('.row[data-id="' + x.id + '"] [data-act="rm"]').click(); })()`);
  await wait(300);
  ok('Xoá mục khỏi danh sách', (await js('__app.items.length')) === 1, `${nRm} → ${await js('__app.items.length')} mục`);

  const qLbl = await js(`document.querySelector('#qSel').closest('.choices').querySelector('.choices__list--single').textContent.trim()`);
  ok('Mở app: mặc định chất lượng Tốt nhất, bỏ qua mức lưu lần trước', (await js('__app.effQuality')) === 'best' && /^Tốt nhất$/.test(qLbl), qLbl);
  const q4k = await js(`(() => { const o = [...document.querySelectorAll('.cfg .choices__list--dropdown .choices__item')].find((x) => x.dataset.value === '2160'); return o ? [o.textContent.trim(), o.classList.contains('choices__item--disabled')] : null; })()`);
  ok('4K chọn được, không còn chữ Gói VIP', q4k && !/Gói VIP/.test(q4k[0]) && !q4k[1], q4k && q4k.join(' · '));
  await js(`document.getElementById('plDlg').showModal()`);
  await wait(500);
  ok('Hộp thoại đang mở: tạm ẩn trình duyệt', g.web.visible === false);
  await js(`document.querySelector('dialog[open]').close()`);
  await wait(400);
  ok('Đóng hộp thoại: hiện lại trình duyệt', g.web.visible === true);

  await js(`__app.selectTab('tiktok')`);
  await until(() => g.web.views.tiktok.webContents.getURL() && !g.web.views.tiktok.webContents.isLoading(), 40000);
  await wait(3000);
  await js(`__app.selectTab('youtube')`);

  const mid = await js(`(() => { const i = document.querySelector('.cfg .choices__inner'), t = i.querySelector('.choices__list--single .choices__item'); const a = i.getBoundingClientRect(), b = t.getBoundingClientRect(); return [Math.round(a.height), Math.round((b.top + b.bottom) / 2 - (a.top + a.bottom) / 2)]; })()`);
  ok('Ô chọn cao 34px, chữ nằm giữa', mid[0] === 34 && Math.abs(mid[1]) <= 1, `cao ${mid[0]}px, lệch ${mid[1]}px`);
  await js(`document.querySelector('#qSel').closest('.choices').querySelector('.choices__inner').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`);
  await js(`document.querySelector('#qSel').closest('.choices').click()`);
  await wait(400);
  const dd = await js(`(() => { const c = document.querySelector('#qSel').closest('.choices'), d = c.querySelector('.choices__list--dropdown').getBoundingClientRect(); return [c.classList.contains('is-open'), Math.round(d.top), Math.round(d.bottom), innerHeight]; })()`);
  ok('Danh sách chất lượng xổ lên trên, không bị che', dd[0] && dd[2] <= dd[3] - 30 && dd[1] >= 0, dd.join(' · '));
  await shot('03b-chat-luong');
  await js(`document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.body.click()`);
  await wait(300);

  await js(`(() => { __app.addClip('https://www.youtube.com/watch?v=aqz-KE-bpKQ'); __app.addClip('https://www.youtube.com/shorts/tPEE9ZwTmy0'); })()`);
  await wait(300);
  const n3 = await js('__app.items.length');
  await js(`(() => { const c = document.querySelector('.row [data-pick]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await wait(200);
  const bar = await js(`[!document.getElementById('pickBar').hidden, document.getElementById('pickN').textContent, document.querySelectorAll('.row.picked').length]`);
  ok('Tick 1 mục: chỉ chọn mục đó, hiện thanh Xoá', bar[0] && bar[1] === '1' && bar[2] === 1, bar.join(' · '));
  await js(`(() => { const c = document.getElementById('pickAll'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await wait(200);
  await shot('03c-chon-nhieu');
  const pa = await js(`document.getElementById('pickN').textContent`);
  await js(`(() => { for (const x of document.querySelectorAll('.row [data-pick]')) { if (__app.items.find((i) => i.id === x.closest('.row').dataset.id).url === ${JSON.stringify(URL1)}) { x.checked = false; x.dispatchEvent(new Event('change', { bubbles: true })); } } })()`);
  await js(`document.getElementById('pickDel').click()`);
  await wait(300);
  const left = await js(`__app.items.map((x) => x.url)`);
  ok('Chọn tất cả rồi bỏ 1 mục, Xoá: xoá đúng các mục đã chọn', +pa === n3 && left.length === 1 && left[0] === URL1, `chọn ${pa}/${n3}, còn ${left.length} mục`);

  g.test.fail403 = 3; g.test.retries = [];
  await js(`__app.addClip('https://www.youtube.com/watch?v=aqz-KE-bpKQ')`);
  await until(() => g.test.retries.length > 0, 15000, 200);
  const midTxt = await js(`document.querySelector('.row .row-sub').textContent`);
  const r3 = await until(() => js(`(() => { const x = __app.items[0]; return !x.loading ? x : null; })()`), 90000, 1000);
  ok('Bị chặn 3 lần: tự thử lại rồi lấy được thông tin, chỉ hiện "Đang lấy thông tin…"', r3 && r3.ready && r3.state === 'new' && g.test.retries.join(',') === '1,2,3' && /^Đang lấy thông tin…$/.test(midTxt.trim()), `${(midTxt || '').trim()} · thử lại ${g.test.retries.join(',')} · ${r3 && r3.title}`);
  g.test.fail403 = 11; g.test.retries = [];
  await js(`document.querySelector('.row [data-act="rm"]').click()`);
  await js(`__app.addClip('https://www.youtube.com/watch?v=aqz-KE-bpKQ')`);
  const r6 = await until(() => js(`(() => { const x = __app.items[0]; return !x.loading ? x : null; })()`), 120000, 1000);
  ok('Bị chặn quá 10 lần: thử đủ 10 lần rồi mới báo lỗi', r6 && r6.state === 'err' && /403/.test(r6.error) && g.test.retries.join(',') === '1,2,3,4,5,6,7,8,9,10', `thử lại ${g.test.retries.join(',')} · ${r6 && r6.error}`);
  const rtTitle = await js(`document.querySelector('.row [data-act="dl"]').dataset.tip || document.querySelector('.row [data-act="dl"]').title`);
  ok('Nút thử lại của mục chưa có thông tin: "Lấy lại thông tin"', rtTitle === 'Lấy lại thông tin', rtTitle);
  await js(`document.querySelector('.row [data-act="rm"]').click()`);
  g.test.fail403 = 0;

  /* ---------------- Tải ---------------- */
  await js(`(() => { for (const x of [...__app.items]) if (x.url !== ${JSON.stringify(URL1)}) document.querySelector('.row[data-id="' + x.id + '"] [data-act="rm"]').click(); })()`);
  const retry403 = async () => {
    for (let k = 0; k < 2; k++) {
      const x = await js(`__app.items[0]`);
      if (x.state !== 'err' || !/403/.test(x.error || '')) return;
      report.push(`(TikTok chặn tạm 403, thử lại lần ${k + 1})`);
      await wait(20000);
      await js(`document.querySelector('.row [data-act="dl"]').click()`);
      await waitIdle();
    }
  };
  const waitIdle = async () => until(async () => { const s = await js(`__app.items.map((j) => j.state)`); return !s.some((x) => x === 'run' || x === 'wait') ? s : null; }, 300000, 1000);
  const last = (url) => js(`__app.items.find((x) => x.url === ${JSON.stringify(url)})`);
  await js(`__app.setMode('video')`);
  await js(`document.getElementById('dlAll').click()`);
  await wait(2500);
  await shot('04-dang-tai');
  await waitIdle();
  const j1 = await last(URL1);
  const mp4ok = j1.state === 'done' && fs.existsSync(j1.file) && /\.mp4$/i.test(j1.file) && path.dirname(j1.file) === DIRS.youtube && fs.readFileSync(j1.file).subarray(4, 8).toString() === 'ftyp';
  ok('Tải video MP4 YouTube vào thư mục YouTube', mp4ok, j1.state === 'done' ? `${path.basename(j1.file)} · ${(j1.size / 1024).toFixed(0)} KB · ${j1.quality}` : j1.error);

  await js(`__app.setMode('audio')`);
  ok('MP3 mặc định 320 kbps', (await js('__app.effQuality')) === '320');
  await js(`__app.addClip(${JSON.stringify(URL1)})`);
  await js(`document.getElementById('dlAll').click()`);
  await waitIdle();
  const j2 = await js(`__app.items[0]`);
  ok('Tải âm thanh MP3 320 kbps', j2.state === 'done' && /\.mp3$/i.test(j2.file) && fs.existsSync(j2.file) && path.dirname(j2.file) === DIRS.youtube, j2.state === 'done' ? `${path.basename(j2.file)} · ${(j2.size / 1024).toFixed(0)} KB · ${j2.quality}` : j2.error);

  await js(`__app.setMode('video')`);
  await js(`__app.addClip(${JSON.stringify(TT1)})`);
  await until(() => js(`(() => { const x = __app.items[0]; return !x.loading; })()`), 60000, 1000);
  await js(`document.getElementById('dlAll').click()`);
  await waitIdle();
  await retry403();
  const t1 = await js(`__app.items[0]`);
  ok('TikTok: tải bản không logo vào thư mục TikTok', t1.state === 'done' && fs.existsSync(t1.file) && path.dirname(t1.file) === DIRS.tiktok && t1.format !== 'download', t1.state === 'done' ? `${path.basename(t1.file)} · ${t1.quality} · định dạng ${t1.format}` : t1.error);
  ok('TikTok H.265 được chuyển sang H.264 (xem được mọi máy)', t1.state === 'done' && /h264|avc/i.test(t1.vcodec || ''), t1.vcodec);
  ok('Video TikTok dọc ghi chất lượng theo cạnh ngắn (1080p)', t1.quality === '1080p', t1.quality);
  ok('Không còn ô tick xoá logo (TikTok luôn không logo)', !(await js(`!!document.getElementById('noLogo') || /xoá logo/i.test(document.querySelector('.cfg').textContent)`)));
  await shot('05-da-tai');

  const other = await js(`window.cn.download({ id: 'bbbbbbbbbbbb', url: 'https://vimeo.com/1', title: 'x', mode: 'video', quality: '360' }).then(() => 'không chặn', (e) => e.message)`);
  ok('Tiến trình chính cũng chặn link ngoài YouTube, TikTok', /YouTube, TikTok/.test(other), other);

  {
    const p0 = await js('__app.pending().length');
    await js(`__app.addClip('https://www.youtube.com/@YouTube/videos')`);
    const p1 = await js(`({ n: __app.pending().length, co: __app.items.some((x) => /@YouTube/.test(x.url)) })`);
    await js(`(() => { const x = __app.items.find((i) => /@YouTube/.test(i.url)); const b = x && document.querySelector('.row[data-id="' + x.id + '"] [data-act="dl"]'); if (b) b.click(); })()`);
    await wait(300);
    const p2 = await js(`({ run: __app.items.filter((x) => x.state === 'run' || x.state === 'wait').length, toast: document.getElementById('toast').textContent })`);
    ok('Link kênh / danh sách phát chưa có thông tin: không tính vào "Tải tất cả", bấm tải chỉ nhắc chờ', p1.co && p1.n === p0 && p2.run === 0 && /Đang lấy thông tin/.test(p2.toast), JSON.stringify({ p0, p1, p2 }));
    await until(() => js(`document.getElementById('plDlg').open || !__app.items.some((x) => /@YouTube/.test(x.url) && x.loading)`), 90000, 1000);
    await js(`(() => { const d = document.getElementById('plDlg'); if (d.open) d.close(); for (const x of [...__app.items]) if (/@YouTube/.test(x.url)) document.querySelector('.row[data-id="' + x.id + '"] [data-act="rm"]').click(); })()`);
    await wait(300);
  }

  await js(`__app.selectTab('tiktok')`);
  const tt = g.web.views.tiktok.webContents;
  await until(() => tt.getURL() && !tt.isLoading(), 40000);
  await wait(4000);
  ok('Tab TikTok mở trang TikTok', /tiktok\.com/.test(tt.getURL()) && g.web.tab === 'tiktok', tt.getURL());
  await shot('06-tiktok');

  await js(`__app.selectTab('youtube')`);
  win.webContents.setZoomFactor(2.2); await wait(1200);
  await js(`document.querySelector('.row:last-child').scrollIntoView({ block: 'end' }); document.getElementById('dlAll').scrollIntoView(); document.getElementById('url').focus();`);
  await wait(400);
  win.webContents.setZoomFactor(1); await wait(1500);
  const lay = await js(`(() => { const r = document.getElementById('webHost').getBoundingClientRect(); return { sy: document.scrollingElement.scrollTop, top: Math.round(document.querySelector('.topbar').getBoundingClientRect().top), hostY: Math.round(r.top) }; })()`);
  ok('Cửa sổ nhỏ lại rồi phóng to: không vỡ giao diện, trình duyệt đúng chỗ', lay.sy === 0 && lay.top === 0 && g.web.bounds.y === lay.hostY, JSON.stringify({ ...lay, viewY: g.web.bounds.y }));

  const rong = () => js(`(() => Math.round(document.querySelector('.cn-web').getBoundingClientRect().width / document.getElementById('main').getBoundingClientRect().width * 100))()`);
  await js(`__app.setWebPct(80)`);
  await wait(300);
  const w2 = await rong();
  ok('Trình duyệt rộng tối đa 65%', Math.abs(w2 - 65) <= 1, w2 + '%');
  await js(`__app.setWebPct(10)`);
  await wait(400);
  const w3 = await rong();
  const mainW = await js(`document.getElementById('main').getBoundingClientRect().width`);
  ok('Trình duyệt hẹp tối thiểu 50%, lớp trình duyệt co theo', Math.abs(w3 - 50) <= 1 && Math.abs(g.web.bounds.width / mainW * 100 - 50) <= 1.5, `${w3}% · lớp trình duyệt ${(g.web.bounds.width / mainW * 100).toFixed(1)}%`);
  await js(`document.getElementById('splitter').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await wait(900);
  const w4 = await rong();
  const luu = (await js('window.cn.state()')).prefs.webPct;
  ok('Nhấp đúp thanh giữa: về mặc định 65%, lưu lại, lớp trình duyệt theo', Math.abs(w4 - 65) <= 1 && luu === 65 && Math.abs(g.web.bounds.width / mainW * 100 - 65) <= 1.5, `${w4}% · lưu ${luu} · lớp trình duyệt ${(g.web.bounds.width / mainW * 100).toFixed(1)}%`);
  const F = g.webPctFrom;
  const doi = [F(40, false), F(undefined, false), F(25, false), F(45, false), F(55, false), F(60, false), F(50, true), F(65, true), F(90, true)].join(',');
  ok('Bề rộng lưu từ bản trước: 40 (chưa từng kéo) → 65, còn lại ép vào 50-65', doi === '65,65,50,50,55,60,50,65,65', doi);
  const tip = await js(`(() => { const s = document.getElementById('splitter'); return s.dataset.tip || s.title; })()`);
  ok('Chú thích thanh giữa không còn số cũ', /nhấp đúp về mặc định/.test(tip) && !/40|60|25/.test(tip), tip);

  {
    const { screen } = require('electron');
    const wa = screen.getPrimaryDisplay().workAreaSize;
    const kiem = () => js(`(() => { const L = document.querySelector('.cn-left').getBoundingClientRect(), bad = [];
      const xem = (sel) => { for (const el of document.querySelectorAll(sel)) { if (el.hidden || !el.offsetParent) continue; const r = el.getBoundingClientRect(); if (!r.width) continue;
        const cuon = !!el.closest('#rows'); // mục trong danh sách cuộn được: không xét mép dưới
        if (r.right > L.right - 17 || r.left < L.left + 17 || (!cuon && r.bottom > L.bottom + 1)) bad.push(sel + ' ' + Math.round(r.left - L.left) + '-' + Math.round(r.right - L.left) + '/' + Math.round(L.width) + (!cuon && r.bottom > L.bottom + 1 ? ' (thấp quá)' : '')); } };
      ['.url-row > *', '.list-head > *', '.list-acts:not([hidden]) > *', '.row', '.dir-row > *', '.cfg-opts > *', '#dlAll'].forEach(xem);
      for (const el of document.querySelectorAll('.row > *, .row-acts > *')) { const r = el.getBoundingClientRect(), p = el.closest('.row').getBoundingClientRect(); if (r.width && (r.right > p.right + .5 || r.left < p.left - .5)) bad.push('trong mục: ' + el.className); }
      const W = document.querySelector('.cn-web').getBoundingClientRect();
      for (const el of document.querySelectorAll('.web-bar > *')) { const r = el.getBoundingClientRect(); if (r.width && r.right > W.right - 5) bad.push('thanh trình duyệt: ' + (el.id || el.className)); }
      const u = document.getElementById('url').getBoundingClientRect(), t = document.querySelector('.row-title').getBoundingClientRect(), rows = document.getElementById('rows').getBoundingClientRect();
      return { trai: Math.round(L.width), cua: innerWidth + 'x' + innerHeight, oLink: Math.round(u.width), tenMuc: Math.round(t.width), danhSachCao: Math.round(rows.height), bad }; })()`);
    for (const [w, h] of [[1400, 900], [960, 1032], [683, 728], [640, 520]]) {
      win.unmaximize(); win.setSize(w, Math.min(h, wa.height)); await wait(1200);
      const k = await kiem();
      ok(`Cửa sổ ${w}×${h}, cột trái 35%: không tràn, không bị cắt`, k.bad.length === 0 && k.oLink >= 40 && k.tenMuc >= 60 && k.danhSachCao >= 60, JSON.stringify(k));
      await shot(`07-co-${w}x${h}`);
    }
    win.maximize(); await wait(1000);
  }

  {
    g.test.dryRun = true;
    const bbb = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
    const d1 = await js(`window.cn.download({ id: 'dry1', url: '${bbb}', title: 'x', mode: 'video', quality: 'best' })`);
    ok('YouTube "Tốt nhất": lấy bản 4K (không lấy bản 360p H.264)', d1.height === 2160 && !/^av01/.test(d1.vcodec), JSON.stringify(d1));
    const d2 = await js(`window.cn.download({ id: 'dry2', url: '${bbb}', title: 'x', mode: 'video', quality: '1080' })`);
    ok('YouTube 1080p: lấy bản 1080p H.264', d2.height === 1080 && /avc1|h264/.test(d2.vcodec), JSON.stringify(d2));
    let d3 = null;
    for (let k = 0; k < 4 && !(d3 && d3.height); k++) { d3 = await js(`window.cn.download({ id: 'dry3', url: ${JSON.stringify(TT1)}, title: 'x', mode: 'video', quality: 'best' }).catch((e) => ({ err: e.message }))`); if (!d3.height) await wait(8000); }
    ok('TikTok "Tốt nhất": lấy bản 1080p không logo', d3 && Math.min(d3.width, d3.height) === 1080 && d3.format !== 'download', JSON.stringify(d3));
    const pctDir = path.join(outDir, 'tai-ve', 'Thu 100% (a)');
    await js(`window.cn.testDir('youtube', ${JSON.stringify(pctDir)})`);
    const d4 = await js(`window.cn.download({ id: 'dry4', url: ${JSON.stringify(URL1)}, title: 'x', mode: 'video', quality: '360' }).catch((e) => ({ err: e.message }))`);
    ok('Thư mục lưu có dấu %: vẫn tải được', !!d4.format && !d4.err, JSON.stringify(d4));
    await js(`window.cn.testDir('youtube', ${JSON.stringify(DIRS.youtube)})`);
    const d5 = await js(`window.cn.download({ id: 'dry5', url: 'https://www.youtube.com/@YouTube/videos', title: 'x', mode: 'video', quality: '360' }).catch((e) => ({ err: e.message }))`);
    ok('Link kênh gửi thẳng vào lệnh tải: chỉ lấy 1 video', d5.count === 1, JSON.stringify(d5));
    g.test.dryRun = false;

    g.test.dlFail403 = 6; g.test.dlRetries = [];
    await js(`window.__stop1 = null; window.cn.download({ id: 'stop1', url: 'https://www.tiktok.com/@a/video/1000000098', title: 'x', mode: 'video', quality: '360' }).then(() => { window.__stop1 = 'tải xong'; }, (e) => { window.__stop1 = e.message; }); 0`);
    await until(() => g.test.dlRetries.length > 0, 10000, 100);
    const tStop = Date.now();
    await js(`window.cn.stop('stop1')`);
    const s1 = await until(() => js('window.__stop1'), 6000, 100);
    ok('Bấm Dừng lúc đang chờ thử lại: dừng ngay, không thử tiếp', s1 === 'Đã dừng' && Date.now() - tStop < 2000 && g.test.dlFail403 >= 4, `${s1} sau ${Date.now() - tStop} ms · đã thử lại ${g.test.dlRetries.join(',')}`);
    g.test.dlFail403 = 0;

    const BBB = 'aqz-KE-bpKQ';
    const fileDo = () => fs.readdirSync(DIRS.youtube).filter((f) => f.includes(`[${BBB}]`));
    const cu = fs.readdirSync(DIRS.youtube).filter((f) => !f.includes(`[${BBB}]`)).sort().join('|');
    const stopMid = async (id, how) => {
      await js(`window.__${id} = null; window.cn.download({ id: '${id}', url: 'https://www.youtube.com/watch?v=${BBB}', title: 'x', mode: 'video', quality: '1080' }).then(() => { window.__${id} = 'tải xong'; }, (e) => { window.__${id} = e.message; }); 0`);
      const co = await until(() => fileDo().some((f) => fs.statSync(path.join(DIRS.youtube, f)).size > 300 * 1024), 90000, 200);
      const luc = fileDo().join(' | ');
      await how();
      const r = await until(() => js(`window.__${id}`), 20000, 200);
      await wait(1000);
      return { co: !!co, luc, r, con: fileDo() };
    };
    const m1 = await stopMid('stop2', () => js(`window.cn.stop('stop2')`));
    ok('Dừng giữa lúc tải: xoá file dở, file đã tải trước đó còn nguyên', m1.co && m1.r === 'Đã dừng' && m1.con.length === 0 && fs.readdirSync(DIRS.youtube).sort().join('|') === cu, `đang tải: ${m1.luc} → ${m1.r}, còn ${m1.con.length} file dở`);
    const m2 = await stopMid('stop3', async () => { app.emit('before-quit', { preventDefault() {} }); });
    ok('Thoát ứng dụng lúc đang tải: dừng tiến trình tải, không để chạy ngầm', m2.co && m2.r === 'Đã dừng' && m2.con.length === 0, `${m2.r}, còn ${m2.con.length} file dở`);
  }

  {
    const A = g.webAllowed;
    const duoc = ['https://www.youtube.com/watch?v=x', 'https://accounts.youtube.com/accounts/SetSID', 'https://consent.youtube.com/m', 'https://youtu.be/abc', 'https://www.tiktok.com/login', 'https://vm.tiktok.com/abc',
      'https://accounts.google.com/v3/signin/identifier', 'https://accounts.google.com.vn/accounts/SetSID', 'https://myaccount.google.com/', 'https://www.google.com/sorry/index'];
    const khong = ['https://example.com/', 'https://evil.com/?accounts.google.com', 'https://youtube.com.evil.com/', 'https://youtube.com@evil.com/', 'https://google.com.evil.com/', 'https://accounts.google.evil.com/', 'https://notgoogle.com/', 'javascript:alert(1)', 'file:///C:/x', 'snssdk1233://x'];
    ok('Danh sách trang được mở trong trình duyệt bên phải', duoc.every((u) => A(u)) && khong.every((u) => !A(u)), `sai: ${[...duoc.filter((u) => !A(u)), ...khong.filter((u) => A(u))].join(', ') || 'không'}`);
    await js(`__app.selectTab('youtube')`);
    const y2 = g.web.views.youtube.webContents;
    g.test.blocked = [];
    await vjs(y2, `location.href = 'https://example.com/?thu=1'; 0`, 3000);
    await until(() => g.test.blocked.length > 0, 8000, 200);
    await wait(500);
    ok('Trang trong trình duyệt tự chuyển sang trang khác: bị chặn, vẫn ở YouTube', g.test.blocked.some((u) => /example\.com/.test(u)) && /youtube\.com/.test(y2.getURL()), `${g.test.blocked.join(', ')} · ${y2.getURL().slice(0, 50)}`);
    let chan = null;
    y2.session.once('will-download', (e) => { chan = e.defaultPrevented; });
    y2.downloadURL('https://www.youtube.com/favicon.ico');
    await until(() => chan !== null, 8000, 200);
    ok('Trang web không tự tải được file về máy', chan === true, String(chan));
    g.test.blocked = null;
    const fe = g.friendlyError('WARNING: x\nERROR: [youtube] abc: Something new broke; please report this issue on  https://github.com/yt-dlp/yt-dlp/issues?q= , filling out the appropriate issue template. Confirm you are on the latest version using  yt-dlp -U');
    ok('Lỗi lạ của bộ tải: hiện câu tiếng Việt, không lộ tên công cụ', !!fe && !/yt-dlp|ffmpeg|github|ERROR/i.test(fe), fe);
  }

  await wait(800);
  const saved = (await js('window.cn.state()')).items;
  ok('Lưu danh sách tải', saved.length === (await js('__app.items.length')), `${saved.length} mục`);
  ok('Không có lỗi trên console', errors.length === 0, errors.slice(0, 4).join(' | '));
}
