# withy-desktop

위디의 Electron 껍데기. 맥(M1 이상 · 인텔)과 윈도우(x64, 스토어판은 arm64까지).
내려받기 · 새 버전 내기 · 서명은 `README.md`, 마이크로소프트 스토어 등록은 `docs/windows-store.md`. 여기는 작업 규칙만.

## 가장 먼저 알 것

**화면은 여기서 만들지 않는다.** 창 안에 뜨는 건 배포된 웹 `https://andrew-studio.cloud/withy/*`이고, 소스는 다른 레포 `tossa`의 `web/`이다.

| 무엇을 고치나 | 어디서 | 어떻게 나가나 |
|---|---|---|
| 화면, 기능, 글, 디자인 | `tossa/web` | tossa 배포 — 앱에도 바로 반영된다 |
| 창, 메뉴, 단축키, 알림, 아이콘, 설치 파일 | 여기 | `v*` 태그 → GitHub 릴리스 |

웹을 앱에 넣는 방식으로 바꾸고 싶어지면 `src/config.js` 맨 위를 먼저 읽는다. `file://`은 출처가 `null`이라 서버의 CORS 설정으로는 허용할 수 없다.

## 웹과의 약속 (레포가 달라서 컴파일러가 못 잡는다)

`src/preload.js`의 `window.withyDesktop`이 웹과 만나는 유일한 곳이고, 짝은 `tossa/web/src/lib/desktop.ts`다. 웹은 이름이 없으면 조용히 아무 일도 안 하게 되어 있어서, 어긋나도 오류가 안 난다. 한쪽을 바꾸면 반대쪽도 같이 바꾼다. **예전 설치본과 예전 웹이 같이 돌아다니므로 있던 이름은 지우지 않는다.**

`shell`이 2 이상이면 아래가 있다.

| 이름 | 하는 일 |
|---|---|
| `platform` | `'darwin' \| 'win32' \| 'linux'` |
| `titlebar(owned)` | 웹이 창 위쪽을 직접 그리면 `true`. 그 전에는 preload가 38px 끌기 띠를 그린다. 페이지를 새로 열면 다시 `false` |
| `setTheme('light' \| 'dark' \| 'system')` | 밝기. 저장해서 다음에 켤 때도 쓴다 |
| `getPrefs()` · `setPrefs(patch)` | `{ openAtLogin, tray, quickKey, quickKeyOk }` |
| `openQuick()` · `closeQuick()` · `resizeQuick(h)` · `onQuickShown(cb)` | 빠른 입력 창(`/withy/quick`, 600×220, 높이 120~480) |
| `dataChanged()` · `onDataChanged(cb)` | 한 창에서 저장한 걸 다른 창에 알린다 |
| `openNotificationSettings()` | 맥 · 윈도우 설정의 위디 알림 화면을 연다 |

`shell`이 3 이상이면(1.2.0~) 채팅 · Moa 작은 창을 다룬다.

| 이름 | 하는 일 |
|---|---|
| `window` | 이 창이 무엇인지: `'main' \| 'quick' \| 'chat' \| 'moa'` |
| `openWindow(kind)` · `closeWindow()` | 작은 창 띄우기(이미 떠 있으면 앞으로) · 작은 창이 스스로 닫기 |
| `openInMain(path)` | 작은 창에 띄우지 않는 화면을 큰 창에서 연다 |
| `setCanOpen({ chat, moa })` | 큰 창이 알린다: 이 사람이 띄울 수 있는 창. 메뉴와 아이콘 메뉴가 따라 바뀐다. 안 알리면 채팅만 |
| `onWindowsOpen(cb)` | 지금 떠 있는 작은 창 `{ chat, moa }`. 큰 창에만 온다 |
| `onTop(next?)` | 이 창을 늘 맨 위에. 값을 안 주면 지금 값만. 창마다 기억한다 |
| `notify({ …, window: 'chat' })` | 누르면 그 작은 창이 뜨고, 그 대화를 보고 있을 때만 알리지 않는다 |

`shell`이 4 이상이면 앱 잠금이 있다(`lock` 안에 모아 둔다, 웹 짝은 `tossa/web/src/lib/appLock.ts`).

