'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

/**
 * 웹이 보는 전부. 알림이나 배지를 부탁할 수는 있어도 `shell` · `fs` · 아무 채널에는 닿지 못한다.
 *
 * 웹 쪽 짝은 tossa 레포의 `web/src/lib/desktop.ts` 다. 레포가 달라서 컴파일러가 어긋난 걸 못
 * 잡는다 — 이름과 모양을 바꾸면 두 곳을 같이 고친다. 예전 웹이 부르는 이름은 지우지 않는다.
 */

function subscribe(channel, handler) {
  if (typeof handler !== 'function') return () => {};
  const listener = (_event, payload) => {
    try { handler(payload); } catch { /* 웹 쪽 오류로 다리가 끊기면 안 된다 */ }
  };
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// ── 끌기 띠 ────────────────────────────────────────────────────────────────
//
// 웹이 창 위쪽을 직접 그리기 전까지(예전 웹 · 로그인 전 · 오프라인 화면) 위에 띠를 그려서, 창을
// 끌 수 있게 하고 내용이 창 단추에 깔리지 않게 민다. 페이지를 새로 열면 preload 도 새로 돌아서
// 저절로 처음 상태가 된다.
//
// 예전 웹은 자리를 style 속성으로 정한다. 그래서 화면 맨 위에 붙는 것(fixed · sticky)과 화면
// 높이를 꽉 채우는 것은 그 속성 글자로 골라 같이 내린다.

const STRIP = 38; // frame.js 의 STRIP 과 같아야 한다
const windowKind = (process.argv.find(a => a.startsWith('--withy-window=')) || '').split('=')[1] || 'main';
const hasStrip = windowKind !== 'quick' && process.platform !== 'linux';
let owned = false;
let buttonsGone = false; // 전체 화면이면 창 단추가 없으니 띠도 치운다

const on = 'html[data-withy-strip]';
const STRIP_CSS = `
#withy-strip { display: none; }
${on} #withy-strip {
  display: block; position: fixed; top: 0; left: 0; right: 0; height: ${STRIP}px;
  z-index: 2147483647; background: var(--bg, #F2F4F6); -webkit-app-region: drag; user-select: none;
}
${on} body { padding-top: ${STRIP}px !important; box-sizing: border-box; }
${on} body [style*="min-height: 100vh"] { min-height: calc(100vh - ${STRIP}px) !important; }
${on} body [style*="; height: 100vh"], ${on} body [style^="height: 100vh"] { height: calc(100vh - ${STRIP}px) !important; }
${on} body [style*="position: sticky"][style*="top: 0px"],
${on} body [style*="position: fixed"][style*="top: 0px"],
${on} body [style*="position: fixed"][style*="inset: 0px"] { top: ${STRIP}px !important; }
`;

function drawStrip() {
  const root = document.documentElement;
  if (!root) return;
  const show = !owned && !buttonsGone;
  root.toggleAttribute('data-withy-strip', show);
  if (show && !document.getElementById('withy-strip') && document.body) {
    const strip = document.createElement('div');
    strip.id = 'withy-strip';
    strip.setAttribute('aria-hidden', 'true');
    root.appendChild(strip);
  }
}

if (hasStrip) {
  webFrame.insertCSS(STRIP_CSS);
  // 첫 그림이 나오기 전에 자리를 잡으려고 <html> · <body> 가 생기는 순간을 기다린다.
  drawStrip();
  const seen = new MutationObserver(() => {
    drawStrip();
    if (document.body) seen.disconnect();
  });
  seen.observe(document, { childList: true, subtree: true });
  navigator.windowControlsOverlay?.addEventListener('geometrychange', event => {
    buttonsGone = !event.visible;
    drawStrip();
  });
}

// ── 웹에 보이는 것 ─────────────────────────────────────────────────────────

contextBridge.exposeInMainWorld('withyDesktop', {
  /** 늘 true — 이 값이 있으면 웹은 데스크탑 앱 안이라고 안다. */
  isDesktopApp: true,

  /** 껍데기 판 번호. 2 이상이면 아래 '셸 2', 3 이상이면 '셸 3', 4 이상이면 '셸 4'가 있다. */
  shell: 4,
  /** 이 창이 무엇인지: 'main' | 'quick' | 'chat' | 'moa' */
  window: windowKind,
  platform: process.platform,

  /** 웹 → 껍데기: 라우터가 살아났으니 밀린 링크를 보내 달라. */
  ready() {
    ipcRenderer.send('withy:ready');
  },

  /** 껍데기 → 웹: 화면 옮기기(메뉴 · 링크 · 알림을 누름). */
  onNavigate(handler) {
    return subscribe('withy:navigate', handler);
  },

  /** 껍데기 → 웹: `{ command, payload }` — quick-add, command-palette 같은 것. */
  onCommand(handler) {
    return subscribe('withy:command', handler);
  },

  /**
   * 컴퓨터 알림. `routePath` 는 눌렀을 때 갈 화면. 위디 창이 앞에 있으면 띄우지 않는다.
   * `window: 'chat' | 'moa'` 를 주면 누를 때 그 작은 창이 뜨고, 그 대화를 보고 있을 때만 띄우지 않는다.
   */
  notify(payload) {
    ipcRenderer.send('withy:notify', {
      title: payload?.title ?? '',
      body: payload?.body ?? '',
      routePath: payload?.routePath ?? null,
      silent: !!payload?.silent,
      window: payload?.window ?? null,
    });
  },

  /** 독 배지(맥) · 작업 표시줄 아이콘의 점(윈도우). */
  setBadge(count) {
    ipcRenderer.send('withy:badge', Number(count) || 0);
  },

  /** http(s) 주소를 기본 브라우저로 연다. */
  openExternal(url) {
    ipcRenderer.send('withy:open-external', String(url || ''));
  },

  /** 채팅을 따로 띄운다. */
  openChatWindow() {
    ipcRenderer.send('withy:open-chat-window');
  },

  /** 기본 브라우저로 로그인하고 결과를 기다린다. 까닭은 auth.js. */
  beginExternalAuth(provider) {
    ipcRenderer.send('withy:begin-external-auth', provider === 'apple' ? 'apple' : 'google');
  },

  cancelExternalAuth() {
    ipcRenderer.send('withy:cancel-external-auth');
  },

  /** 브라우저가 돌려준 `{ provider, idToken, error }`. */
  onAuthResult(handler) {
    return subscribe('withy:auth-result', handler);
  },

  /** `{ platform, arch, appVersion, electron }` */
  info() {
    return ipcRenderer.invoke('withy:info');
  },

  // ── 셸 2 ──

  /** 웹이 창 위쪽(끌기 영역)을 직접 그리면 true. */
  titlebar(value) {
    owned = !!value;
    if (hasStrip) drawStrip();
    ipcRenderer.send('withy:titlebar', owned);
  },

  /** 'light' | 'dark' | 'system' */
  setTheme(mode) {
    ipcRenderer.send('withy:set-theme', String(mode));
  },

  /** `{ openAtLogin, tray, quickKey, quickKeyOk }` */
  getPrefs() {
    return ipcRenderer.invoke('withy:get-prefs');
  },
  setPrefs(patch) {
    const p = patch || {};
    const clean = {};
    if (typeof p.openAtLogin === 'boolean') clean.openAtLogin = p.openAtLogin;
    if (typeof p.tray === 'boolean') clean.tray = p.tray;
    if (typeof p.quickKey === 'string') clean.quickKey = p.quickKey;
    return ipcRenderer.invoke('withy:set-prefs', clean);
  },

  openQuick() {
    ipcRenderer.send('withy:open-quick');
  },
  closeQuick() {
    ipcRenderer.send('withy:close-quick');
  },
  resizeQuick(height) {
    ipcRenderer.send('withy:resize-quick', Number(height) || 0);
  },
  onQuickShown(handler) {
    ipcRenderer.send('withy:quick-ready');
    return subscribe('withy:quick-shown', handler);
  },

  /** 이 창에서 저장했으니 다른 창에도 알려 달라. */
  dataChanged() {
    ipcRenderer.send('withy:data-changed');
  },
  onDataChanged(handler) {
    return subscribe('withy:data-changed', handler);
  },

  /** 컴퓨터 설정의 위디 알림 화면을 연다. 맥은 허용 창을 놓치면 거부로 굳어서 앱 안에서는 다시 물을 수 없다. */
  openNotificationSettings() {
    ipcRenderer.send('withy:open-notification-settings');
  },

  // ── 셸 3 — 채팅 · Moa 작은 창 ──

  /** 'chat' | 'moa'. 이미 떠 있으면 앞으로 가져온다. */
  openWindow(kind) {
    ipcRenderer.send('withy:open-window', String(kind));
  },
  /** 작은 창이 스스로 닫는다. 큰 창에서는 아무 일도 없다. */
  closeWindow() {
    ipcRenderer.send('withy:close-window');
  },
  /** 작은 창에 띄우지 않는 화면을 큰 창에서 연다. */
  openInMain(routePath) {
    ipcRenderer.send('withy:open-in-main', String(routePath));
  },
  /** 큰 창이 알린다: 지금 이 사람이 띄울 수 있는 창 `{ chat, moa }`. 메뉴가 따라 바뀐다. */
  setCanOpen(next) {
    ipcRenderer.send('withy:can-open', { chat: !!next?.chat, moa: !!next?.moa });
  },
  /** 떠 있는 작은 창 `{ chat, moa }`. 큰 창에만 온다. */
  onWindowsOpen(handler) {
    return subscribe('withy:windows-open', handler);
  },
  /** 이 창을 늘 맨 위에 둘지. 값을 안 주면 지금 값만 알려 준다. */
  onTop(next) {
    return ipcRenderer.invoke('withy:on-top', next);
  },

  /** 위디에서 고른 언어 'ko' | 'en'. 잠금 화면과 메뉴가 따른다(셸 4). */
  setLang(lang) {
    ipcRenderer.send('withy:lang', String(lang));
  },

  // ── 셸 4 — 앱 잠금. 비밀번호는 껍데기 화면(lock.html)에서만 누르고 웹으로 오지 않는다 ──
  lock: {
    /** `{ v, on, bio, kind: 'touch' | null, after, hidePush, hideWidget }` */
    get() {
      return ipcRenderer.invoke('withy:lock-get');
    },
    /** 'setup' | 'change' | 'off' — 껍데기가 화면을 띄워 묻는다. */
    open(what) {
      ipcRenderer.send('withy:lock-open', String(what));
    },
    /** `{ bio?, after?: 60 | 300 | 1800, hidePush? }` */
    set(patch) {
      ipcRenderer.send('withy:lock-set', { bio: patch?.bio, after: patch?.after, hidePush: patch?.hidePush });
    },
    /** 지금 로그인한 사람. 다른 사람이 로그인하면 앞사람의 잠금을 지운다. */
    owner(id) {
      ipcRenderer.send('withy:lock-owner', String(id));
    },
    onChange(handler) {
      return subscribe('withy:lock', handler);
    },
  },
});
