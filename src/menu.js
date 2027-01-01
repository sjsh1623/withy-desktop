'use strict';

const { app, Menu, shell } = require('electron');
const { RELEASES_URL, SERVERS } = require('./config');
const { t } = require('./strings');

const isMac = process.platform === 'darwin';

/**
 * 앱 메뉴. 단축키는 전부 여기서 정한다 — 웹에 따로 적으면 둘이 어긋난다.
 * 항목은 화면을 옮기거나(`nav`) 웹이 받는 명령을 보낸다(`cmd`). 눌러도 아무 일이 없는 항목은 두지 않는다.
 * 윈도우는 메뉴 막대가 보이지 않지만 단축키는 이 메뉴가 받는다.
 */
function buildMenu({ sendNavigate, sendCommand, openPopup, canOpen, openQuick, checkForUpdates, backToProd, lockNow }) {
  const nav = (label, routePath, accelerator) => ({ label, accelerator, click: () => sendNavigate(routePath) });
  const cmd = (label, command, accelerator) => ({ label, accelerator, click: () => sendCommand(command) });
  const link = (label, url) => ({ label, click: () => void shell.openExternal(url) });
  const line = { type: 'separator' };

  const settings = nav(t('settings'), '/desk/settings', 'CommandOrControl+,');
  // 스토어에서 받은 앱은 스토어가 새 버전을 넣어 준다.
  const updates = checkForUpdates ? [{ label: t('checkUpdates'), click: () => void checkForUpdates() }] : [];

  // 앱 잠금을 켠 기기에만 있다. 윈도우 키는 프로그램이 못 쓰는 조합이 많아 Ctrl+Alt+L.
  const lock = lockNow ? [{ label: t('lockNow'), accelerator: isMac ? 'Control+Command+L' : 'Control+Alt+L', click: () => lockNow() }] : [];

  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [];

  if (isMac) {
    template.push({
      label: t('app'),
      submenu: [
        { role: 'about', label: t('about') },
        ...updates,
        line,
        settings,
        ...lock,
        line,
        { role: 'services', label: t('services') },
        line,
        { role: 'hide', label: t('hide') },
        { role: 'hideOthers', label: t('hideOthers') },
        { role: 'unhide', label: t('unhide') },
        line,
        { role: 'quit', label: t('quit') },
      ],
    });
  }

  template.push({
    label: t('file'),
    submenu: [
      cmd(t('newEntry'), 'quick-add', 'CommandOrControl+N'),
      cmd(t('newSchedule'), 'quick-add-schedule', 'CommandOrControl+Shift+N'),
      cmd(t('newTodo'), 'quick-add-todo', 'CommandOrControl+Shift+T'),
      { label: t('quickEntry'), click: () => openQuick() },
      line,
      nav(t('export'), '/more/export'),
      line,
      { role: 'close', label: t('closeWindow') },
      ...(isMac ? [] : [line, settings, ...lock, ...updates, line, { role: 'quit', label: t('quit') }]),
    ],
  });

  template.push({
    label: t('edit'),
    submenu: [
      { role: 'undo', label: t('undo') },
      { role: 'redo', label: t('redo') },
      line,
      { role: 'cut', label: t('cut') },
      { role: 'copy', label: t('copy') },
      { role: 'paste', label: t('paste') },
      { role: 'selectAll', label: t('selectAll') },
    ],
  });

  template.push({
    label: t('view'),
    submenu: [
      nav(t('home'), '/home', 'CommandOrControl+1'),
      nav(t('ledger'), '/ledger', 'CommandOrControl+2'),
      nav(t('calendar'), '/calendar', 'CommandOrControl+3'),
      nav(t('analytics'), '/analytics', 'CommandOrControl+4'),
      line,
      nav(t('todo'), '/todo'),
      nav(t('chat'), '/chat'),
      nav(t('album'), '/album'),
      nav(t('allowance'), '/allowance'),
      line,
      cmd(t('find'), 'command-palette', 'CommandOrControl+K'),
      cmd(t('toggleSidebar'), 'toggle-sidebar', 'CommandOrControl+Alt+S'),
      line,
      { role: 'reload', label: t('reload') },
      { role: 'forceReload', label: t('forceReload') },
      { role: 'resetZoom', label: t('actualSize') },
      { role: 'zoomIn', label: t('zoomIn') },
      { role: 'zoomOut', label: t('zoomOut') },
      line,
      { role: 'togglefullscreen', label: t('fullscreen') },
      ...(app.isPackaged ? [] : [{ role: 'toggleDevTools', label: t('devTools') }]),
    ],
  });

  template.push({
    label: t('window'),
    submenu: [
      { role: 'minimize', label: t('minimize') },
      { role: 'zoom', label: t('zoom') },
      line,
      ...(canOpen.chat ? [{ label: t('chatInWindow'), accelerator: 'CommandOrControl+Shift+C', click: () => openPopup('chat') }] : []),
      ...(canOpen.moa ? [{ label: t('moaInWindow'), accelerator: 'CommandOrControl+Shift+M', click: () => openPopup('moa') }] : []),
      ...(isMac ? [line, { role: 'front', label: t('front') }] : []),
    ],
  });

  template.push({
    role: 'help',
    label: t('help'),
    submenu: [
      nav(t('helpHome'), '/more/help'),
      nav(t('inquiries'), '/more/inquiries'),
      line,
      link(t('releaseNotes'), RELEASES_URL),
      link(t('privacy'), `${SERVERS.prod}/withy/legal/privacy`),
      ...(backToProd ? [line, { label: t('backToProd'), click: () => backToProd() }] : []),
    ],
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { buildMenu };
