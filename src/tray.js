'use strict';

const { Tray, Menu, nativeImage } = require('electron');
const path = require('node:path');
const { t } = require('./strings');

/** 메뉴 막대(맥) · 작업 표시줄 오른쪽(윈도우) 아이콘. */
const isMac = process.platform === 'darwin';
// 맥은 이름이 Template 으로 끝나면 메뉴 막대 밝기에 맞춰 흑백으로 그린다.
const ICON = path.join(__dirname, 'assets', isMac ? 'trayTemplate.png' : 'tray.ico');

/** @type {Tray | null} */
let tray = null;

/**
 * @param {boolean} on
 * @param {{ open(): void, quick(): void, popup(kind: string): void, canOpen: { chat: boolean, moa: boolean }, quit(): void, backToProd?: () => void, installUpdate?: () => void }} act
 */
function syncTray(on, act) {
  if (!on) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(ICON));
    tray.setToolTip(t('app'));
    if (!isMac) tray.on('click', () => act.open());
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('trayOpen'), click: act.open },
    { label: t('quickEntry'), click: act.quick },
    ...(act.canOpen.chat ? [{ label: t('trayChat'), click: () => act.popup('chat') }] : []),
    ...(act.canOpen.moa ? [{ label: t('trayMoa'), click: () => act.popup('moa') }] : []),
    ...(act.backToProd ? [{ type: 'separator' }, { label: t('backToProd'), click: act.backToProd }] : []),
    { type: 'separator' },
    ...(act.installUpdate ? [{ label: t('trayUpdate'), click: act.installUpdate }] : []),
    { label: t('trayQuit'), click: act.quit },
  ]));
}

module.exports = { syncTray, hasTray: () => !!tray };
