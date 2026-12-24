# 위디 데스크탑

[위디](https://andrew-studio.cloud/withy/)(커플 가계부 · 캘린더)의 맥과 윈도우 앱입니다.

## 내려받기

[Releases](https://github.com/sjsh1623/withy-desktop/releases/latest)에서 받습니다.

| 컴퓨터 | 파일 |
|---|---|
| 맥 (M1 이상) | `Withy-mac-arm64.dmg` |
| 맥 (인텔) | `Withy-mac-x64.dmg` |
| 윈도우 10 · 11 | `Withy-Setup.exe` |
| 윈도우 (설치 없이 쓰기) | `Withy-portable.exe` |

- 맥은 macOS 13부터 됩니다. Developer ID로 서명하고 애플 공증을 받아서 그냥 열면 됩니다.
- 윈도우는 코드 서명 인증서가 없어서 처음 열 때 "Windows의 PC 보호" 창이 뜹니다. **추가 정보**를 누르고 **실행**을 누르면 됩니다. 마이크로소프트 스토어판에는 이 창이 없습니다([등록 순서](docs/windows-store.md)).

## 이 레포에 화면은 없습니다

창 안에 보이는 화면은 배포된 웹(`https://andrew-studio.cloud/withy/*`)입니다. 소스는 `tossa` 레포의 `web/`에 있습니다.

```
tossa/web        화면 · 기능 · 글          → tossa 쪽 배포로 나가고, 앱에도 바로 반영됩니다
withy-desktop    창 · 메뉴 · 단축키 · 알림  → 이 레포의 태그로 새 설치 파일이 나갑니다
```

## 앱이 하는 일

- **창**: 맥은 창 단추가 사이드바 안에, 윈도우는 오른쪽 위에 있습니다. 웹이 투명하게 그린 곳은 바탕이 비칩니다(맥, 윈도우 11).
- **빠른 입력**: 다른 앱을 쓰다가 `Control+Alt+W`(맥은 ⌃⌥W)를 누르면 작은 창이 뜹니다. 키는 설정에서 바꿉니다.
- **메뉴 막대(맥) · 작업 표시줄 오른쪽(윈도우) 아이콘**: 창을 닫아도 앱이 남아 알림을 받습니다. 설정에서 끌 수 있습니다.
- **알림**: 위디를 보고 있을 때는 띄우지 않습니다.
- **메뉴와 단축키**: 새 지출 ⌘N, 새 일정 ⇧⌘N, 새 할 일 ⇧⌘T, 홈 · 가계부 · 캘린더 · 분석 ⌘1~4, 찾기 ⌘K, 설정 ⌘, (윈도우는 Ctrl). 한국어와 영어.
- **서버**: 마지막에 있던 서버(운영 · 개발)로 엽니다. 개발 서버에 있을 때만 도움말 메뉴와 아이콘 메뉴에 "운영 서버로 돌아가기"가 나옵니다.
- **로그인**: 구글은 기본 브라우저로, 애플은 앱 안 작은 창으로 합니다.

## 파일

```
src/
├── main.js         켜고 끄기, 창, 웹이 부르는 일 받기
├── preload.js      window.withyDesktop — 웹과 만나는 유일한 곳, 끌기 띠
├── frame.js        맥 · 윈도우 창 틀
├── quick.js        빠른 입력 창
├── tray.js         메뉴 막대 · 작업 표시줄 아이콘
├── menu.js         메뉴와 단축키
├── prefs.js        설정값(함께 열기 · 아이콘 · 빠른 입력 키)
├── settings.js     설정값 저장
├── auth.js         구글 로그인(기본 브라우저 + 127.0.0.1)
├── updates.js      자동 업데이트
├── strings.js      한국어 · 영어 글
├── config.js       어느 서버를 볼지, 창 안에서 열어도 되는 주소
├── windowState.js  창 자리와 크기 기억
├── offline.html    서버에 못 닿을 때
└── smoke.js        자동 점검
```

## 개발

```bash
npm install
npm start                # 운영 웹을 띄운다
npm run start:dev        # localhost:5173 (tossa/web 에서 npm run dev 를 먼저)
npm run test:shell       # 앱을 실제로 켜서 창 · 빠른 입력 · 메뉴를 확인하고 그림을 smoke/ 에 남긴다
npm run pack:unsigned    # 서명 없이 .app 만 만들어 본다(다른 사람에게 주면 안 열린다)
```

푸시하면 `check` 워크플로가 맥 · 윈도우 서버 · 윈도우 11에서 설치하고 켜서 화면을 찍습니다. 그림은 실행 기록의 Artifacts에 있습니다.

## 새 버전 내기

```bash
# 공개하지 않고 설치 파일만 만들어 보기
gh workflow run release.yml --ref main

# 공개: package.json 버전을 올려 main 에 넣은 뒤
git tag v1.1.0 && git push origin v1.1.0
```

태그를 올리면 `release` 워크플로가 맥(M1 이상 · 인텔)과 윈도우 설치 파일을 만들어 릴리스로 공개합니다.
GitHub에 빈 맥이 없으면 15분 뒤 맥 빌드가 취소되고 릴리스도 올라가지 않습니다. `gh run rerun <실행 번호> --failed`로 그 부분만 다시 돌리면 됩니다.

설치된 앱은 6시간마다 릴리스를 확인하고 새 버전을 받아 두었다가 앱을 끌 때 바꿉니다. 스토어판은 스토어가 바꿔 줍니다.

## 서명

맥은 Developer ID 서명과 애플 공증이 둘 다 있어야 다른 사람 컴퓨터에서 열립니다. 비밀값이 빠져 있으면 빌드가 멈춥니다.

| GitHub 비밀값 | 내용 |
|---|---|
| `MAC_CSC_LINK` · `MAC_CSC_KEY_PASSWORD` | Developer ID Application 인증서(.p12, base64)와 암호. 2031-08-13까지 |
| `APPLE_API_KEY_P8` · `APPLE_API_KEY_ID` · `APPLE_API_ISSUER` | 공증에 쓰는 App Store Connect API 키 |
| `WITHY_GOOGLE_CLIENT_ID` · `WITHY_GOOGLE_CLIENT_SECRET` | 구글 "데스크탑 앱" 클라이언트. 없으면 구글 로그인이 안 됩니다 |
| `WIN_CSC_LINK` · `WIN_CSC_KEY_PASSWORD` | 윈도우 코드 서명 인증서. 없어도 됩니다 |

| GitHub 변수 | 내용 |
|---|---|
| `WIN_STORE_IDENTITY_NAME` · `WIN_STORE_PUBLISHER` · `WIN_STORE_PUBLISHER_NAME` | 마이크로소프트 스토어 등록값. 없으면 스토어판만 건너뜁니다 |

공증이 막히면 애플 개발자 약관이 바뀌었는지부터 봅니다. <https://developer.apple.com/account> 에서 동의하면 풀립니다.

## 아직 안 되는 것

- 인터넷이 끊기면 다시 시도 화면만 나옵니다.
- 윈도우 시작 메뉴와 바탕화면 바로가기 이름은 한국어 윈도우에서도 `Withy`입니다(스토어판은 '위디').
- 이전 달 · 다음 달 단축키가 없습니다.