| 이름 | 하는 일 |
|---|---|
| `lock.get()` · `lock.onChange(cb)` | `{ v, on, bio, kind: 'touch' \| null, after, hidePush, hideWidget }` |
| `lock.open('setup' \| 'change' \| 'off')` | 껍데기가 화면을 띄워 비밀번호를 묻는다. 비밀번호는 웹으로 오지 않는다 |
| `lock.set({ bio, after, hidePush })` | 잠긴 동안에는 듣지 않는다. Touch ID를 켤 때는 지문을 한 번 확인한다 |
| `lock.owner(id)` | 지금 로그인한 사람. 다른 사람이면 앞사람의 잠금을 지운다 |

웹이 셸 2 이름을 한 번이라도 불러야 껍데기는 "빠른 입력 화면이 있는 웹"으로 본다(`main.js: noteShell2`). 그 전에는 단축키를 눌러도 큰 창에서 `quick-add`를 연다 — 예전 웹은 `/quick`을 몰라서 작은 창에 소개 화면이 뜬다.

메시지:

| 방향 | 채널 |
|---|---|
| 웹 → 껍데기 | `ready` `notify` `badge` `open-external` `open-chat-window` `begin-external-auth` `cancel-external-auth` `info` `titlebar` `set-theme` `get-prefs` `set-prefs` `open-quick` `close-quick` `resize-quick` `quick-ready` `data-changed` `open-window` `close-window` `open-in-main` `can-open` `on-top` (앞에 `withy:`) |
| 껍데기 → 웹 | `navigate` `command` `auth-result` `quick-shown` `data-changed` `windows-open` (앞에 `withy:`) |

명령(`withy:command`)은 `quick-add` `quick-add-schedule` `quick-add-todo` `command-palette` `toggle-sidebar` `update-ready`. 새로 만들면 세 곳을 같이 고친다: `menu.js` → `desktop.ts`의 `DesktopCommand` → `DesktopBridge.tsx`의 switch.

웹에 알려 줄 것: 창 단추 자리는 CSS `env(titlebar-area-x)` · `env(titlebar-area-width)`로 읽는다. 맥은 왼쪽 100px, 윈도우는 오른쪽 138px쯤이다. 맥 전체 화면에서는 창 단추가 사라지고 이 값도 없어져서, `env(titlebar-area-x, 0px)`로 쓰면 왼쪽을 저절로 붙인다.

## 규칙

