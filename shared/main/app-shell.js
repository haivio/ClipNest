'use strict';

// Khung dùng chung cho tiến trình chính: nhật ký lỗi, cửa sổ chính, cài đặt.
const { BrowserWindow, nativeTheme, shell } = require('electron');
const { viTriCuaSo, nhoCuaSo } = require('./cua-so.js');
const fs = require('fs');
const path = require('path');

/* ---------------- Nhật ký lỗi ---------------- */

function createLog(file) {
  function log(msg) {
    const line = `[${new Date().toISOString()}] ${msg}\n`;
    console.error(line.trim());
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, file + '.old');
      fs.appendFileSync(file, line);
    } catch { }
  }
  process.on('uncaughtException', (err) => log('uncaughtException: ' + (err.stack || err)));
  process.on('unhandledRejection', (err) => log('unhandledRejection: ' + (err && err.stack ? err.stack : err)));
  return log;
}

/* ---------------- Cài đặt ---------------- */

function createSettings(file, defaults) {
  let data = { ...defaults };
  try { data = { ...defaults, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { }
  let timer = null;
  function saveNow() {
    clearTimeout(timer);
    timer = null;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
      fs.renameSync(file + '.tmp', file);
    } catch (err) { console.error('Không lưu được cài đặt:', err); }
  }
  return {
    get: () => data,
    set(patch) { Object.assign(data, patch); clearTimeout(timer); timer = setTimeout(saveNow, 300); },
    flush: () => { if (timer) saveNow(); },
  };
}

/* ---------------- Cửa sổ chính ---------------- */

// Tạo cửa sổ chính co giãn, nhớ cỡ và vị trí lần trước.
function createMainWindow({ title, icon, preload, file, url, bg = ['#0b0d10', '#f3f4f6'], navigate = false }) {
  const win = new BrowserWindow({
    ...viTriCuaSo(),
    title,
    backgroundColor: nativeTheme.shouldUseDarkColors ? bg[0] : bg[1],
    icon: icon && (typeof icon !== 'string' || fs.existsSync(icon)) ? icon : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload, contextIsolation: true, sandbox: true },
  });
  nhoCuaSo(win);
  if (url) win.loadURL(url); else win.loadFile(file);
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (/^https:\/\//.test(u)) shell.openExternal(u);
    return { action: 'deny' };
  });
  if (!navigate) win.webContents.on('will-navigate', (e) => e.preventDefault());
  return win;
}

module.exports = { createLog, createSettings, createMainWindow };
