'use strict';

const { app, BrowserWindow, Menu, Notification, nativeTheme } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { hasTray } = require('./tray');
const { t } = require('./strings');

/**
 * 자동 점검. `WITHY_SMOKE=폴더` 로 켜면 창과 빠른 입력 창을 찍어 폴더에 남기고 스스로 끝낸다.
 * `web-*.png` 는 웹이 그린 것만(투명한 곳은 투명), `screen-*.png` 는 컴퓨터 화면 그대로다 —
 * 창 단추와 비치는 바탕은 뒤엣것으로 본다. 어긋난 게 있으면 result.json 에 적고 1로 끝낸다.
 */
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms); });

async function until(what, test, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await test();
    if (v) return v;
    if (Date.now() > end) throw new Error(`기다렸지만 안 됨: ${what}`);
    await wait(100);
  }
}

function shootScreen(file) {
  if (process.platform === 'darwin') return run('screencapture', ['-x', file]);
  if (process.platform === 'win32') {
    return run('powershell', ['-NoProfile', '-Command', [
      'Add-Type -AssemblyName System.Windows.Forms,System.Drawing',
      '$b=[System.Windows.Forms.SystemInformation]::VirtualScreen',
      '$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height',
      '[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Left,$b.Top,0,0,$i.Size)',
      `$i.Save('${file}')`,
    ].join(';')]);
  }
  return Promise.resolve();
}

function run(cmd, args) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout: 30000 }, err => {
      if (err) console.warn('[smoke] screen capture failed:', err.message);
      resolve();
    });
  });
}

