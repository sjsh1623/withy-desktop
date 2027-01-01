'use strict';

const { app, BrowserWindow, ipcMain, powerMonitor, safeStorage, session, systemPreferences, WebContentsView } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings');
const { lang, t } = require('./strings');

/**
 * 앱 잠금(2027-01-01). 창마다 우리 화면(lock.html)을 웹 위에 덮는다 — 웹이 못 떠도 잠기고, 비밀번호가 웹으로 가지 않는다.
 *
 * 비밀번호는 이 기기에만, 운영체제 보관함으로 암호화해 둔다. 휴대폰과 따로 정한다. 틀린 횟수는 확인하기 전에 먼저 적어서
 * 껐다 켜도 남는다. 파일을 못 읽는데 켠 표시(settings.lockOn)가 있으면 열어 주지 않는다 — 다시 로그인해야 들어온다.
 * 기다리는 시간 · 로그아웃 횟수는 휴대폰(tossa/mobile/lockStore.ts)과 같다.
 */
const LEN = 6;
const LOGOUT_AT = 10;
const AFTER = [60, 300, 1800];
const isMac = process.platform === 'darwin';
const PAGE = path.join(__dirname, 'lock.html');
const PRELOAD = path.join(__dirname, 'lockPreload.js');

const waitSeconds = n => (n < 5 ? 0 : n === 5 ? 30 : n === 6 ? 60 : n === 7 ? 300 : 1800);

/** 남이 먼저 눌러 볼 번호 — 같은 숫자, 차례대로, 두세 자리 되풀이. */
function weakPin(p) {
  if (/^(\d)\1+$/.test(p) || /^(\d\d)\1\1$/.test(p) || /^(\d{3})\1$/.test(p)) return true;
  const d = [...p].map(Number);
  return [1, 9].some(step => d.every((n, i) => i === 0 || n === (d[i - 1] + step) % 10));
}

const digest = (salt, pin) => crypto.scryptSync(pin, salt, 32).toString('hex');
const validPin = pin => typeof pin === 'string' && /^\d{6}$/.test(pin);

/**
 * @param {object} deps
 * @param {() => BrowserWindow[]} deps.windows    덮을 창들(빠른 입력은 빼고)
 * @param {() => BrowserWindow} deps.focusMain
 * @param {(win: BrowserWindow, tone: 'dark' | 'light' | null) => void} deps.paint  윈도우 창 단추 색
 * @param {() => void} deps.onLock                잠기는 순간 — 빠른 입력을 숨긴다
 * @param {() => Promise<void>} deps.signOut      웹을 비우고 로그인 화면으로
 * @param {() => void} deps.changed               웹과 메뉴에 알린다
 * @param {() => void} deps.opened                풀린 뒤 밀린 일을 한다
 */
