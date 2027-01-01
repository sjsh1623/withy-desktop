'use strict';

const {
  app, BrowserWindow, ipcMain, shell, Notification, nativeImage, nativeTheme, screen, session, globalShortcut,
} = require('electron');
const path = require('node:path');

// 자동 점검은 쓰던 앱과 자료 폴더를 나눠 쓴다 — 로그인도 한 번만 켜기 잠금도 건드리지 않게.
if (process.env.WITHY_SMOKE) app.commandLine.appendSwitch('use-mock-keychain');
if (process.env.WITHY_SMOKE) app.setPath('userData', path.join(path.resolve(process.env.WITHY_SMOKE), 'userdata'));

const {
  SERVERS, PROTOCOL, APP_ID, overrideUrl, serverOf,
  isInternalUrl, isOAuthPopupUrl, isGoogleAuthUrl, deepLinkToPath,
} = require('./config');
const settings = require('./settings');
const windowState = require('./windowState');
const { t } = require('./strings');
const { frameOptions, refreshFrame, coverFrame } = require('./frame');
const { buildMenu } = require('./menu');
const { syncTray } = require('./tray');
const { createQuick } = require('./quick');
const prefs = require('./prefs');
const { createLock } = require('./lock');
const { saveToDownloads } = require('./downloads');
const { beginExternalAuth, endExternalAuth, onAuthResult } = require('./auth');
const { initAutoUpdate, checkForUpdates, installUpdate } = require('./updates');

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const PRELOAD = path.join(__dirname, 'preload.js');
const OFFLINE_PAGE = path.join(__dirname, 'offline.html');
const asset = name => path.join(__dirname, 'assets', name);

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** 작은 대화창 — 종류마다 하나. @type {Record<string, BrowserWindow | null>} */
const popups = { chat: null, moa: null };
const POPUPS = {
  chat: { path: '/chat', title: 'chatWindow', pin: 'pinChat' },
  moa: { path: '/agent', title: 'moaWindow', pin: 'pinMoa' },
};
// 지금 로그인한 사람이 띄울 수 있는 창. 웹이 알려 준다(예전 웹은 채팅만 안다).
let canOpen = { chat: true, moa: false };

let origin = SERVERS.prod;     // 지금 보고 있는 서버
let rendererReady = false;     // 큰 창의 웹이 메시지를 받을 수 있는지
let pendingPath = null;        // 그 전에 눌린 화면 이동
let pendingCommand = null;     // 그 전에 눌린 명령
let shell2 = false;            // 지금 서버의 웹이 셸 2를 아는지(예전 웹에는 빠른 입력 화면이 없다)
let updateReady = false;
let quitting = false;

const alive = win => !!win && !win.isDestroyed();
const kindOf = win => Object.keys(popups).find(k => popups[k] === win) || null;
const openPopups = () => Object.values(popups).filter(alive);
const urlFor = routePath => new URL(`/withy${routePath.startsWith('/') ? '' : '/'}${routePath}`, origin).toString();

// ── 창 ─────────────────────────────────────────────────────────────────────

/** 웹이 위쪽을 직접 그리는 창들. */
const ownsTop = new WeakSet();

function openWindow(key, size, title, url, place) {
  const { __maximized, ...bounds } = windowState.restore(key, size);
  if (place && bounds.x === undefined) Object.assign(bounds, place(bounds));
  const win = new BrowserWindow({
    ...bounds,
    show: false,
    title,
    autoHideMenuBar: true,
    ...frameOptions(),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      additionalArguments: [`--withy-window=${key}`],
    },
  });
  windowState.track(key, win);
  wireWindow(win);
  if (lock.isLocked()) setImmediate(() => lock.sync()); // 잠긴 채 여는 창은 보이기 전에 덮는다

  // 첫 그림이 준비되면 보인다(흰 번쩍임 방지). 서버가 늦으면 3초 뒤에는 그냥 보인다 —
  // 켰는데 아무것도 안 나오는 것보다 낫다.
  const reveal = () => {
    if (!alive(win) || win.isVisible()) return;
    if (__maximized) win.maximize(); // 숨은 창도 바로 보이게 하는 함수라 먼저 부르면 빈 창이 번쩍인다
    win.show();
  };
  const late = setTimeout(reveal, 3000);
  win.once('ready-to-show', () => { clearTimeout(late); reveal(); });
  win.once('closed', () => clearTimeout(late));

  load(win, url);
  return win;
}