/** @param {{ dir: string, main: () => BrowserWindow, quick: any, openQuick: () => void }} ctx */
async function run_(ctx) {
  const { dir, quick } = ctx;
  fs.mkdirSync(dir, { recursive: true });
  const out = {
    platform: process.platform, arch: process.arch, os: process.getSystemVersion(),
    electron: process.versions.electron, version: app.getVersion(), packaged: app.isPackaged,
    store: !!process.windowsStore, locale: app.getLocale(), checks: {},
  };
  const check = (name, ok, seen) => { out.checks[name] = ok ? 'ok' : { failed: seen === undefined ? true : seen }; };
  const js = (win, code) => win.webContents.executeJavaScript(code);
  const shoot = async (name, win) => {
    await wait(700); // 움직임이 끝나고 창 그림자까지 그려지게
    if (win) fs.writeFileSync(path.join(dir, `web-${name}.png`), (await win.webContents.capturePage()).toPNG());
    await shootScreen(path.join(dir, `screen-${name}.png`));
  };

  try {
    const win = await until('큰 창', () => ctx.main());
    await until('큰 창이 보임', () => win.isVisible());
    await until('웹을 다 엶', () => !win.webContents.isLoading(), 40000);
    await wait(2500);
    const item = accel => Menu.getApplicationMenu().items.flatMap(i => i.submenu.items).find(i => i.accelerator === accel);
    if (process.env.WITHY_SMOKE_LOCK) { // 앱 잠금만 빨리 본다
      await lockChecks({ win, lock: ctx.lock, js, check, item });
      throw 'lock only';
    }

    out.url = win.webContents.getURL();
    out.bounds = win.getBounds();
    out.menu = Menu.getApplicationMenu().items.map(i => ({
      [i.label]: i.submenu.items.filter(s => s.type !== 'separator' && s.visible).map(s => [s.label, s.accelerator].filter(Boolean).join('  ')),
    }));
    out.page = await js(win, `(() => {
      const s = document.getElementById('withy-strip');
      const o = navigator.windowControlsOverlay;
      const r = o && o.visible ? o.getTitlebarAreaRect() : null;
      return {
        shell: window.withyDesktop && withyDesktop.shell, platform: window.withyDesktop && withyDesktop.platform,
        node: typeof require + typeof process, title: document.title,
        strip: s ? getComputedStyle(s).display + ' ' + s.getBoundingClientRect().height : 'none',
        bodyTop: getComputedStyle(document.body).paddingTop,
        titlebar: r && { x: r.x, width: r.width, height: r.height, window: innerWidth },
        dark: matchMedia('(prefers-color-scheme: dark)').matches,
        lang: navigator.language,
      };
    })()`);
    check('창 제목은 앱 이름', ['위디', 'Withy'].includes(win.getTitle()), win.getTitle());
    check('아이콘', hasTray());
    await shoot('main', win);

    const isApp = out.url.startsWith('http');
    if (isApp) {
      check('셸 4', out.page.shell === 4, out.page.shell);
      check('웹에서 노드를 못 쓴다', out.page.node === 'undefinedundefined', out.page.node);
      const media = await js(win, `navigator.mediaDevices ? navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'granted', e => e.name) : 'none'`);
      check('마이크 거절', media !== 'granted', media);
      const note = await js(win, 'Notification.requestPermission()');
      check('알림 허용', note === 'granted', note);
    }

    const labels = Menu.getApplicationMenu().items.flatMap(i => i.submenu.items).map(i => i.label);
    const onDev = out.url.includes('//develop.');
    check('운영으로 돌아가기는 개발 서버에서만', labels.includes(t('backToProd')) === onDev, onDev);

    // 개발 서버의 진짜 웹으로 빠른 입력 창을 띄워 본다(로그인 전 안내가 나온다).
    if (onDev) {
      ctx.openQuick();
      const q = await until('빠른 입력 창', () => quick.window()?.isVisible() && quick.window());
      await wait(1000);
      out.quick = { url: q.webContents.getURL(), bounds: q.getBounds() };
      await shoot('quick', q);
      quick.hide();
    }

    // 예전 웹처럼 그린 시험 화면: 스크롤해도 끌기 띠 밑으로 들어가지 않는지.
    if (/\?classic/.test(out.url)) {
      const top = await js(win, `(scrollTo(0, 500), [document.getElementById('n'), document.getElementById('layer')].map(e => e.getBoundingClientRect().top))`);
      check('띠에 깔리지 않는다', top.every(y => y === 38), top);
    }

    // 시험 화면(test/)에서만: 약속 문서의 나머지를 하나씩 부른다.
    if (isApp && /\?full/.test(out.url)) {
      out.prefs = await js(win, 'withyDesktop.getPrefs()');
      check('단축키 등록', out.prefs.quickKeyOk && out.prefs.quickKey === 'Control+Alt+W', out.prefs);
      const bad = await js(win, `withyDesktop.setPrefs({ quickKey: 'W' })`);
      check('글자 하나는 거절하고 예전 키를 둔다', !bad.quickKeyOk && bad.quickKey === 'Control+Alt+W', bad);
      const moved = await js(win, `withyDesktop.setPrefs({ quickKey: 'Control+Alt+Shift+J' })`);
      check('단축키 바꾸기', moved.quickKeyOk && moved.quickKey === 'Control+Alt+Shift+J', moved);
      const noTray = await js(win, 'withyDesktop.setPrefs({ tray: false })');
      check('아이콘 끄기', !noTray.tray && !hasTray(), noTray);
      const back = await js(win, `withyDesktop.setPrefs({ tray: true, quickKey: 'Control+Alt+W' })`);
      check('되돌리기', back.tray && back.quickKeyOk && hasTray(), back);

      await js(win, `withyDesktop.setTheme('dark')`);
      await until('어두운 화면', () => js(win, `matchMedia('(prefers-color-scheme: dark)').matches`));
      check('밝기 저장', JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'))).theme === 'dark');
      await shoot('dark', win);
      await js(win, `withyDesktop.setTheme('light')`);

      check('빠른 입력 창은 부르기 전에 없다', !quick.window());
      await js(win, 'withyDesktop.openQuick(); withyDesktop.openQuick()'); // 여는 중에 또 눌러도 한 번만 뜬다
      const q = await until('빠른 입력 창', () => quick.window()?.isVisible() && quick.window());
      await until('보였다고 알림', () => js(q, 'window.shown === 1'));
      out.quick = { bounds: q.getBounds(), onTop: q.isAlwaysOnTop(), focused: q.isFocused(), strip: await js(q, `!!document.getElementById('withy-strip')`) };
      check('빠른 입력 크기', q.getBounds().width === 600 && q.getBounds().height === 220, q.getBounds());
      await shoot('quick', q);
      await js(q, 'withyDesktop.resizeQuick(900)');
      await until('높이는 480까지', () => q.getBounds().height === 480);
      await js(q, 'withyDesktop.resizeQuick(320)');
      await until('높이 320', () => q.getBounds().height === 320);
      await shoot('quick-tall', q);
      await js(q, 'withyDesktop.dataChanged()');
      await until('큰 창이 바뀐 걸 앎', () => js(win, 'window.changed === 1'));
      check('보낸 창에는 돌려보내지 않는다', await js(q, 'window.changed === 0'));
      await js(q, 'withyDesktop.closeQuick()');
      await until('숨음', () => !q.isVisible());
      ctx.openQuick();
      await until('다시 보임', () => q.isVisible());
      await until('다시 보였다고 알림', () => js(q, 'window.shown === 2'));
      await wait(400);
      win.focus();
      await until('다른 창을 누르면 숨음', () => !q.isVisible());

      // 메뉴 → 웹. 창을 닫아도 앱은 남고, 메뉴를 누르면 다시 나온다.
      item('CommandOrControl+N').click();
      await until('새 지출 명령', () => js(win, `commands.includes('quick-add')`));
      win.close();
      await until('닫으면 숨음', () => !win.isDestroyed() && !win.isVisible());
      if (Notification.isSupported()) {
        const show = Notification.prototype.show;
        out.notification = [];
        Notification.prototype.show = function () {
          for (const e of ['show', 'failed']) this.on(e, (_e, why) => out.notification.push([this.title, e, why].filter(Boolean).join(' ')));
          show.call(this);
        };
        await js(q, `withyDesktop.notify({ title: '민준', body: '저녁에 장 보고 들어갈게', routePath: '/chat' })`);
        await wait(2500);
        // 윈도우 러너는 방해 금지라 알림이 바로 뜨지 않고 알림 센터에 쌓인다.
        if (process.platform === 'win32') { await run('explorer', ['ms-actioncenter:']); await wait(2500); }
        await shoot('notify');
      }
      item('CommandOrControl+2').click();
      await until('메뉴를 누르면 다시 보임', () => win.isVisible());
      await until('가계부로', () => js(win, `paths.includes('/ledger')`));

      item('CommandOrControl+Shift+C').click();
      const chat = await until('채팅 창', () => BrowserWindow.getAllWindows().find(w => ['위디 채팅', 'Withy Chat'].includes(w.getTitle())));
      await until('채팅 창이 보임', () => chat.isVisible());
      out.chat = chat.getBounds();
      check('채팅 창 크기', out.chat.width === 400 && out.chat.height > 600 && out.chat.height <= 680, out.chat);
      check('작은 창은 제 이름을 안다', await js(chat, `withyDesktop.window`) === 'chat');
      item('CommandOrControl+Shift+C').click();
      await wait(500);
      const named = titles => BrowserWindow.getAllWindows().filter(w => titles.includes(w.getTitle()));
      check('채팅 창은 하나뿐', named(['위디 채팅', 'Withy Chat']).length === 1);
      check('핀을 누르면 늘 위에', await js(chat, 'withyDesktop.onTop(true)') && chat.isAlwaysOnTop());
      await until('큰 창이 채팅 창을 앎', () => js(win, 'window.open && window.open.chat === true'));

      // Moa는 웹이 띄울 수 있다고 알린 사람에게만 메뉴가 생긴다.
      check('Moa 메뉴는 아직 없다', !item('CommandOrControl+Shift+M'));
      await js(win, 'withyDesktop.setCanOpen({ chat: true, moa: true })');
      await until('Moa 메뉴', () => item('CommandOrControl+Shift+M'));
      item('CommandOrControl+Shift+M').click();
      const moa = await until('Moa 창', () => named(['Moa'])[0]);
      await until('Moa 창이 보임', () => moa.isVisible());
      const [a, b] = [chat.getBounds(), moa.getBounds()];
      check('두 창이 겹치지 않는다', b.x + b.width <= a.x, { chat: a, moa: b });
      check('Moa 창은 따로 정한다', !moa.isAlwaysOnTop());
      await shoot('chat', chat);
      await until('Moa 웹을 다 엶', () => !moa.webContents.isLoading());
      await js(moa, `withyDesktop.openInMain('/ledger/tx/7')`);
      await until('기록은 큰 창에서', () => js(win, `paths.includes('/ledger/tx/7')`));
      check('작은 창은 그대로', !moa.isDestroyed());
      await js(win, 'withyDesktop.closeWindow()');
      await wait(300);
      check('큰 창은 스스로 못 닫는다', win.isVisible());

      // 잠긴 맥이나 다른 창이 앞을 차지한 러너에서는 초점을 못 받는다. 어느 창을 보고 있는지는 정해 주고 판단만 본다.
      const lookAt = seen => { for (const w of [win, chat, moa]) w.isFocused = () => w === seen; };
      if (Notification.isSupported()) {
        const seen = () => out.notification.length;
        const say = (body, extra) => js(win, `withyDesktop.notify({ title: '민준', body: ${JSON.stringify(body)}, routePath: '/chat'${extra} })`);
        lookAt(chat);
        let n = seen();
        await say('보고 있을 때', `, window: 'chat'`);
        await wait(1500);
        check('그 대화를 보고 있으면 안 띄운다', seen() === n, out.notification);
        lookAt(win);
        n = seen();
        await say('일정', '');
        await wait(1500);
        check('다른 알림은 위디를 보고 있으면 안 띄운다', seen() === n, out.notification);
        await say('가계부를 볼 때', `, window: 'chat'`);
        await wait(2000);
        // 러너가 알림을 거부해도 '띄우려 했다'는 기록(show · failed)은 남는다.
        check('가계부를 보고 있으면 채팅을 알린다', seen() > n, out.notification);
      }
      for (const w of [win, chat, moa]) delete w.isFocused;
      await js(moa, 'withyDesktop.closeWindow()');
      await until('Moa 창이 닫힘', () => moa.isDestroyed());
      chat.close();
      await until('큰 창이 닫힌 걸 앎', () => js(win, 'window.open.chat === false && window.open.moa === false'));

      await lockChecks({ win, lock: ctx.lock, js, check, item });

      win.setFullScreen(true);
      await wait(2500);
      out.fullscreen = await js(win, `({ overlay: !!(navigator.windowControlsOverlay && navigator.windowControlsOverlay.visible) })`);
      await shoot('fullscreen', win);
      win.setFullScreen(false);
      await wait(2000);

      // 안 쓰면 없애고, 다시 부르면 새로 만든다. 보고 있는 창은 없애지 않는다.
      quick.sweep(100);
      await until('안 쓰는 빠른 입력 창을 없앰', () => !quick.window());
      ctx.openQuick();
      const again = await until('빠른 입력 창을 다시 만듦', () => quick.window()?.isVisible() && quick.window());
      quick.sweep(100);
      await wait(600);
      check('보고 있는 빠른 입력 창은 남는다', !again.isDestroyed());
      quick.hide();

      // 시작 프로그램은 러너에서만 건드린다. 맥은 서명한 앱이 아니면 거절할 수 있어 적어만 둔다.
      if (process.env.CI) {
        const start = await js(win, 'withyDesktop.setPrefs({ openAtLogin: true })');
        const stop = await js(win, 'withyDesktop.setPrefs({ openAtLogin: false })');
        out.openAtLogin = [start.openAtLogin, stop.openAtLogin];
        if (process.platform === 'win32') check('컴퓨터 켤 때 함께 열기', start.openAtLogin && !stop.openAtLogin, out.openAtLogin);
      }
    }
  } catch (err) {
    if (err !== 'lock only') out.checks['끝까지'] = { failed: String(err?.stack || err) };
  }

  nativeTheme.themeSource = 'system';
  const failed = Object.entries(out.checks).filter(([, v]) => v !== 'ok');
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(out, null, 2));
  console.log(`[smoke] ${failed.length ? 'FAILED' : 'OK'} ${out.url} ${JSON.stringify(Object.fromEntries(failed))}`);
  app.exit(failed.length ? 1 : 0);
}

