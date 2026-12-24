'use strict';

const { app, dialog, shell } = require('electron');
const { RELEASES_URL } = require('./config');
const { t } = require('./strings');

/**
 * 자동 업데이트. GitHub 릴리스를 보고 새 버전을 미리 받아 두었다가 앱을 끌 때 바꾼다.
 * 마이크로소프트 스토어에서 받은 앱은 스토어가 새 버전을 넣어 주므로 여기서는 아무것도 하지 않는다.
 */
const byStore = !!process.windowsStore;
const EVERY_MS = 6 * 60 * 60 * 1000; // 창을 닫아도 앱이 남아서 며칠씩 켜져 있는다

let updater = null;

/** @param {(version: string) => void} onReady 새 버전을 다 받았을 때 */
function initAutoUpdate(onReady) {
  if (!app.isPackaged || byStore) return;
  try {
    const { autoUpdater } = require('electron-updater');
    updater = autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('update-downloaded', info => onReady(info?.version || ''));
    // 'error' 를 듣지 않으면 앱이 죽는다. 다음 번에 다시 본다.
    updater.on('error', err => console.warn('[withy] update check failed:', err?.message || err));
    const check = () => updater.checkForUpdates().catch(() => { /* 위 'error' 가 적었다 */ });
    void check();
    setInterval(check, EVERY_MS);
  } catch (err) {
    console.warn('[withy] updater unavailable:', err?.message || err);
  }
}

async function checkForUpdates() {
  if (!updater) {
    void shell.openExternal(RELEASES_URL);
    return;
  }
  try {
    const result = await updater.checkForUpdates();
    const version = result?.updateInfo?.version;
    const found = version && version !== app.getVersion() && result.isUpdateAvailable !== false;
    await dialog.showMessageBox({
      type: 'info',
      message: found ? t('updateFound', version) : t('upToDate'),
      detail: found ? t('updateFoundDetail') : t('currentVersion', app.getVersion()),
      buttons: [t('ok')],
    });
  } catch {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      message: t('updateFailed'),
      detail: t('updateFailedDetail'),
      buttons: [t('openReleases'), t('close')],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) void shell.openExternal(RELEASES_URL);
  }
}

module.exports = {
  initAutoUpdate,
  checkForUpdates: byStore ? null : checkForUpdates,
  installUpdate: () => updater?.quitAndInstall(),
};