function createMainWindow(url = overrideUrl || urlFor('/home')) {
  const win = openWindow('main', { width: 1360, height: 860, minWidth: 1000, minHeight: 640 }, t('app'), url);
  mainWindow = win;

  win.webContents.on('did-navigate', (_e, to) => {
    rendererReady = false;
    noteServer(to);
  });

  // 아이콘이 켜져 있으면 창을 닫아도 앱은 남는다. 웹도 살아 있어야 알림을 받으니 숨기기만 한다.
  win.on('close', event => {
    if (quitting || !settings.get('tray')) return;
    event.preventDefault();
    if (win.isFullScreen()) {
      win.once('leave-full-screen', () => win.hide());
      win.setFullScreen(false);
    } else {
      win.hide();
    }
    if (isWin) trayHint();
  });
  win.on('closed', () => {
    mainWindow = null;
    rendererReady = false;
    quitIfEmpty();
  });
  return win;
}

/**
 * 채팅 · Moa를 작은 대화창으로 띄운다(⇧⌘C · ⇧⌘M). 종류마다 하나뿐이라 이미 떠 있으면 앞으로 가져온다.
 * 로그인은 같이 쓴다. 자리 · 크기 · 맨 위에 두기는 창마다 따로 기억한다.
 */
function openPopup(kind) {
  const spec = POPUPS[kind];
  if (!spec) return;
  if (lock.isLocked()) { focusMain(); afterUnlock = () => openPopup(kind); return; }
  const open = popups[kind];
  if (alive(open)) {
    if (open.isMinimized()) open.restore();
    open.show();
    open.focus();
    return;
  }
  const win = openWindow(kind, { width: 400, height: 680, minWidth: 340, minHeight: 460 }, t(spec.title), urlFor(spec.path), beside(kind));
  popups[kind] = win;
  pin(win, settings.get(spec.pin));
  win.on('closed', () => { popups[kind] = null; tellOpen(); quitIfEmpty(); });
  tellOpen();
}

/** 처음 띄울 때는 화면 오른쪽 아래에. 둘이 겹치지 않게 Moa는 채팅 왼쪽이다. */
const beside = kind => ({ width, height }) => {
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const step = width + 20;
  return {
    x: Math.max(workArea.x, workArea.x + workArea.width - step - (kind === 'moa' ? step : 0)),
    y: Math.max(workArea.y, workArea.y + workArea.height - height - 24),
  };
};

function pin(win, on) {
  win.setAlwaysOnTop(!!on, 'floating');
}

/** 어느 창이 떠 있는지 큰 창에 알린다 — 왼쪽 메뉴를 누르면 그 창을 앞으로 가져온다. */
function tellOpen() {
  if (!alive(mainWindow)) return;
  mainWindow.webContents.send('withy:windows-open', { chat: alive(popups.chat), moa: alive(popups.moa) });
}

/** 윈도우에서 아이콘을 껐으면 마지막 창을 닫을 때 끝낸다. 숨어 있는 빠른 입력 창은 세지 않는다. */
function quitIfEmpty() {
  if (!isMac && !settings.get('tray') && !alive(mainWindow) && !openPopups().length) app.quit();
}