function createLock(deps) {
  let conf = null;          // { salt, hash, bio, after, tries, until, hidePush, owner }
  let broken = false;       // 켜 뒀는데 파일을 못 읽는다
  let locked = false;
  let flow = null;          // 'setup' | 'change' | 'off' — 큰 창에만
  let flowOk = false;       // 지금 비밀번호를 맞혔다
  let asking = false;
  let openedAt = 0;         // 마지막으로 열거나 켠 때. Touch ID는 자리 비운 시간을 0으로 돌리지 않아서 이때부터 센다
  /** @type {Map<BrowserWindow, WebContentsView>} */
  const covers = new Map();

  const file = () => path.join(app.getPath('userData'), 'lock.json');
  const kind = () => {
    try { return isMac && systemPreferences.canPromptTouchID() ? 'touch' : null; } catch { return null; }
  };

  function load() {
    try {
      const box = JSON.parse(fs.readFileSync(file(), 'utf8'));
      const raw = box.enc ? safeStorage.decryptString(Buffer.from(box.data, 'base64')) : box.data;
      const c = JSON.parse(raw);
      if (!c.salt || !c.hash) throw new Error('empty');
      conf = c;
    } catch {
      conf = null;
      broken = settings.get('lockOn');
    }
    locked = !!conf || broken;
  }

  /** 못 적으면 예외를 던진다 — 횟수를 못 세는데 열어 주면 안 된다. */
  function save(next) {
    const raw = JSON.stringify(next);
    const enc = safeStorage.isEncryptionAvailable();
    const body = JSON.stringify({ enc, data: enc ? safeStorage.encryptString(raw).toString('base64') : raw });
    fs.writeFileSync(`${file()}.new`, body, { mode: 0o600 });
    fs.renameSync(`${file()}.new`, file());
    conf = next;
    settings.set('lockOn', true);
  }
  function clear() {
    fs.rmSync(file(), { force: true });
    settings.set('lockOn', false);
    conf = null;
    broken = false;
  }

  // ── 덮기 ──

  function fit(win, view) {
    const [width, height] = win.getContentSize();
    view.setBounds({ x: 0, y: 0, width, height });
  }

  function cover(win) {
    if (!win || win.isDestroyed()) return;
    let view = covers.get(win);
    if (!view) {
      view = new WebContentsView({ webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true } });
      view.setBackgroundColor(flow ? '#FFFFFF' : '#26352F');
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      view.webContents.on('will-navigate', e => e.preventDefault());
      covers.set(win, view);
      win.contentView.addChildView(view);
      const refit = () => fit(win, view);
      win.on('resize', refit);
      const focus = () => { if (covers.get(win) === view) view.webContents.focus(); };
      win.on('focus', focus);
      view.stop = () => { if (!win.isDestroyed()) { win.off('resize', refit); win.off('focus', focus); } };
      win.once('closed', () => { if (covers.get(win) === view) { covers.delete(win); view.webContents.close(); } });
      void view.webContents.loadFile(PAGE).then(() => { if (win.isFocused()) focus(); }, () => {});
    }
    fit(win, view);
    deps.paint(win, locked ? 'dark' : 'light');
    if (win.isFocused()) view.webContents.focus();
  }

  function uncover(win, view) {
    covers.delete(win);
    view.stop();
    if (!win.isDestroyed()) {
      win.contentView.removeChildView(view);
      deps.paint(win, null);
      if (win.isFocused()) win.webContents.focus();
    }
    view.webContents.close();
  }

  /** 지금 상태에 맞게 덮거나 걷는다. */
  function sync() {
    const main = deps.windows()[0];
    for (const win of deps.windows()) if (locked || (flow && win === main)) cover(win);
    for (const [win, view] of [...covers]) if (!locked && !(flow && win === main)) uncover(win, view);
    for (const view of covers.values()) view.webContents.send('lock:state', state());
  }

  function lockNow() {
    if (!conf || locked) return;
    locked = true;
    flow = null;
    deps.onLock();
    sync();
    deps.changed();
  }
  function unlock() {
    openedAt = Date.now();
    locked = false;
    sync();
    deps.changed();
    deps.opened();
  }

  function start(what) {
    if (locked || !['setup', 'change', 'off'].includes(what) || (what === 'setup') !== !conf) return;
    flow = what;
    flowOk = what === 'setup';
    deps.focusMain();
    sync();
  }
  function endFlow() {
    flow = null;
    flowOk = false;
    sync();
  }

  // ── 덮개 화면이 부르는 것 ──

  const state = () => ({
    lang: lang(), mac: isMac, mode: locked ? 'lock' : flow, asked: flowOk, broken,
    touch: !!conf?.bio && !!kind(), canTouch: !!kind(),
    tries: conf?.tries || 0, until: conf?.until || 0, logoutAt: LOGOUT_AT, firstWait: waitSeconds(5),
  });

  function check(pin) {
    if (!conf || !validPin(pin) || conf.until > Date.now()) return { ok: false };
    const tries = conf.tries + 1;
    const wait = waitSeconds(tries);
    const clean = { ...conf, tries: 0, until: 0 };
    save({ ...conf, tries, until: wait ? Date.now() + wait * 1000 : 0 });
    if (!crypto.timingSafeEqual(Buffer.from(digest(clean.salt, pin), 'hex'), Buffer.from(clean.hash, 'hex'))) {
      return { ok: false, out: tries >= LOGOUT_AT };
    }
    save(clean);
    return { ok: true };
  }

  /** 로그아웃을 먼저 끝내고 잠금을 지운다. 거꾸로 하면 그 사이에 앱을 꺼서 잠금 없이 들어온다. */
  async function signOut() {
    await deps.signOut();
    clear();
    settings.set('lockAgain', true);
    flow = null;
    unlock();
  }

  async function touch(reason) {
    if (asking || !kind()) return false;
    asking = true;
    try { await systemPreferences.promptTouchID(reason); return true; } catch { return false; } finally { asking = false; }
  }

  const fromCover = event => [...covers.values()].some(v => v.webContents === event.sender);
  const handle = (name, fn) => ipcMain.handle(`lock:${name}`, (event, ...args) => (fromCover(event) ? fn(...args) : null));

  handle('state', state);
  handle('pin', async (pin, next) => {
    if (!locked && !flow) return null;
    const r = check(pin);
    if (r.out) { await signOut(); return r; }
    if (r.ok && locked) {
      unlock();
      // '다음부터 Touch ID로 열기'를 체크하고 비밀번호를 맞혔다 — 연 뒤에 지문을 한 번 확인하고 켠다.
      if (next === true && !conf.bio && kind()) void touch(t('touchReason')).then(ok => { if (ok && conf) { save({ ...conf, bio: true }); deps.changed(); } });
    }
    else if (r.ok && flow === 'off') { clear(); endFlow(); deps.changed(); } else if (r.ok) flowOk = true;
    return { ...r, state: state() };
  });
  handle('touch', async () => {
    if (!locked || !conf?.bio || conf.until > Date.now() || !await touch(t('touchReason'))) return false;
    if (!locked) return true;
    if (conf.tries) save({ ...conf, tries: 0, until: 0 });
    unlock();
    return true;
  });
  handle('new', pin => {
    if (locked || !flowOk || !validPin(pin)) return { ok: false };
    if (weakPin(pin)) return { ok: false, weak: true };
    const salt = crypto.randomUUID();
    const secret = { salt, hash: digest(salt, pin), tries: 0, until: 0 };
    save(conf ? { ...conf, ...secret } : { bio: false, after: 300, hidePush: true, owner: signedIn, ...secret });
    settings.set('lockAgain', false);
    openedAt = Date.now();
    deps.changed();
    return { ok: true };
  });
  handle('bio', async () => {
    if (locked || flow !== 'setup' || !conf || !await touch(t('touchReason'))) return false;
    save({ ...conf, bio: true });
    deps.changed();
    return true;
  });
  handle('weak', pin => weakPin(String(pin)));
  handle('close', () => { if (!locked) endFlow(); });
  handle('forgot', () => (locked ? signOut() : null));

  // ── 자리를 비웠을 때 ──

  function watch() {
    const away = () => Math.min(powerMonitor.getSystemIdleTime(), (Date.now() - openedAt) / 1000);
    setInterval(() => { if (conf && !locked && away() >= conf.after) lockNow(); }, 5000);
    // 컴퓨터를 잠그거나 재우면 시간을 기다리지 않는다.
    powerMonitor.on('lock-screen', lockNow);
    powerMonitor.on('suspend', lockNow);
  }

  // ── 웹(설정 화면)과 ──

  let signedIn = null;
  const forWeb = () => ({
    v: 1, on: !!conf, bio: !!conf?.bio, kind: kind(), after: conf?.after || 300,
    hidePush: !!conf?.hidePush, hideWidget: false,
  });
  async function change(patch) {
    if (!conf || locked) return;
    const next = {};
    if (AFTER.includes(patch?.after)) next.after = patch.after;
    if (typeof patch?.hidePush === 'boolean') next.hidePush = patch.hidePush;
    if (patch?.bio === false) next.bio = false;
    if (patch?.bio === true && await touch(t('touchReason'))) next.bio = true;
    if (conf && !locked && Object.keys(next).length) save({ ...conf, ...next });
    deps.changed();
  }
  /** 웹이 알려 준 지금 로그인한 사람. 다른 사람이면 앞사람의 잠금을 지우고, 비밀번호를 잊어 다시 로그인했으면 새로 묻는다. */
  function owner(id) {
    if (!id || locked) return;
    signedIn = String(id);
    if (conf && !conf.owner) save({ ...conf, owner: signedIn });
    else if (conf && conf.owner !== signedIn) { clear(); deps.changed(); }
    if (!conf && settings.get('lockAgain')) { settings.set('lockAgain', false); start('setup'); }
  }

  return {
    load, watch, sync, lockNow, start, forWeb, change, owner,
    isLocked: () => locked,
    isOn: () => !!conf,
    hidesPush: () => !!conf?.hidePush || broken,
    coverOf: win => covers.get(win) || null,
    clearData: async () => {
      await session.defaultSession.clearStorageData();
      await session.defaultSession.clearCache();
      session.defaultSession.flushStorageData();
    },
  };
}

module.exports = { createLock, weakPin, waitSeconds, LEN };
