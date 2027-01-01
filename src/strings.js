'use strict';

const { app } = require('electron');
const settings = require('./settings');

/** 껍데기가 직접 그리는 글. 화면 글은 웹이 맡는다. 두 언어의 키 수를 맞춘다. */
const KO = {
  app: '위디',
  chatWindow: '위디 채팅',
  moaWindow: 'Moa',

  about: '위디 정보',
  settings: '설정…',
  checkUpdates: '새 버전 확인…',
  services: '서비스',
  hide: '위디 가리기',
  hideOthers: '다른 앱 가리기',
  unhide: '모두 보기',
  quit: '위디 종료',
  lockNow: '위디 잠금',
  touchReason: '위디 잠금 해제',
  hiddenNotice: '새 소식이 있어요',

  file: '파일',
  newEntry: '새 지출…',
  newSchedule: '새 일정…',
  newTodo: '새 할 일…',
  quickEntry: '빠른 입력',
  export: '내보내기…',
  closeWindow: '창 닫기',

  edit: '편집',
  undo: '실행 취소',
  redo: '다시 실행',
  cut: '오려두기',
  copy: '복사',
  paste: '붙여넣기',
  selectAll: '전체 선택',

  view: '보기',
  home: '홈',
  ledger: '가계부',
  calendar: '캘린더',
  analytics: '분석',
  todo: '할 일',
  chat: '채팅',
  album: '앨범',
  allowance: '용돈',
  find: '찾기…',
  toggleSidebar: '사이드바 접기/펴기',
  reload: '새로 고침',
  forceReload: '캐시 지우고 새로 고침',
  actualSize: '실제 크기',
  zoomIn: '확대',
  zoomOut: '축소',
  fullscreen: '전체 화면',
  devTools: '개발자 도구',

  window: '윈도우',
  minimize: '최소화',
  zoom: '확대/축소',
  chatInWindow: '채팅을 새 창으로',
  moaInWindow: 'Moa를 새 창으로',
  front: '모두 앞으로 가져오기',

  help: '도움말',
  helpHome: '위디 도움말',
  inquiries: '문의하기',
  releaseNotes: '새 버전에서 바뀐 점',
  privacy: '개인정보처리방침',
  backToProd: '운영 서버로 돌아가기',

  trayOpen: '위디 열기',
  trayChat: '채팅 열기',
  trayMoa: 'Moa 열기',
  trayQuit: '끝내기',
  trayUpdate: '새 버전으로 다시 열기',
  trayHintTitle: '작업 표시줄 오른쪽에 있어요',
  trayHintBody: '창을 닫아도 알림을 받을 수 있어요. 끝내려면 위디 아이콘을 오른쪽 버튼으로 눌러 주세요.',

  badge: n => `안 읽은 알림 ${n}개`,

  upToDate: '최신 버전을 쓰고 있어요',
  currentVersion: v => `지금 버전 ${v}`,
  updateFound: v => `새 버전 ${v}을 내려받고 있어요`,
  updateFoundDetail: '다 받으면 앱을 다시 켤 때 새 버전으로 바뀌어요.',
  updateFailed: '새 버전이 있는지 확인하지 못했어요',
  updateFailedDetail: '내려받기 페이지에서 최신 버전을 받을 수 있어요.',
  openReleases: '내려받기 페이지 열기',
  ok: '확인',
  close: '닫기',

  authOkTitle: '확인했어요',
  authOkBody: '위디 앱으로 돌아가세요. 이 창은 닫아도 돼요.',
  authFailTitle: '로그인하지 못했어요',
  authFailBody: '앱에서 다시 시도해 주세요. 이 창은 닫아도 돼요.',
};

const EN = {
  app: 'Withy',
  chatWindow: 'Withy Chat',
  moaWindow: 'Moa',

  about: 'About Withy',
  settings: 'Settings…',
  checkUpdates: 'Check for Updates…',
  services: 'Services',
  hide: 'Hide Withy',
  hideOthers: 'Hide Others',
  unhide: 'Show All',
  quit: 'Quit Withy',
  lockNow: 'Lock Withy',
  touchReason: 'unlock Withy',
  hiddenNotice: 'You have something new',

  file: 'File',
  newEntry: 'New Expense…',
  newSchedule: 'New Event…',
  newTodo: 'New To-do…',
  quickEntry: 'Quick Entry',
  export: 'Export…',
  closeWindow: 'Close Window',

  edit: 'Edit',
  undo: 'Undo',
  redo: 'Redo',
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  selectAll: 'Select All',

  view: 'View',
  home: 'Home',
  ledger: 'Ledger',
  calendar: 'Calendar',
  analytics: 'Analytics',
  todo: 'To-dos',
  chat: 'Chat',
  album: 'Album',
  allowance: 'Allowance',
  find: 'Find…',
  toggleSidebar: 'Toggle Sidebar',
  reload: 'Reload',
  forceReload: 'Force Reload',
  actualSize: 'Actual Size',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  fullscreen: 'Full Screen',
  devTools: 'Developer Tools',

  window: 'Window',
  minimize: 'Minimize',
  zoom: 'Zoom',
  chatInWindow: 'Open Chat in New Window',
  moaInWindow: 'Open Moa in New Window',
  front: 'Bring All to Front',

  help: 'Help',
  helpHome: 'Withy Help',
  inquiries: 'Contact Us',
  releaseNotes: "What's New",
  privacy: 'Privacy Policy',
  backToProd: 'Back to Production Server',

  trayOpen: 'Open Withy',
  trayChat: 'Open Chat',
  trayMoa: 'Open Moa',
  trayQuit: 'Quit',
  trayUpdate: 'Restart to Update',
  trayHintTitle: 'Withy is still running',
  trayHintBody: 'You’ll keep getting notifications. To quit, right-click the Withy icon at the right end of the taskbar.',

  badge: n => `${n} unread`,

  upToDate: 'You’re up to date',
  currentVersion: v => `Version ${v}`,
  updateFound: v => `Downloading version ${v}`,
  updateFoundDetail: 'It will be installed the next time you restart Withy.',
  updateFailed: 'Couldn’t check for updates',
  updateFailedDetail: 'You can get the latest version from the download page.',
  openReleases: 'Open Download Page',
  ok: 'OK',
  close: 'Close',

  authOkTitle: 'All set',
  authOkBody: 'Go back to the Withy app. You can close this window.',
  authFailTitle: 'Couldn’t sign you in',
  authFailBody: 'Please try again in the app. You can close this window.',
};

/** 위디에서 고른 언어를 따른다. 아직 못 들었으면 컴퓨터 언어 — `app.getLocale()` 은 앱이 준비된 뒤에만 맞는 값을 준다 — 부를 때마다 읽는다. */
function lang() {
  const picked = settings.get('lang');
  if (picked === 'ko' || picked === 'en') return picked;
  return String(app.getLocale() || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

function t(key, arg) {
  const v = (lang() === 'ko' ? KO : EN)[key];
  return typeof v === 'function' ? v(arg) : v;
}

module.exports = { t, lang, KO, EN };