/** 창마다 똑같이 지키는 것: 바깥 주소는 기본 브라우저로, 못 열면 다시 시도 화면으로. */
function wireWindow(win) {
  const wc = win.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    // 구글 로그인 창은 앱 안에서 끝낼 수 없다(패스키). 누가 부르든 기본 브라우저 로그인으로 바꾼다.
    if (isGoogleAuthUrl(url)) {
      beginExternalAuth('google');
      return { action: 'deny' };
    }
    // 애플 로그인 팝업은 결과를 window.opener 로 돌려주므로 앱 안에 진짜 자식 창으로 연다.
    if (isOAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 700,
          minimizable: false,
          autoHideMenuBar: true,
          // preload 를 넣지 않는다 — 애플 화면에 우리 다리를 놓을 까닭이 없다.
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
        },
      };
    }
    // 작은 창은 정해진 화면만 띄운다. 나머지는 큰 창에서.
    if (isInternalUrl(url)) load(win === quick.window() || kindOf(win) ? focusMain() : win, url);
    else openOutside(url);
    return { action: 'deny' };
  });

  // 로그인 팝업에서 또 여는 창(비밀번호 찾기 같은 것)은 기본 브라우저로.
  wc.on('did-create-window', child => {
    child.webContents.setWindowOpenHandler(({ url }) => {
      openOutside(url);
      return { action: 'deny' };
    });
  });

  wc.on('will-navigate', (event, legacyUrl) => {
    const url = event.url || legacyUrl;
    if (isInternalUrl(url) || isOAuthPopupUrl(url)) return;
    event.preventDefault();
    openOutside(url);
  });

  // 새 페이지는 위쪽을 맡지 않은 상태에서 시작한다(preload 도 끌기 띠를 다시 그린다).
  wc.on('did-navigate', () => {
    ownsTop.delete(win);
    if (win !== quick.window()) refreshFrame(win, false);
  });

  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: 다른 주소로 넘어가느라 그만둔 것
    showOffline(win, { code: String(code), desc: desc || '', url: url || '' });
  });

  wc.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    showOffline(win, { code: 'crash', desc: details.reason, url: urlFor('/home') });
  });

  // 웹의 긴 제목 대신 앱 이름을 둔다(작업 표시줄 · 윈도우 메뉴에 보인다).
  win.on('page-title-updated', event => event.preventDefault());
}

function openOutside(url) {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) void shell.openExternal(url);
}

function showOffline(win, query) {
  // 빠른 입력 창에는 다시 시도 화면을 띄우지 않는다. 다음에 부를 때 다시 연다(quick.js).
  if (!alive(win) || win === quick.window()) return;
  void win.loadFile(OFFLINE_PAGE, { query });
}

function load(win, url) {
  win.loadURL(url).catch(() => { /* did-fail-load 가 처리한다 */ });
}

function focusMain() {
  if (!alive(mainWindow)) return createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  return mainWindow;
}

// ── 서버(운영 · 개발) ──────────────────────────────────────────────────────

/** 웹 안에서 서버를 바꾸면 주소가 바뀐다. 다음에 켤 때 그 서버로 열고 다른 창도 맞춘다. */
function noteServer(url) {
  if (!isInternalUrl(url)) return;
  const next = new URL(url).origin;
  if (next === origin) return;
  origin = next;
  shell2 = false;
  const server = serverOf(url);
  if (server && !overrideUrl) settings.set('server', server);
  quick.reset();
  canOpen = { chat: true, moa: false };
  for (const kind of Object.keys(popups)) if (alive(popups[kind])) load(popups[kind], urlFor(POPUPS[kind].path));
  refreshMenus();
}

function backToProd() {
  load(focusMain(), `${SERVERS.prod}/withy/home`);
}

// ── 웹에 말 걸기 ───────────────────────────────────────────────────────────

/** 화면을 옮긴다. 웹이 아직 못 받으면 그 주소를 바로 연다. */
function sendNavigate(routePath) {
  const win = focusMain();
  if (lock.isLocked()) { afterUnlock = () => sendNavigate(routePath); return; }
  if (rendererReady) {
    win.webContents.send('withy:navigate', routePath);
  } else {
    pendingPath = routePath;
    load(win, urlFor(routePath));
  }
}

/** 메뉴 · 단축키 명령(새 지출, 찾기 …). */
function sendCommand(command, payload = null) {
  const win = focusMain();
  if (lock.isLocked()) { afterUnlock = () => sendCommand(command, payload); return; }
  if (rendererReady) win.webContents.send('withy:command', { command, payload });
  else pendingCommand = { command, payload };
}

function openDeepLink(rawUrl) {
  const routePath = deepLinkToPath(rawUrl);
  if (!routePath) return;
  if (app.isReady()) sendNavigate(routePath);
  else pendingPath = routePath;
}

// ── 앱 잠금 ────────────────────────────────────────────────────────────────

