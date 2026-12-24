'use strict';

/**
 * 껍데기를 실제로 켜서 확인한다: node test/run.js [실행 파일]
 * 실행 파일을 안 주면 개발 실행(electron .)으로 돈다. 그림과 결과는 smoke/ 에 남는다.
 */
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'smoke');
const exe = process.argv[2] ? path.resolve(process.argv[2]) : require('electron');
const PORT = 4173;
const isMac = process.platform === 'darwin';

// 맥은 언어를 실행 인자로, 윈도우는 크로미엄 인자로 바꾼다.
const lang = code => (isMac ? ['-AppleLanguages', `(${code})`] : [`--lang=${code}`]);

const cases = [
  ['new-web', `http://127.0.0.1:${PORT}/withy/home?full`, 'ko'],       // 위쪽을 직접 그리는 새 웹
  ['old-web', `http://127.0.0.1:${PORT}/withy/home?classic`, 'en'],    // 위쪽을 안 그리는 웹 → 끌기 띠
  ['live', undefined, 'ko'],                                           // 지금 운영 웹
  ['dev-server', 'https://develop.andrew-studio.cloud/withy/home', 'ko'], // 메뉴에 '운영 서버로 돌아가기'
  ['offline', 'http://127.0.0.1:4999/withy/home', 'ko'],               // 서버에 못 닿을 때
];

const server = spawn(process.execPath, [path.join(__dirname, 'server.js'), String(PORT)], { stdio: 'inherit' });
let failed = 0;
setTimeout(() => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
    for (const [name, url, code] of cases) {
      const dir = path.join(outDir, name);
      const env = { ...process.env, WITHY_SMOKE: dir };
      delete env.ELECTRON_RUN_AS_NODE;
      if (url) env.WITHY_URL = url;
      else delete env.WITHY_URL;
      console.log(`--- ${name}`);
      const args = [...(process.argv[2] ? [] : [root]), ...lang(code)];
      const r = spawnSync(exe, args, { env, stdio: 'inherit', timeout: 180000 });
      fs.rmSync(path.join(dir, 'userdata'), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      if (r.status !== 0) { failed += 1; console.error(`${name}: exit ${r.status ?? r.signal}`); }
      try { console.log(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')); } catch { console.error(`${name}: no result.json`); }
    }
  } finally {
    server.kill();
    process.exitCode = failed ? 1 : 0;
  }
}, 700);
