# 위디를 마이크로소프트 스토어에 내기

앱을 스토어용으로 만드는 일은 자동으로 됩니다. 아래는 사람이 직접 해야 하는 일만 순서대로 적은 것입니다.
화면 이름은 2026년 12월 기준입니다. 마이크로소프트가 가끔 바꿉니다.

## 1. 개발자로 등록하기 (한 번만)

1. <https://storedeveloper.microsoft.com> 을 엽니다. 꼭 이 주소에서 시작해야 등록비가 없습니다.
2. 계정 종류를 고릅니다. **나중에 바꿀 수 없습니다.**

   | | 개인(Individual) | 회사(Company) |
   |---|---|---|
   | 등록비 | 없음 | 없음 |
   | 준비할 것 | 신분증, 휴대폰으로 찍는 얼굴 사진 | DUNS 번호나 사업자등록 서류, 회사 도메인 이메일(예: `...@andrew-studio.cloud`) |
   | 걸리는 시간 | 보통 그 자리에서 끝남 | 자동으로 안 되면 영업일 2~5일 |
   | 마이크로소프트가 권하는 경우 | 취미나 개인 작품 | 사업으로 내는 앱(혼자 일해도 해당) |

   위디는 구독료를 받는 앱이라 회사 계정이 맞습니다. 애플에 "Andrew Studio"로 등록할 때 쓴 DUNS 번호가 있으면 그대로 넣습니다.
3. 등록이 끝나면 파트너 센터(<https://partner.microsoft.com/dashboard>)에서 **앱 및 게임**이 보입니다. 안 보이면 30분쯤 뒤에 다시 엽니다.

## 2. 앱 이름 두 개 잡기

1. **앱 및 게임 › 새 제품 › MSIX 또는 PWA 앱**을 누릅니다.
2. 이름에 `Withy`를 넣고 예약합니다. 이미 누가 쓰고 있으면 `Withy - 커플 가계부`처럼 붙여서 예약합니다.
3. 만든 제품의 **제품 관리 › 앱 이름 관리**에서 `위디`도 예약합니다.
   한국어 윈도우에는 '위디', 영어 윈도우에는 'Withy'로 나오기 때문에 둘 다 있어야 합니다.

> 예약한 이름이 `Withy` · `위디`와 다르면 `build/appx/Resources.lang-en-US.resw` · `Resources.lang-ko-KR.resw` 안의 이름도 똑같이 바꿔야 올라갑니다.

## 3. 값 세 개를 GitHub에 넣기

파트너 센터의 **제품 관리 › 제품 ID** 화면에 값 세 개가 나옵니다. 글자 하나까지 그대로 옮깁니다.

| 파트너 센터에 나오는 이름 | GitHub에 넣을 이름 | 생김새 |
|---|---|---|
| Package/Identity/Name | `WIN_STORE_IDENTITY_NAME` | `12345AndrewStudio.Withy` |
| Package/Identity/Publisher | `WIN_STORE_PUBLISHER` | `CN=ABCD1234-....` |
| Package/Properties/PublisherDisplayName | `WIN_STORE_PUBLISHER_NAME` | `Andrew Studio` |

넣는 곳: <https://github.com/sjsh1623/withy-desktop/settings/variables/actions> › **New repository variable**.
앱 안에 그대로 적히는 값이라 비밀값이 아닙니다.

## 4. 스토어용 파일 받기

1. <https://github.com/sjsh1623/withy-desktop/actions/workflows/release.yml> 에서 **Run workflow**를 누릅니다. `publish`는 끈 채로 둡니다.
2. 10분쯤 뒤 끝나면 그 실행을 열고 맨 아래 **Artifacts › microsoft-store**를 받습니다.
3. 압축을 풀면 두 개가 있습니다: `Withy-<버전>-store-x64.appx`, `Withy-<버전>-store-arm64.appx`.

새 버전을 낼 때는 `v1.2.0` 같은 태그를 올리면 같은 자리에 저절로 만들어집니다.

## 5. 제출하기

파트너 센터에서 만든 제품을 열고 **제출 시작**을 누른 뒤 칸을 채웁니다.

| 칸 | 넣을 것 |
|---|---|
| 가격 및 사용 가능 여부 | 무료, 모든 나라 |
| 속성 › 범주 | 개인 재무 |
| 속성 › 개인정보처리방침 | `https://andrew-studio.cloud/withy/legal/privacy` |
| 속성 › 웹 사이트 | `https://andrew-studio.cloud/withy/` |
| 연령 등급 | 질문에 답합니다. 둘이 채팅과 사진을 주고받는 기능이 있다고 답합니다. |
| 패키지 | 4에서 받은 `.appx` 두 개를 끌어다 놓습니다. |
| 스토어 목록 | 한국어와 영어를 둘 다 만듭니다. 설명과 화면 그림(1366×768 이상)이 한 장 이상 필요하고 네 장을 권합니다. |
| 제출 옵션 › 제한된 기능(runFullTrust) | 아래 글을 붙여 넣습니다. |
| 제출 옵션 › 인증 참고 사항 | 심사하는 사람이 들어와 볼 시험 계정의 아이디와 비밀번호를 적습니다. 없으면 떨어집니다. |

제한된 기능 칸에 넣을 글:

> Withy is a packaged desktop (Win32) app built with Electron. It needs runFullTrust to run as a normal desktop process: showing its window, a notification-area icon, desktop notifications and a user-configurable global shortcut for quick entry. It does not change system settings or require administrator rights.

**인증을 위해 제출**을 누르면 심사가 시작됩니다. 보통 며칠 걸리고 결과는 메일로 옵니다.

## 스토어판이 다른 점

- 새 버전은 스토어가 넣어 줍니다. 앱 안의 자동 업데이트와 "새 버전 확인" 메뉴는 스토어판에 없습니다.
- "컴퓨터 켤 때 함께 열기"를 누르면 윈도우 설정의 시작 앱 화면이 열립니다. 스토어 앱은 스스로 켤 수 없어서 그 화면에서 직접 켭니다.
- 스토어가 서명해 주므로 처음 열 때 "Windows의 PC 보호" 창이 뜨지 않습니다.
- 스토어판은 서명 전이라 내려받아 바로 설치할 수는 없습니다. 그래서 GitHub 릴리스에는 올리지 않습니다.