let afterUnlock = null;        // 잠긴 동안 누른 알림 · 메뉴. 푼 뒤에 한다
const lock = createLock({
  windows: () => [mainWindow, ...openPopups()].filter(alive),
  focusMain,
  paint: (win, tone) => coverFrame(win, tone, ownsTop.has(win)),
  onLock: () => { afterUnlock = null; quick.hide(); },
  opened: () => { const go = afterUnlock; afterUnlock = null; go?.(); },
  changed: () => {
    refreshMenus();
    for (const win of [mainWindow, ...openPopups()]) if (alive(win)) win.webContents.send('withy:lock', lock.forWeb());
  },
  // 떠 있는 웹이 로그인을 다시 적지 못하게 먼저 비운다.
  signOut: async () => {
    for (const win of openPopups()) win.destroy();
    quick.reset();
    const win = focusMain();
    await win.loadURL('about:blank').catch(() => {});
    await lock.clearData();
    load(win, urlFor('/login'));
  },
});

// ── 빠른 입력 ──────────────────────────────────────────────────────────────

const addInMain = () => sendCommand('quick-add');
const quick = createQuick({
  url: () => urlFor('/quick'),
  preload: PRELOAD,
  wire: wireWindow,
  fallback: addInMain,
});
const openQuick = () => (lock.isLocked() ? focusMain() : shell2 ? quick.open() : addInMain());

/** 웹이 셸 2를 안다고 처음 알려 왔을 때. 이제 단축키를 누르면 빠른 입력 창을 띄운다. */
function noteShell2(event) {
  if (shell2 || new URL(event.senderFrame.url).origin !== origin) return;
  shell2 = true;
}

// ── 메뉴 · 아이콘 · 알림 ───────────────────────────────────────────────────

function refreshMenus() {
  const toProd = origin === SERVERS.dev ? backToProd : undefined;
  buildMenu({ sendNavigate, sendCommand, openPopup, canOpen, openQuick, checkForUpdates, backToProd: toProd, lockNow: lock.isOn() ? lock.lockNow : undefined });
  syncTray(settings.get('tray'), {
    open: () => void focusMain(),
    quick: openQuick,
    popup: openPopup,
    canOpen,
    quit: () => app.quit(),
    backToProd: toProd,
    installUpdate: updateReady ? () => { quitting = true; installUpdate(); } : undefined,
  });
}

// 알림을 붙들고 있지 않으면 정리되면서 눌러도 반응이 없다.
const shownNotifications = new Set();
let lastNotice = { key: '', from: 0, at: 0 };

function notify({ title, body, silent, onClick }) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent });
  shownNotifications.add(n);
  const done = () => shownNotifications.delete(n);
  n.on('click', () => { done(); onClick(); });
  n.on('close', done);
  n.on('failed', done);
  n.show();
}

function trayHint() {
  if (settings.get('trayHintShown')) return;
  settings.set('trayHintShown', true);
  notify({ title: t('trayHintTitle'), body: t('trayHintBody'), silent: true, onClick: focusMain });
}

// ── 웹이 부르는 것(preload.js) ─────────────────────────────────────────────

/** 우리 주소의 웹이 보낸 것만 받는다. 로그인하느라 창에 잠깐 뜬 남의 화면은 듣지 않는다. */
const fromApp = event => !!event.senderFrame && isInternalUrl(event.senderFrame.url);
const on = (channel, fn) => ipcMain.on(channel, (event, arg) => { if (fromApp(event)) fn(arg, event); });
const onShell2 = (channel, fn) => on(channel, (arg, event) => { noteShell2(event); fn(arg, event); });
const winOf = event => BrowserWindow.fromWebContents(event.sender);

on('withy:ready', (_arg, event) => {
  if (winOf(event) !== mainWindow) return;
  rendererReady = true;
  if (pendingPath) event.sender.send('withy:navigate', pendingPath);
  if (pendingCommand) event.sender.send('withy:command', pendingCommand);
  pendingPath = null;
  pendingCommand = null;
});

