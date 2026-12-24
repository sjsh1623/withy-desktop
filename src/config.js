'use strict';

/**
 * 껍데기가 어느 서버를 보는지는 여기서만 정한다.
 *
 * 데스크탑 앱은 배포된 웹을 그대로 띄우는 껍데기다(아이폰 · 안드로이드 앱과 같다).
 * web/dist 를 앱에 넣지 않는 까닭:
 *
 *   1. 웹은 `/withy/api/*` 를 자기 주소 기준으로 부른다. 배포된 주소를 열면 CORS 문제가
 *      아예 없다. `file://` 로 열면 출처가 `null` 이라 서버의 `allowCredentials(true)`
 *      설정으로는 허용할 방법이 없다.
 *   2. 웹을 배포하면 데스크탑 앱에도 바로 반영된다. 이 레포는 창 · 메뉴 · 알림을 고쳤을
 *      때만 새로 낸다.
 *
 * `WITHY_URL` 로 다른 주소를 열 수 있다(`npm run start:dev`, 자동 점검). 아래 허용 목록에
 * 있는 주소만 받는다.
 */

const SERVERS = {
  prod: 'https://andrew-studio.cloud',
  dev: 'https://develop.andrew-studio.cloud', // 어드민이 웹 안에서 넘어가는 개발 서버
};

// 창 안에서 열어도 되는 주소. 나머지는 기본 브라우저로 보낸다 — 주소창이 없는 창에 바깥
// 사이트를 띄우면 피싱에 쓰이기 쉽다. 넓히지 말 것.
const ALLOWED_HOSTS = new Set([
  'andrew-studio.cloud',
  'www.andrew-studio.cloud',
  'develop.andrew-studio.cloud',
  'localhost',
  '127.0.0.1',
]);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * 앱 안에서 열어야 하는 로그인 팝업.
 *
 * 애플 로그인(appleid.js)은 `window.open` 으로 창을 띄우고 결과를 `window.opener` 로 돌려준다.
 * 기본 브라우저로 내보내면 로그인은 되는데 앱이 결과를 받지 못한다(1.0.1에서 난 문제).
 * 팝업에도 주소창이 없으니 이 목록도 넓히지 말 것.
 */
const OAUTH_POPUP_HOSTS = new Set([
  'appleid.apple.com',
  'idmsa.apple.com',
]);

/**
 * 구글은 위 목록에 일부러 넣지 않았다. 구글 로그인은 패스키를 물어보는데 Electron은 답할 수
 * 없어서 앱 안 팝업은 "complete sign-in using your passkey"에서 멈춘다(1.0.2 · 1.0.3).
 * 구글 창을 열려고 하면 기본 브라우저 로그인(auth.js)으로 바꾼다.
 */
const GOOGLE_AUTH_HOSTS = new Set(['accounts.google.com', 'accounts.youtube.com']);

/**
 * 구글 "데스크탑 앱" OAuth 값. 설치형 앱은 비밀값을 숨길 수 없고 구글도 그걸 알고 준다
 * (실제 보호는 PKCE가 한다). 그래도 공개 레포 기록에 남기지 않으려고 빌드할 때
 * `scripts/write-google-secret.js` 가 `googleSecret.js`(gitignore)로 만든다.
 * 파일이 없으면 앱은 켜지고 구글 로그인만 실패한다.
 */
let googleCreds = { clientId: '', clientSecret: '' };
try {
  googleCreds = require('./googleSecret');
} catch {
  console.warn('[withy] src/googleSecret.js missing — run scripts/write-google-secret.js');
}
const GOOGLE_DESKTOP_CLIENT_ID = googleCreds.clientId;
const GOOGLE_DESKTOP_CLIENT_SECRET = googleCreds.clientSecret;
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

/** withy://join?code=... — 초대 링크. */
const PROTOCOL = 'withy';

/** 알림을 묶는 이름. electron-builder.yml 의 appId 와 같아야 윈도우 알림이 뜬다. */
const APP_ID = 'today.mohe.withy.desktop';

/** 설치 파일을 내려받는 곳. electron-builder.yml 의 publish 와 같은 곳이어야 한다. */
const RELEASES_URL = 'https://github.com/sjsh1623/withy-desktop/releases';

function hostOf(rawUrl) {
  try { return new URL(rawUrl).hostname; } catch { return null; }
}

function isInternalUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!ALLOWED_HOSTS.has(u.hostname)) return false;
    return u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname));
  } catch {
    return false;
  }
}

const isGoogleAuthUrl = rawUrl => GOOGLE_AUTH_HOSTS.has(hostOf(rawUrl));
const isOAuthPopupUrl = rawUrl => OAUTH_POPUP_HOSTS.has(hostOf(rawUrl));

let overrideUrl = null;
if (process.env.WITHY_URL) {
  if (isInternalUrl(process.env.WITHY_URL)) overrideUrl = process.env.WITHY_URL;
  else console.warn('[withy] WITHY_URL ignored — host not in the allow list');
}

/** 'prod' | 'dev' | null(localhost 같은 시험 주소). */
function serverOf(rawUrl) {
  const host = hostOf(rawUrl);
  if (host === hostOf(SERVERS.dev)) return 'dev';
  if (host === hostOf(SERVERS.prod) || host === 'www.andrew-studio.cloud') return 'prod';
  return null;
}

/**
 * `withy://` 링크를 앱 안 주소로 바꾼다.
 *   withy://join?code=ABC   → /join?code=ABC
 *   withy://schedule/12     → /schedule/12
 *   withy:///ledger         → /ledger
 */
function deepLinkToPath(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== `${PROTOCOL}:`) return null;
    const path = `/${u.hostname}${u.pathname}`.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/home';
    return `${path}${u.search}`;
  } catch {
    return null;
  }
}

module.exports = {
  SERVERS, PROTOCOL, APP_ID, RELEASES_URL,
  GOOGLE_DESKTOP_CLIENT_ID, GOOGLE_DESKTOP_CLIENT_SECRET,
  GOOGLE_AUTH_ENDPOINT, GOOGLE_TOKEN_ENDPOINT,
  overrideUrl, serverOf,
  isInternalUrl, isOAuthPopupUrl, isGoogleAuthUrl, deepLinkToPath,
};