/** 앱 잠금: 켜기 → 잠그기 → 틀리기 → 열기 → 알림 가리기 → 끄기, 그리고 잊었을 때. */
async function lockChecks({ win, lock, js, check, item }) {
  const LOCK_KEY = process.platform === 'darwin' ? 'Control+Command+L' : 'Control+Alt+L';
  const page = () => lock.coverOf(win)?.webContents;
  const text = () => page()?.executeJavaScript(`document.querySelector('h1')?.textContent || ''`).catch(() => '');
  const see = (what, re) => until(what, async () => page() && re.test(await text()));
  const type = async pin => { for (const d of pin) { page().sendInputEvent({ type: 'keyDown', keyCode: d }); page().sendInputEvent({ type: 'keyUp', keyCode: d }); await wait(40); } };
  // 덮개는 웹과 다른 화면이라 창째로 찍는다. 맥은 창 번호로 그 창만, 그 밖은 덮개만.
  const snap = async name => {
    await wait(400);
    const file = path.join(path.resolve(process.env.WITHY_SMOKE), `lock-${name}.png`);
    if (process.platform === 'darwin') await run('screencapture', ['-x', '-o', '-l', win.getMediaSourceId().split(':')[1], file]);
    else await page().capturePage().then(i => fs.writeFileSync(file, i.toPNG()), e => console.warn('[smoke] lock capture failed:', e.message));
  };
  const press = re => page().executeJavaScript(`[...document.querySelectorAll('button')].find(b => ${re}.test(b.textContent)).click()`);

  check('잠금은 처음에 꺼져 있다', !(await js(win, 'withyDesktop.lock.get()')).on && !item(LOCK_KEY));
  await js(win, `withyDesktop.lock.owner('7'); withyDesktop.lock.open('setup')`);
  await see('새 비밀번호', /새로운|new 6/);
  await snap('new');
  await type('123456');
  await until('쉬운 번호 거절', async () => /쉬운|easy/.test(await page().executeJavaScript('document.body.innerText')));
  await type('195028');
  await see('한 번 더', /한 번 더|again/);
  await type('195028');
  await until('켜짐', async () => (await js(win, 'withyDesktop.lock.get()')).on);
  if (await js(win, 'withyDesktop.lock.get().then(s => s.kind)')) { await see('Touch ID 묻기', /Touch ID/); await press('/비밀번호만|only/'); }
  await see('켰어요', /켰어요|is on/);
  await snap('done');
  await press('/확인|Done/');
  await until('걷힘', () => !page());
  const saved = fs.readFileSync(path.join(app.getPath('userData'), 'lock.json'), 'utf8');
  check('비밀번호를 그대로 적지 않는다', !saved.includes('195028'));

  await js(win, `withyDesktop.openWindow('chat')`);
  const chat = await until('채팅 창', () => BrowserWindow.getAllWindows().find(w => ['위디 채팅', 'Withy Chat'].includes(w.getTitle())));
  await until('채팅 창이 보임', () => chat.isVisible());
  item(LOCK_KEY).click();
  await see('잠김', /열려면|to open/);
  check('작은 창도 덮인다', !!lock.coverOf(chat));
  await snap('locked');
  // 컴퓨터 언어가 아니라 위디에서 고른 언어로 — 잠긴 동안 바꿔도 바로.
  await js(win, `withyDesktop.setLang('en')`);
  await see('영어로', /to open Withy/);
  await snap('locked-en');
  await js(win, `withyDesktop.setLang('ko')`);
  await see('한국어로', /위디를 열려면/);
  await shootScreen(path.join(path.resolve(process.env.WITHY_SMOKE), 'screen-locked.png')); // 창 단추와 덮개가 같이 보이는지
  const paths = await js(win, 'paths.length');
  item('CommandOrControl+2').click();
  await wait(300);
  check('잠긴 동안 웹을 움직이지 않는다', await js(win, 'paths.length') === paths);
  await js(win, `withyDesktop.lock.set({ hidePush: false })`);
  await wait(200);
  check('잠긴 동안 웹이 설정을 못 바꾼다', lock.forWeb().hidePush);
  await type('000000');
  await see('틀림', /달라요|Wrong/);
  await snap('wrong');
  await type('195028');
  await until('열림', () => !page() && !lock.coverOf(chat));
  await until('누른 화면으로', () => js(win, `paths.length > ${paths} && paths.at(-1) === '/ledger'`));

  const show = Notification.prototype.show;
  let seen = null;
  Notification.prototype.show = function () { seen = [this.title, this.body]; };
  win.isFocused = () => false; chat.isFocused = () => false;
  await js(win, `withyDesktop.notify({ title: '민준', body: '점심 38,000원', routePath: '/ledger' })`);
  await until('알림', () => seen);
  Notification.prototype.show = show;
  delete win.isFocused; delete chat.isFocused;
  check('알림에 금액과 이름이 없다', !/민준|38,000/.test(seen.join(' ')), seen);
  chat.close();

  await js(win, `withyDesktop.lock.open('off')`);
  await see('끄기 전에 묻기', /지금 쓰는|current/);
  await type('195028');
  await until('꺼짐', async () => !page() && !(await js(win, 'withyDesktop.lock.get()')).on);

  // 열 번 틀리면 로그아웃. 기다리는 시간은 건너뛰지 않고 5번째에 막히는 것까지만 본다.
  await js(win, `localStorage.setItem('tossa.accessToken', 'x'); withyDesktop.lock.open('setup')`);
  await see('다시 켜기', /새로운|new 6/);
  await type('195028'); await see('한 번 더', /한 번 더|again/); await type('195028');
  await until('다시 켜짐', () => lock.isOn());
  lock.lockNow();
  await see('잠김', /열려면|to open/);
  for (let i = 1; i <= 5; i += 1) { await type('111112'); await until(`${i}번 틀림`, async () => (await page().executeJavaScript('lock.state()')).tries === i); await wait(200); }
  await see('기다리기', /초 뒤|sec/);
  await snap('wait');
  await type('195028');
  await wait(400);
  check('기다리는 동안은 맞는 번호도 안 받는다', lock.isLocked());
  await press('/잊었어요|Forgot/');
  await see('잊었을 때', /다시 로그인|Log in again/);
  await snap('forgot');
  await press('/다시 로그인|Log in again/');
  await until('로그인 화면', () => !lock.isLocked() && /\/login/.test(win.webContents.getURL()) && !win.webContents.isLoading());
  check('로그인이 지워진다', await js(win, `localStorage.getItem('tossa.accessToken')`) === null);
  await js(win, `withyDesktop.lock.owner('7')`);
  await see('다시 로그인하면 새로 묻기', /새로운|new 6/);
  await press('/취소|Cancel/');
  await until('걷힘', () => !page());
}

module.exports = { run: ctx => void run_(ctx) };
