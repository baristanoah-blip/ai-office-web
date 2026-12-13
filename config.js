/* AI 비서실 웹 프론트엔드
   비밀값은 여기에 두지 않습니다. 클라이언트 ID와 릴레이 주소만 채우세요. */

window.AI_OFFICE_CONFIG = {
  // Google Cloud > OAuth 클라이언트(웹 애플리케이션)의 클라이언트 ID
  GOOGLE_CLIENT_ID: "971479972921-i4ngn5tavarmii1qsgi6o84t7uc1hjbn.apps.googleusercontent.com",

  // Render에 올린 릴레이 서버 주소 (끝에 / 없이)
  RELAY_URL: "https://ai-office-relay-1yeu.onrender.com",

  // 화면 설정(바꿔도 됩니다)
  DESK_POLL_MS: 25000, // 비서실 지시 탭 폴링
  ROOM_POLL_MS: 28000, // 에이전트 채팅방 폴링
  MEETING_TURNS: [4, 6, 8], // 자동 회의 턴 선택지(기본 4턴)
  TIDY_KEEP: 8, // '정리'에서 남길 말풍선 수
};