on('withy:notify', (payload, event) => {
  const title = String(payload?.title || '');
  const body = String(payload?.body || '');
  if (!title && !body) return;
  const routePath = payload.routePath ? String(payload.routePath) : null;
  const hide = lock.hidesPush(); // 잠금을 켠 기기에는 금액과 이름을 빼고 띄운다
  const kind = POPUPS[payload.window] ? payload.window : null;
  if (watching(kind)) return;
  // 창이 둘 열려 있으면 같은 알림을 둘 다 부탁한다.
  const key = `${title}\n${body}`;
  const from = event.sender.id;
  const now = Date.now();
  if (key === lastNotice.key && from !== lastNotice.from && now - lastNotice.at < 5000) return;
  lastNotice = { key, from, at: now };
  notify({
    title: hide ? t('app') : title || t('app'),
    body: hide ? t('hiddenNotice') : body,
    silent: !!payload.silent,
    onClick: () => {
      if (kind) openPopup(kind);
      else if (routePath) sendNavigate(routePath);
      else focusMain();
    },
  });
});

/**
 * 이미 보고 있으면 알리지 않는다. 대화 알림은 그 대화를 보고 있을 때만 — 가계부를 보고 있으면 온 줄 모른다.
 * 어느 대화인지 말하지 않은 알림(일정 · 예전 웹)은 위디 창을 하나라도 보고 있으면 띄우지 않는다.
 */
function watching(kind) {
  if (lock.isLocked()) return false;
  const focused = [mainWindow, ...openPopups()].find(w => alive(w) && w.isFocused());
  if (!focused) return false;
  if (!kind || kindOf(focused) === kind) return true;
  if (focused !== mainWindow) return false;
  try {
    return new URL(focused.webContents.getURL()).pathname.replace(/\/$/, '').endsWith(`/withy${POPUPS[kind].path}`);
  } catch {
    return false;
  }
}

on('withy:badge', count => {
  const n = Math.max(0, Number(count) || 0);
  if (!isWin) {
    app.setBadgeCount(n);
  } else if (alive(mainWindow)) {
    // 16px 안에 숫자는 읽히지 않아서 점만 찍는다.
    mainWindow.setOverlayIcon(n ? nativeImage.createFromPath(asset('badge.png')) : null, n ? t('badge', n) : '');
  }
});

on('withy:open-external', url => { if (typeof url === 'string') openOutside(url); });
on('withy:open-chat-window', () => openPopup('chat'));
onShell2('withy:open-window', kind => openPopup(kind));
onShell2('withy:close-window', (_arg, event) => { const win = winOf(event); if (kindOf(win)) win.close(); });
onShell2('withy:open-in-main', routePath => { if (typeof routePath === 'string' && routePath.startsWith('/')) sendNavigate(routePath); });
onShell2('withy:can-open', (next, event) => {
  if (winOf(event) !== mainWindow) return;
  tellOpen();
  const chat = !!next?.chat;
  const moa = !!next?.moa;
  if (chat === canOpen.chat && moa === canOpen.moa) return;
  canOpen = { chat, moa };
  refreshMenus();
});
onShell2('withy:open-notification-settings', () => {
  void shell.openExternal(isMac ? `x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${APP_ID}` : 'ms-settings:notifications');
});
on('withy:begin-external-auth', provider => beginExternalAuth(provider === 'apple' ? 'apple' : 'google'));
on('withy:cancel-external-auth', () => endExternalAuth());

ipcMain.handle('withy:info', () => ({
  isDesktopApp: true,
  platform: process.platform,
  arch: process.arch,
  appVersion: app.getVersion(),
  electron: process.versions.electron,
}));

onShell2('withy:titlebar', (owned, event) => {
  const win = winOf(event);
  if (!win || win === quick.window()) return;
  if (owned) ownsTop.add(win);
  else ownsTop.delete(win);
  refreshFrame(win, !!owned);
});

on('withy:lang', lang => {
  if (!['ko', 'en'].includes(lang) || settings.get('lang') === lang) return;
  settings.set('lang', lang);
  refreshMenus();
  lock.sync();
});

ipcMain.handle('withy:lock-get', event => (fromApp(event) ? lock.forWeb() : null));
on('withy:lock-open', what => lock.start(what));
on('withy:lock-set', patch => void lock.change(patch));
on('withy:lock-owner', (id, event) => { if (winOf(event) === mainWindow && /^\d{1,19}$/.test(id)) lock.owner(id); });

onShell2('withy:set-theme', mode => {
  if (!['light', 'dark', 'system'].includes(mode)) return;
  settings.set('theme', mode);
  nativeTheme.themeSource = mode;
});

