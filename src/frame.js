'use strict';

const { nativeTheme } = require('electron');
const os = require('node:os');

/**
 * 창 틀. 맥은 창 단추만 남기고 사이드바 바탕을 비치게 하고, 윈도우는 오른쪽 위 단추를 웹 위에 얹는다.
 * 어디가 비치는지는 웹이 정한다 — 웹이 투명하게 그린 곳만 비친다.
 */
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

/** preload 가 그리는 끌기 띠 높이. preload.js 의 STRIP 과 같아야 한다. */
const STRIP = 38;
/** 웹이 위쪽을 직접 그릴 때 윈도우 창 단추 높이(시안 값). */
const OWNED = 54;

// 마이카는 윈도우 11 22H2(빌드 22621)부터 된다. 그 아래는 사이드바 색으로 칠한다.
const hasMica = isWin && Number(os.release().split('.')[2] || 0) >= 22621;

const solid = () => (nativeTheme.shouldUseDarkColors ? '#0E1512' : '#EEF3F0');
const symbol = () => (nativeTheme.shouldUseDarkColors ? '#E6EDE9' : '#14211B');

/** 잠금 화면이 덮고 있으면 그 바탕에 맞춘다. lock.js 가 바꾼다. */
const COVER = { dark: '#E6EDE9', light: '#14211B' };
const covered = new WeakMap();

function overlay(owned, tone) {
  return { color: '#00000000', symbolColor: COVER[tone] || symbol(), height: owned ? OWNED : STRIP };
}

function frameOptions() {
  if (isMac) {
    return {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 20, y: 20 },
      // 웹이 창 단추 자리를 CSS env(titlebar-area-*)로 알 수 있게. 전체 화면에서는 단추가 사라져 0이 된다.
      titleBarOverlay: { height: OWNED },
      vibrancy: 'sidebar', // 바탕색을 주지 않아야 웹이 투명하게 그린 곳이 비친다
    };
  }
  if (isWin) {
    return {
      titleBarStyle: 'hidden',
      titleBarOverlay: overlay(false),
      ...(hasMica ? { backgroundMaterial: 'mica' } : { backgroundColor: solid() }),
    };
  }
  return { backgroundColor: solid() };
}

/** 밝기가 바뀌거나 웹이 위쪽을 맡고 놓을 때 창 단추를 맞춘다. */
function refreshFrame(win, owned) {
  if (!isWin || !win || win.isDestroyed()) return;
  win.setTitleBarOverlay(overlay(owned, covered.get(win)));
  if (!hasMica) win.setBackgroundColor(solid());
}

/** @param {'dark' | 'light' | null} tone 덮은 화면의 바탕 밝기. 걷으면 null */
function coverFrame(win, tone, owned) {
  if (tone) covered.set(win, tone);
  else covered.delete(win);
  refreshFrame(win, owned);
}

module.exports = { frameOptions, refreshFrame, coverFrame, hasMica, STRIP, OWNED };
