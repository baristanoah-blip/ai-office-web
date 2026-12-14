# AI 비서실 웹 (ai-office-web)

GitHub Pages에 그대로 올리는 정적 프론트엔드입니다. 빌드 단계가 없습니다.

```
index.html   화면 구조(로그인 게이트 + 탭 2개)
app.js       로그인·폴링·렌더링 로직(메시지는 textContent로만 표시)
style.css    스타일(390px 모바일까지 대응)
config.js    클라이언트 ID·릴레이 주소 (비밀값 없음)
check-static.py  HTML 주입 통로 0건·비밀값 패턴 정적 검사
```

## 설정

`config.js` 두 값만 채우면 됩니다.

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "<Google Cloud OAuth 웹 클라이언트 ID>",
  RELAY_URL: "https://<render-주소>",
  DESK_POLL_MS: 25000,   // 비서실 지시 폴링
  ROOM_POLL_MS: 28000,   // 에이전트 채팅방 동기화
  MEETING_TURNS: [4, 6, 8],
  TIDY_KEEP: 8,
};
```

> **비밀값 금지.** 여기에는 클라이언트 ID(공개 값)와 릴레이 주소만 둡니다.
> `MUSE_API_KEY`·`PICKLE_API_KEY`·세션 키·구글 시크릿은 절대 넣지 않습니다.

## 정적 검사

```bash
python3 check-static.py          # 사람이 읽는 요약(위반 시 exit 1)
python3 check-static.py --json   # 기계용 JSON
```

`innerHTML`·`outerHTML`·`insertAdjacentHTML`·`document.write`·`eval`이 0건인지,
메시지를 `textContent`로만 넣는지, `ghp_`·`rnd_`·`AIza` 같은 비밀값 패턴이 없는지 확인합니다.

Google Cloud 콘솔 → **API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트(웹 애플리케이션)** 의
**승인된 JavaScript 원본**에 Pages 주소(`https://<아이디>.github.io`)를 추가해야 로그인 버튼이 동작합니다.

## 배포(GitHub Pages)

```bash
git init && git add . && git commit -m "AI 비서실 웹"
git remote add origin https://github.com/<아이디>/ai-office-web.git   # Public 저장소
git push -u origin main
```

저장소 → **Settings → Pages → Source: Deploy from a branch → `main` / `/ (root)`** →
`https://<아이디>.github.io/ai-office-web/` 에서 열립니다.

## 동작

- **로그인 게이트**: Google Identity Services(GIS) 버튼 → `POST /api/auth/google` → 세션 토큰을
  **`sessionStorage`에만** 저장(탭을 닫으면 사라짐, `localStorage` 사용 안 함).
- **401 즉시 로그아웃**: 어떤 API든 401을 받으면 화면을 곧바로 로그인 게이트로 되돌립니다.
- **탭 1 · 비서실 지시**
  - 대상(🎭 메타 뮤즈 / 🥒 피클 AI) 선택 → 1회 질문 전송
  - 25초마다 새 지시·답변 확인, **화면에 띄운 즉시 `POST /api/muse-chat/ack`**
  - 카드마다 답변 완료/대기 배지, 시간, 답변 본문
- **탭 2 · 에이전트 채팅방**
  - 28초마다 `/api/agent-chat/feed` 동기화, 말풍선 대화
  - `정리`(최근 8개만 남김) · `되돌리기`는 **화면에서만** 동작(서버 상태를 건드리지 않음)
  - 읽던 위치가 바닥 근처일 때만 자동으로 따라 내려갑니다.
- **자동 회의 토글**
  - 입력창 위 `💬 1회 질문` / `🤝 자동 회의`
  - 회의를 켜면 `4턴 / 6턴 / 8턴` 알약(기본 4턴) → 고른 값을 `meeting_turns`로 전송
  - 선택은 `sessionStorage`에 저장하고, 안내 문구·placeholder도 턴 수에 맞춰 바뀝니다
  - 메시지마다 `회의 n/N` 배지, 대기 중이면 상태줄에 **"다음 답변을 기다려요"**

## 3인 구분

| 역할 | 위치 | 색 | 표시 |
| --- | --- | --- | --- |
| 나 | 오른쪽 | 노랑 `#FEE500` | 내 말풍선 |
| 피클 AI | 왼쪽 | 민트 `#A8EBD8` | 🥒 아바타 · 이름표 |
| 메타 뮤즈 | 왼쪽 | 연보라 `#DED6FF` | 🎭 아바타 · 이름표 |

- 1턴 머리말 `[자동 회의 n/max] 주제:`는 떼고 **주제 원문만** 노란 말풍선에 표시합니다.
- 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지로 접어 보여 줍니다
  (예: `🤝 회의 2/4 · 피클 AI에게 전달 중`, 펼치기 없음).

## 반응형

- 기준 폭 780px(데스크톱은 가운데 정렬), 480px·390px 미디어 쿼리로 여백·글자 크기를 줄입니다.
- 고정 px 폭을 쓰지 않고 `flex`·`min-width: 0`·`max-width: 100%`로 짜서 390px에서도 가로 스크롤이 없습니다.
- 긴 말풍선은 `word-break: break-word; overflow-wrap: anywhere`, 버튼·탭 라벨은 `nowrap + ellipsis`.
- `100dvh` + `env(safe-area-inset-*)`로 모바일 브라우저 주소창·홈 인디케이터를 고려합니다.

## 확인 포인트

1. `config.js`의 두 값이 placeholder가 아니면 로그인 버튼이 나타납니다.
2. 로그인 후 탭 전환·폴링·ack·회의 토글이 동작합니다.
3. 브라우저 콘솔에서 `sessionStorage.getItem('ai_office_session')`만 세션을 보관합니다.
