'use strict';

const { BrowserWindow, screen } = require('electron');
const { t } = require('./strings');

/**
 * 빠른 입력 창. 다른 앱을 쓰다가 단축키로 부르고, 적으면 바로 사라진다.
 *
 * 처음 부를 때 만들고, 숨긴 뒤 한동안 안 부르면 없앤다. 늘 숨겨 두면 한 번도 안 쓰는 사람도 메모리를 60~80MB 쓴다
 * (2026-12-29에 쟀다). 적던 글은 부를 때마다 웹이 비우니 없애도 잃는 게 없다.
 */
const WIDTH = 600;
const HEIGHT = 220;
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 480;
const TOP = 0.28;                         // 화면 위에서 28% 자리
const LOAD_WAIT_MS = 8000;
const DRAW_WAIT_MS = 3000;                // 웹을 받은 뒤 입력칸이 그려지기를 기다리는 시간
const KEEP_MS = 10 * 60 * 1000;           // 이어서 또 부르면 바로 뜨게, 숨긴 뒤 이만큼은 남겨 둔다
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
  let drawn = () => {};  // 웹이 입력칸을 그렸다고 알려 오면 부른다
  let opening = null;    // 여는 중에 또 부르면 같이 기다린다
  let sweeper = null;
  let shownAt = 0;

  const alive = () => !!win && !win.isDestroyed();

  function load() {
    const ready = new Promise(resolve => { drawn = resolve; });
    loading = win.loadURL(url()).then(async () => {
      // 받자마자 보이면 빈 창이 먼저 뜬다. 알리지 않는 웹이면 조금만 기다린다.
      await Promise.race([ready, new Promise(resolve => { setTimeout(resolve, DRAW_WAIT_MS); })]);
      return true;
    }, () => false);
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
      hasShadow: false, // 그림자까지 웹이 그린다. 맥이 또 그리면 테두리가 두 겹으로 보인다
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

  /** ms 뒤에도 숨어 있으면 창을 없앤다. */
  function sweep(ms = KEEP_MS) {
    clearTimeout(sweeper);
    sweeper = setTimeout(() => { if (alive() && !win.isVisible() && !opening) win.destroy(); }, ms);
  }

  function open() {
    opening ??= show().finally(() => { opening = null; if (alive() && !win.isVisible()) sweep(); });
    return opening;
  }

  async function show() {
    clearTimeout(sweeper);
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
    if (!alive() || !win.isVisible()) return;
    win.hide();
    sweep();
  }

  return {
    ready: () => drawn(),
    sweep,
    open: () => void open(),
    toggle: () => (alive() && win.isVisible() ? hide() : void open()),
    hide,
    resize(height) {
      if (!alive()) return;
      const h = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(height)));
      const b = win.getBounds();
      if (b.height === h) return;
      win.setBounds({ ...b, height: h });
    },
    /** 서버를 바꾸면 예전 주소의 창은 버린다. */
    reset() {
      if (alive()) win.destroy();
    },
    window: () => (alive() ? win : null),
  };
}

module.exports = { createQuick };