- **눌러도 아무 일이 없는 메뉴 항목을 두지 않는다.** 메뉴가 단축키 목록이기도 하다. 달 옮기기(⌘[ · ⌘])가 없는 건 웹이 보고 있는 달을 주소가 아니라 상태로 들고 있어서다.
- **`webPreferences`를 풀지 않는다.** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- **창 안에서 여는 주소(`config.js: ALLOWED_HOSTS`)를 넓히지 않는다.** 나머지는 기본 브라우저로 간다. 주소창 없는 창에 바깥 사이트를 띄우면 피싱에 쓰이기 쉽다.
- **권한은 알림과 클립보드만 준다**(`main.js: lockPermissions`). 마이크 · 카메라 · 위치는 거절한다.
- **웹이 보낸 메시지는 우리 주소에서 온 것만 듣는다**(`main.js: fromApp`). 새 채널도 `on` · `onShell2`로 받는다.
- **구글 로그인은 기본 브라우저 + 127.0.0.1**(`auth.js`). 구글이 패스키를 묻는데 Electron은 답할 수 없어서 앱 안 팝업은 멈춘다. `state` 확인을 빼지 말 것 — 듣고 있는 동안 아무 페이지나 토큰을 던지는 걸 막는 유일한 장치다.
- **애플 로그인은 앱 안 팝업**(`config.js: OAUTH_POPUP_HOSTS`). 결과를 `window.opener`로 돌려줘서 기본 브라우저로 내보내면 앱이 못 받는다. 이 목록도 넓히지 않는다.
- **끌기 띠의 CSS(`preload.js`)는 예전 웹의 style 속성 글자를 보고 자리를 내린다.** 새 웹은 `titlebar(true)`를 부르니 영향이 없다.
- **맥에서는 창 바탕색을 정하지 않는다.** 정하면 사이드바가 비치지 않는다(윈도우 11도 같다, `frame.js`).
- **창을 닫아도 숨기기만 한다**(아이콘이 켜져 있을 때). 웹이 살아 있어야 알림이 온다. 그래서 "창이 다 닫혔나"를 셀 때 `BrowserWindow.getAllWindows()`를 쓰지 않는다 — 숨어 있는 빠른 입력 창이 섞인다.
- **빠른 입력 창을 미리 만들어 두지 않는다**(2026-12-29, 데스크탑 메모리를 줄이려고). 부를 때 만들고, 숨긴 뒤 10분 동안 안 부르면 없앤다(`quick.js`). 늘 숨겨 두면 60~80MB를 쓴다.
- **맥의 `show` 이벤트를 믿지 않는다.** 창이 가려져 있으면 오지 않는다. `blur`는 숨기자마자 다시 띄우면 늦게 온다(`quick.js`).
- **앱 잠금은 창마다 우리 화면을 웹 위에 덮는다**(`lock.js` · `lock.html`). 웹에 그리지 않는다 — 웹이 못 떠도 잠겨야 하고 비밀번호가 웹에 가면 안 된다. 새 창을 만들면 `lock`의 `windows`에 넣는다. 잠긴 동안 누른 메뉴 · 알림은 `afterUnlock`에 두었다가 푼 뒤에 한다. 틀린 횟수는 확인하기 **전에** 적는다. 로그아웃은 웹을 비우고 저장소를 지운 **뒤에** 잠금을 지운다. 점검만 빨리: `WITHY_SMOKE_LOCK=1`.
- **아이콘은 `scripts/make-icons.py`로만 만든다.** 로고를 다시 그리지 않고 `build/src/`의 원본을 줄이기만 한다. 맥 · 윈도우 앱 아이콘이 서로 다른 건 일부러다(맥은 둘레 여백, 윈도우는 꽉 채움).
- **글은 `strings.js`에 한국어와 영어를 같이 넣는다.** 한국어 앱 이름은 '위디', 영어는 'Withy'. 고객이 보는 글에 다른 회사 이름을 쓰지 않는다. 맥에서 Finder · 메뉴 막대에 보이는 이름은 `build/mac/*.lproj`, 스토어판은 `build/appx/Resources.lang-*.resw`에 있다.
- **맥은 Developer ID 서명 + 애플 공증이 둘 다 있어야 내보낸다.** 없으면 빌드가 멈추게 두었다. `mac.identity`에 `Developer ID Application:`을 붙이면 electron-builder가 거절한다. `disable-library-validation`도 그대로 둔다.
- **`appId`(today.mohe.withy.desktop)는 바꾸지 않는다.** 바꾸면 설치된 앱이 업데이트를 못 받고 윈도우 알림이 끊긴다. 주소가 아니라 이름표다.
- **설치 파일 이름(`Withy-mac-arm64.dmg` · `Withy-mac-x64.dmg` · `Withy-Setup.exe`)을 바꾸지 않는다.** 웹의 내려받기 화면(`tossa/web/src/desk/DeskGet.tsx`)이 `releases/latest/download/<이름>`으로 바로 연결한다. 버전도 넣지 않는다. 어긋나면 `release.yml`이 올리지 않고 멈춘다.
- 릴리스 주소는 `config.js: RELEASES_URL`과 `electron-builder.yml`의 `publish`가 같은 곳이어야 한다.
- 새 창을 만들면 `windowState.restore/track`을 붙인다.

## 확인하기

```bash
npm run test:shell                     # 개발 실행으로 켜서 확인, 그림은 smoke/
npm run pack:unsigned && node test/run.js release/mac-arm64/Withy.app/Contents/MacOS/Withy
```

푸시하면 `check` 워크플로가 맥, 윈도우(설치본), 윈도우 11, 스토어판을 켜서 그림을 남긴다. **초록불만 보지 말고 그림을 내려받아 본다** — 창 단추 자리와 비치는 바탕은 그림으로만 알 수 있다.

```bash
gh run download <실행 번호> -D /tmp/smoke
```

맥 화면이 잠겨 있으면 `screen-*.png`가 까맣게 나온다. `web-*.png`는 괜찮다.

공개 전에는 `gh workflow run release.yml --ref <브랜치>`로 서명 · 공증까지 되는지 먼저 본다. 공증 여부는 `spctl`이 `Notarized Developer ID`라고 하는지로 안다. `codesign --verify`는 임시 서명도 통과시킨다.
