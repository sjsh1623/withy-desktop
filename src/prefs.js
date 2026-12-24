'use strict';

const { app, globalShortcut, shell } = require('electron');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const settings = require('./settings');

/** 설정 화면이 읽고 바꾸는 값: 컴퓨터 켤 때 함께 열기 · 아이콘 · 빠른 입력 단축키. */

// ── 빠른 입력 단축키 ───────────────────────────────────────────────────────

let activeKey = null;   // 지금 등록돼 있는 키. 등록하지 못했으면 null
let onQuickKey = () => {};

/** 글자 하나만으로 등록하면 그 글자를 어디서도 못 치게 된다. 꾸밈 키가 있거나 F키여야 받는다. */
function validKey(accel) {
  const parts = String(accel).split('+').map(s => s.trim().toLowerCase());
  const key = parts.pop();
  if (!key) return false;
  const strong = parts.some(p => /^(command|cmd|control|ctrl|commandorcontrol|cmdorctrl|alt|option|altgr|super|meta)$/.test(p));
  return strong || /^f([1-9]|1\d|2[0-4])$/.test(key);
}

function register(accel) {
  if (!validKey(accel)) return false;
  try {
    return globalShortcut.register(accel, () => onQuickKey());
  } catch {
    return false; // 모르는 키 이름
  }
}

function startQuickKey(handler) {
  onQuickKey = handler;
  const key = settings.get('quickKey');
  if (register(key)) activeKey = key;
  else console.warn('[withy] quick key unavailable:', key);
}

/** 새 키를 못 잡으면 예전 키를 그대로 둔다. */
function changeQuickKey(accel) {
  if (accel === activeKey) return true;
  if (!register(accel)) return false;
  if (activeKey) globalShortcut.unregister(activeKey);
  activeKey = accel;
  settings.set('quickKey', accel);
  return true;
}

// ── 컴퓨터 켤 때 함께 열기 ─────────────────────────────────────────────────

// 스토어 앱은 시작 프로그램을 스스로 켤 수 없고 윈도우 설정에서 사용자가 켠다
// (build/appx-startup.xml). 지금 켜져 있는지는 읽을 수 있다: 2 = 켜짐.
const STORE_TASK = 'WithyStartup';

function storeStartupOn() {
  try {
    // …\WindowsApps\<이름>_<버전>_<칩>__<게시자>\app\Withy.exe
    const pkg = path.basename(path.dirname(path.dirname(process.execPath)));
    const family = `${pkg.split('_')[0]}_${pkg.split('_').pop()}`;
    const key = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\'
      + `AppModel\\SystemAppData\\${family}\\${STORE_TASK}`;
    const out = execFileSync('reg', ['query', key, '/v', 'State'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    return /State\s+REG_DWORD\s+0x2\b/i.test(out);
  } catch {
    return false;
  }
}

function openAtLogin() {
  return process.windowsStore ? storeStartupOn() : app.getLoginItemSettings().openAtLogin;
}

function setOpenAtLogin(on) {
  if (process.windowsStore) void shell.openExternal('ms-settings:startupapps');
  else app.setLoginItemSettings({ openAtLogin: on });
}

// ── 웹에 주는 모양 ─────────────────────────────────────────────────────────

function read() {
  return {
    openAtLogin: openAtLogin(),
    tray: settings.get('tray'),
    quickKey: activeKey || settings.get('quickKey'),
    quickKeyOk: !!activeKey,
  };
}

/** @param {{ openAtLogin?: boolean, tray?: boolean, quickKey?: string }} patch */
function change(patch) {
  let keyOk = true;
  if (typeof patch?.openAtLogin === 'boolean' && patch.openAtLogin !== openAtLogin()) setOpenAtLogin(patch.openAtLogin);
  if (typeof patch?.tray === 'boolean') settings.set('tray', patch.tray);
  if (typeof patch?.quickKey === 'string') keyOk = changeQuickKey(patch.quickKey);
  const now = read();
  return { ...now, quickKeyOk: now.quickKeyOk && keyOk };
}

module.exports = { read, change, startQuickKey };