ipcMain.handle('withy:on-top', (event, next) => {
  const kind = fromApp(event) ? kindOf(winOf(event)) : null;
  if (!kind) return false;
  if (typeof next === 'boolean') {
    settings.set(POPUPS[kind].pin, next);
    pin(popups[kind], next);
  }
  return popups[kind].isAlwaysOnTop();
});

ipcMain.handle('withy:get-prefs', event => {
  if (!fromApp(event)) return null;
  noteShell2(event);
  return prefs.read();
});

ipcMain.handle('withy:set-prefs', (event, patch) => {
  if (!fromApp(event)) return null;
  noteShell2(event);
  const next = prefs.change(patch);
  refreshMenus();
  return next;
});

onShell2('withy:quick-ready', (_arg, event) => { if (winOf(event) === quick.window()) quick.ready(); });
onShell2('withy:open-quick', () => openQuick());
onShell2('withy:close-quick', () => quick.hide());
onShell2('withy:resize-quick', height => quick.resize(Number(height) || 0));

onShell2('withy:data-changed', (_arg, event) => {
  for (const win of [mainWindow, ...openPopups(), quick.window()]) {
    if (alive(win) && win.webContents !== event.sender) win.webContents.send('withy:data-changed');
  }
});

onAuthResult((result, focus) => {
  const win = focus ? focusMain() : mainWindow;
  if (alive(win)) win.webContents.send('withy:auth-result', result);
});

// ── 켜고 끄기 ──────────────────────────────────────────────────────────────

/** 알림과 클립보드만 허용한다. 마이크 · 카메라 · 위치 같은 나머지는 모두 거절. */
function lockPermissions() {
  const allowed = new Set(['notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) => {
    done(allowed.has(permission) && isInternalUrl(details.requestingUrl || wc.getURL()));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => (
    allowed.has(permission) && isInternalUrl(requestingOrigin)
  ));
}

function registerProtocol() {
  // 개발 실행(`electron .`)은 실행 파일이 Electron 이라 스크립트 경로까지 적어야 한다.
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
}

const linkIn = argv => argv.find(a => typeof a === 'string' && a.startsWith(`${PROTOCOL}://`));

if (isWin && !process.windowsStore) app.setAppUserModelId(APP_ID); // 스토어 앱은 윈도우가 정한 이름을 쓴다

// 앱은 하나만 켠다. 한 번 더 켜면 켜져 있던 창을 앞으로 가져온다.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // 윈도우는 링크를 실행 인자로, 맥은 open-url 로 준다(준비되기 전에 올 수도 있다).
  app.on('second-instance', (_event, argv) => {
    const link = linkIn(argv);
    if (link) openDeepLink(link);
    else focusMain();
  });
  app.on('open-url', (event, url) => {
    event.preventDefault();
    openDeepLink(url);
  });
  const coldLink = linkIn(process.argv);
  if (coldLink) pendingPath = deepLinkToPath(coldLink);

  app.whenReady().then(() => {
    nativeTheme.themeSource = settings.get('theme');
    origin = overrideUrl ? new URL(overrideUrl).origin : SERVERS[settings.get('server')] || SERVERS.prod;
    app.setAboutPanelOptions({ applicationName: t('app'), copyright: '© 2026 Andrew Studio' });
    lockPermissions();
    saveToDownloads();
    if (!process.env.WITHY_SMOKE) registerProtocol();

    lock.load();
    createMainWindow();
    refreshMenus();
    lock.watch();
    prefs.startQuickKey(() => (lock.isLocked() ? focusMain() : shell2 ? quick.toggle() : addInMain()));
    initAutoUpdate(version => {
      updateReady = true;
      refreshMenus();
      if (rendererReady && alive(mainWindow)) {
        mainWindow.webContents.send('withy:command', { command: 'update-ready', payload: { version } });
      }
    });

    nativeTheme.on('updated', () => {
      for (const win of [mainWindow, ...openPopups()]) refreshFrame(win, ownsTop.has(win));
    });
    app.on('activate', () => focusMain());

    if (process.env.WITHY_SMOKE) {
      require('./smoke').run({ dir: path.resolve(process.env.WITHY_SMOKE), main: () => mainWindow, quick, openQuick, lock });
    }
  });

  app.on('window-all-closed', () => quitIfEmpty());
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    endExternalAuth();
  });
}
