'use strict';

const { BrowserWindow, screen } = require('electron');
const { t } = require('./strings');

/**
 * 빠른 입력 창. 다른 앱을 쓰다가 단축키로 부르고, 적으면 바로 사라진다.
 *
 * 미리 만들어 숨겨 두고 보였다 숨겼다만 한다 — 부를 때 만들면 웹을 여는 동안 기다려야 한다.
 */
const WIDTH = 600;
const HEIGHT = 220;
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 480;
const TOP = 0.28;                         // 화면 위에서 28% 자리
const LOAD_WAIT_MS = 8000;
const STALE_MS = 6 * 60 * 60 * 1000;      // 오래 숨어 있으면 웹을 새로 받는다(배포가 반영되게)
const isMac = process.platform === 'darwin';

/**
 * @param {object} deps
 * @param {() => string} deps.url           지금 서버의 빠른 입력 주소
 * @param {string} deps.preload
 * @param {(win: BrowserWindow) => void} deps.wire  바깥 링크 막기
 * @param {() => void} deps.fallback        빠른 입력을 열지 못했을 때 대신 할 일
 */
function createQuick({ url, preload, wire, fallback }) {
  /** @type {BrowserWindow | null} */
  let win = null;
  let loading = null;    // Promise<boolean>
  let loadedAt = 0;
  let shownAt = 0;

  const alive = () => !!win && !win.isDestroyed();

  function load() {
    const target = win;
    loading = target.loadURL(url()).then(() => { loadedAt = Date.now(); return true; }, () => false);
    return loading;
  }

  function ensure() {
    if (alive()) return;
    win = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      show: false,
      title: t('quickEntry'),
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // 맥: 패널로 띄워야 쓰던 앱이 앞에 그대로 있고, 숨기면 바로 그 앱으로 돌아간다.
      ...(isMac ? { type: 'panel', hiddenInMissionControl: true } : {}),
      webPreferences: {
        preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: ['--withy-window=quick'],
      },
    });
    win.setAlwaysOnTop(true, 'floating');
    if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    wire(win);
    // 숨기자마자 다시 부르면 앞서 숨길 때의 blur 가 늦게 와서 새로 띄운 창을 닫아 버린다.
    // 막 띄운 때의 blur 는 잠깐 뒤에 정말 초점을 잃었는지 보고 정한다.
    win.on('blur', () => {
      const early = 150 - (Date.now() - shownAt);
      if (early <= 0) hide();
      else setTimeout(() => { if (alive() && !win.isFocused()) hide(); }, early);
    });
    win.on('hide', () => {
      if (Date.now() - loadedAt > STALE_MS) void load();
    });
    win.on('closed', () => { win = null; loading = null; });
    void load();
  }

  /** 웹이 다른 화면으로 넘겼으면 이 작은 창에 띄우지 않는다. */
  function usable() {
    try {
      return new URL(win.webContents.getURL()).pathname.replace(/\/$/, '').endsWith('/quick');
    } catch {
      return false;
    }
  }

  function place() {
    const { bounds, workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const [w, h] = win.getSize();
    const y = Math.round(bounds.y + bounds.height * TOP);
    win.setPosition(
      Math.round(bounds.x + (bounds.width - w) / 2),
      Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - h)),
    );
  }

  async function open() {
    ensure();
    if (win.isVisible()) { win.focus(); return; }
    const timeout = new Promise(resolve => { setTimeout(resolve, LOAD_WAIT_MS, false); });
    let ok = await Promise.race([loading, timeout]);
    // 켤 때 인터넷이 없었으면 한 번 더 열어 본다.
    if (!ok && alive() && !win.webContents.isLoading()) ok = await Promise.race([load(), timeout]);
    if (!alive()) return;
    if (!ok || !usable()) { fallback(); return; }
    place();
    shownAt = Date.now();
    win.show();
    win.focus();
    // 맥의 'show' 이벤트는 창이 화면에 가려져 있으면 오지 않는다. 보인 자리에서 바로 알린다.
    win.webContents.send('withy:quick-shown');
  }

  function hide() {
    if (alive() && win.isVisible()) win.hide();
  }

  return {
    ensure,
    open: () => void open(),
    toggle: () => (alive() && win.isVisible() ? hide() : void open()),
    hide,
    resize(height) {
      if (!alive()) return;
      const h = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(height)));
      const b = win.getBounds();
      if (b.height === h) return;
      win.setBounds({ ...b, height: h });
      if (isMac) win.invalidateShadow(); // 투명한 창의 그림자는 저절로 다시 그려지지 않는다
    },
    /** 서버를 바꾸면 예전 주소의 창은 버린다. */
    reset() {
      if (alive()) win.destroy();
    },
    window: () => (alive() ? win : null),
  };
}

module.exports = { createQuick };
