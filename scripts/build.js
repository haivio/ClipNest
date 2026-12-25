'use strict';

// Build bằng esbuild; --release nén tối đa và biên dịch tiến trình chính sang bytecode.
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const release = process.argv.includes('--release');
const t0 = Date.now();

async function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  const common = { bundle: true, logLevel: 'warning', legalComments: 'none', charset: 'utf8', minify: release };
  await Promise.all([
    esbuild.build({
      ...common, entryPoints: [path.join(ROOT, 'src/main.js')], outfile: path.join(DIST, 'main.js'),
      platform: 'node', format: 'cjs', target: 'node20', external: ['electron', 'electron-updater', 'sharp', 'bytenode'], loader: { '.key': 'text' },
    }),
    esbuild.build({
      ...common, entryPoints: [path.join(ROOT, 'src/preload.js')], outfile: path.join(DIST, 'preload.js'),
      platform: 'node', format: 'cjs', target: 'node20', external: ['electron'],
    }),
    esbuild.build({
      ...common, entryPoints: [path.join(ROOT, 'src/web-preload.js')], outfile: path.join(DIST, 'web-preload.js'),
      platform: 'node', format: 'cjs', target: 'node20', external: ['electron'],
    }),
    esbuild.build({
      ...common, entryPoints: { app: path.join(ROOT, 'renderer/app.js') },
      outdir: path.join(DIST, 'renderer'), platform: 'browser', format: 'iife', target: 'chrome128',
    }),
    esbuild.build({
      ...common, entryPoints: { app: path.join(ROOT, 'renderer/style.css') },
      outdir: path.join(DIST, 'renderer'), loader: { '.woff2': 'file', '.woff': 'file' }, assetNames: 'fonts/[name]-[hash]',
    }),
  ]);
  if (release) compileMain();
  fs.copyFileSync(path.join(ROOT, 'renderer', 'index.html'), path.join(DIST, 'renderer', 'index.html'));
  fs.copyFileSync(path.join(ROOT, 'shared', 'brand', 'genio-96.png'), path.join(DIST, 'renderer', 'genio.png'));
  console.log(`Build xong trong ${((Date.now() - t0) / 1000).toFixed(1)} giây${release ? ' (bản phát hành)' : ''}`);
}

// Biên dịch tiến trình chính sang bytecode V8.
function compileMain() {
  const { spawnSync } = require('child_process');
  const electron = require('electron');
  const src = path.join(DIST, 'main.js'), jsc = path.join(DIST, 'app.jsc');
  const r = spawnSync(electron, [path.join(__dirname, 'compile-jsc.js'), src, jsc], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
  if (r.status !== 0 || !fs.existsSync(jsc)) throw new Error('Không biên dịch được bytecode: ' + (r.stderr || r.stdout));
  fs.writeFileSync(src, "'use strict';\nrequire('bytenode');\nrequire('./app.jsc');\n");
  console.log(`Tiến trình chính → bytecode (${(fs.statSync(jsc).size / 1024).toFixed(0)} KB)`);
}

main().catch((err) => { console.error(err); process.exit(1); });
