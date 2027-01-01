'use strict';

const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

/**
 * 껍데기가 기억하는 값. userData/settings.json 하나.
 * "컴퓨터 켤 때 함께 열기"는 여기 없다 — 운영체제에 물어본 값이 맞다(prefs.js).
 */
const DEFAULTS = {
  lang: '',                     // 위디에서 고른 언어(웹이 알려 준다). 비어 있으면 컴퓨터 언어
  server: 'prod',               // 마지막에 있던 서버
  theme: 'system',              // light | dark | system
  tray: true,                   // 메뉴 막대 · 작업 표시줄 아이콘
  quickKey: 'Control+Alt+W',    // 빠른 입력 단축키
  pinChat: false,               // 채팅 · Moa 창을 늘 맨 위에
  pinMoa: false,
  lockOn: false,                // 앱 잠금을 켠 기기인지(값은 lock.json) · 비밀번호를 잊어 다시 로그인하는 중인지
  lockAgain: false,
  trayHintShown: false,         // 윈도우: "작업 표시줄 오른쪽에 있어요"를 보여 줬는지
};

let cache = null;

function file() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function all() {
  if (!cache) {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { /* 처음 켰거나 깨진 파일 */ }
    cache = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) {
      if (typeof saved[k] === typeof DEFAULTS[k]) cache[k] = saved[k];
    }
  }
  return cache;
}

function get(key) {
  return all()[key];
}

function set(key, value) {
  if (all()[key] === value) return;
  cache[key] = value;
  try {
    fs.writeFileSync(file(), JSON.stringify(cache, null, 2));
  } catch (err) {
    console.warn('[withy] settings not saved:', err?.message || err);
  }
}

module.exports = { get, set, DEFAULTS };
