/* AI 비서실 — 프론트엔드 로직
   - 세션 토큰은 sessionStorage에만 보관한다(localStorage 사용 안 함)
   - 401을 받으면 즉시 로그아웃 화면으로 돌아간다
   - 비서실 지시: 25초 폴링, 화면에 띄우면 바로 ack
   - 에이전트 채팅방: 28초마다 피드 동기화, 정리·되돌리기는 화면에서만 */

(() => {
  "use strict";

  const CFG = window.AI_OFFICE_CONFIG || {};
  const SESSION_KEY = "ai_office_session";
  const MODE_KEY = "ai_office_mode";
  const TURNS_KEY = "ai_office_turns";
  const MEETING_CHOICES = (CFG.MEETING_TURNS || [4, 6, 8]).map(Number);
  const DESK_POLL_MS = Number(CFG.DESK_POLL_MS || 25000);
  const ROOM_POLL_MS = Number(CFG.ROOM_POLL_MS || 28000);
  const TIDY_KEEP = Number(CFG.TIDY_KEEP || 8);

  const ROLE = {
    pickle: { name: "피클 AI", avatar: "🥒", cls: "is-pickle" },
    muse: { name: "메타 뮤즈", avatar: "🎭", cls: "is-muse" },
  };

  const state = {
    token: "",
    email: "",
    tab: "desk",
    target: "muse",
    mode: "single",
    turns: MEETING_CHOICES[0] || 4,
    feed: [],
    desk: [],
    acked: new Set(),
    tidied: false,
    deskTimer: null,
    roomTimer: null,
    busy: false,
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    gate: $("gate"),
    gsiSlot: $("gsi-button"),
    gateNote: $("gate-note"),
    gateSetup: $("gate-setup"),
    app: $("app"),
    me: $("me"),
    conn: $("conn"),
    logout: $("logout"),
    tabs: Array.from(document.querySelectorAll(".tab")),
    panels: { desk: $("tab-desk"), room: $("tab-room") },
    target: $("target"),
    deskInput: $("desk-input"),
    deskSend: $("desk-send"),
    deskList: $("desk-list"),
    deskCount: $("desk-count"),
    deskEmpty: $("desk-empty"),
    feed: $("feed"),
    feedEmpty: $("feed-empty"),
    statusLine: $("status-line"),
    statusText: $("status-text"),
    tidy: $("tidy"),
    untidy: $("untidy"),
    modeSingle: $("mode-single"),
    modeMeeting: $("mode-meeting"),
    turnsRow: $("turns-row"),
    turnPills: $("turn-pills"),
    roomInput: $("room-input"),
    roomSend: $("room-send"),
    modeNote: $("mode-note"),
    toast: $("toast"),
  };

  // ────────────────────────────────────────── 공통 유틸
  function relayBase() {
    return String(CFG.RELAY_URL || "").replace(/\/+$/, "");
  }

  function isPlaceholder(value) {
    return !value || /YOUR_|your-relay|example\.com/i.test(value);
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      el.toast.hidden = true;
    }, 3200);
  }

  function setConn(ok) {
    el.conn.classList.toggle("is-ok", ok);
    el.conn.classList.toggle("is-bad", !ok);
    el.conn.title = ok ? "릴레이 연결됨" : "릴레이 응답 없음";
  }

  function timeLabel(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    return sameDay ? `${hh}:${mm}` : `${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`;
  }

  function badge(text, extraClass = "") {
    const node = document.createElement("span");
    node.className = `badge ${extraClass}`.trim();
    node.textContent = text;
    return node;
  }

  // ────────────────────────────────────────── API
  async function api(path, { method = "GET", body } = {}) {
    if (!state.token) throw new Error("로그인이 필요합니다.");
    const response = await fetch(relayBase() + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${state.token}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    // 401: 세션이 만료·무효 → 즉시 로그아웃 화면으로.
    if (response.status === 401) {
      signOut("세션이 만료됐어요. 다시 로그인해 주세요.");
      throw new Error("unauthorized");
    }

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    if (!response.ok) {
      const detail = typeof data.detail === "string" ? data.detail : `요청을 처리하지 못했어요 (${response.status})`;
      setConn(false);
      throw new Error(detail);
    }
    setConn(true);
    return data;
  }

  // ────────────────────────────────────────── 세션
  function saveSession(payload) {
    state.token = payload.token;
    state.email = payload.email || "";
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        token: payload.token,
        email: payload.email || "",
        name: payload.name || "",
        expires_at: payload.expires_at || 0,
      })
    );
  }

  function loadSession() {
    let raw = "";
    try {
      raw = sessionStorage.getItem(SESSION_KEY) || "";
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token) return null;
      if (parsed.expires_at && parsed.expires_at * 1000 <= Date.now()) return null;
      state.token = parsed.token;
      state.email = parsed.email || "";
      return parsed;
    } catch {
      return null;
    }
  }

  function signOut(note) {
    state.token = "";
    state.email = "";
    state.feed = [];
    state.desk = [];
    state.acked.clear();
    stopPolling();
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* 무시 */
    }
    el.app.hidden = true;
    el.gate.hidden = false;
    if (note) {
      el.gateNote.textContent = note;
      el.gateNote.hidden = false;
    }
    if (window.google?.accounts?.id) {
      try {
        window.google.accounts.id.disableAutoSelect();
      } catch {
        /* 무시 */
      }
    }
  }

  // ────────────────────────────────────────── 로그인 게이트
  async function handleCredential(response) {
    if (!response || !response.credential) return;
    try {
      const result = await fetch(relayBase() + "/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: response.credential }),
      });
      const data = await result.json().catch(() => ({}));
      if (!result.ok) {
        const detail = typeof data.detail === "string" ? data.detail : "로그인하지 못했어요";
        el.gateNote.textContent = detail;
        el.gateNote.hidden = false;
        return;
      }
      saveSession(data);
      enterApp();
    } catch {
      el.gateNote.textContent = "릴레이 서버에 연결하지 못했어요. 주소를 확인해 주세요.";
      el.gateNote.hidden = false;
    }
  }

  function setupGoogle() {
    if (isPlaceholder(CFG.GOOGLE_CLIENT_ID)) {
      el.gateSetup.hidden = false;
      el.gateSetup.textContent = "config.js의 GOOGLE_CLIENT_ID를 채우면 구글 로그인 버튼이 나타나요.";
      return;
    }
    const start = () => {
      if (!window.google?.accounts?.id) {
        setTimeout(start, 400);
        return;
      }
      window.google.accounts.id.initialize({
        client_id: CFG.GOOGLE_CLIENT_ID,
        callback: handleCredential,
        auto_select: false,
        ux_mode: "popup",
      });
      window.google.accounts.id.renderButton(el.gsiSlot, {
        type: "standard",
        theme: "filled_blue",
        size: "large",
        shape: "pill",
        text: "signin_with",
        locale: "ko",
      });
    };
    start();
  }

  // ────────────────────────────────────────── 탭
  function setTab(tab) {
    state.tab = tab;
    el.tabs.forEach((button) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    Object.entries(el.panels).forEach(([key, panel]) => {
      panel.classList.toggle("is-active", key === tab);
    });
    startPolling();
  }

  function stopPolling() {
    clearInterval(state.deskTimer);
    clearInterval(state.roomTimer);
    state.deskTimer = null;
    state.roomTimer = null;
  }

  function startPolling() {
    stopPolling();
    if (el.app.hidden) return;
    if (state.tab === "desk") {
      refreshDesk();
      state.deskTimer = setInterval(refreshDesk, DESK_POLL_MS);
    } else {
      refreshRoom();
      state.roomTimer = setInterval(refreshRoom, ROOM_POLL_MS);
    }
  }

  // ────────────────────────────────────────── 비서실 지시
  async function refreshDesk() {
    try {
      const data = await api("/api/agent-chat/feed?limit=60");
      state.desk = (data.items || []).filter(
        (item) => Number(item.max_turns) === 1 && (item.source === "web" || item.source === "pickle")
      );
      renderDesk();
      ackShownItems();
    } catch (error) {
      if (error.message !== "unauthorized") setConn(false);
    }
  }

  function ackShownItems() {
    // 화면에 띄운 즉시 ack(서버가 미확인 항목을 오래 보관하도록).
    const targets = state.desk.filter((item) => !item.acked && !state.acked.has(item.id)).map((item) => item.id);
    if (!targets.length) return;
    targets.forEach((id) => state.acked.add(id));
    api("/api/muse-chat/ack", { method: "POST", body: { ids: targets } }).catch(() => {
      targets.forEach((id) => state.acked.delete(id));
    });
  }

  function renderDesk() {
    el.deskList.replaceChildren();
    el.deskCount.textContent = String(state.desk.length);
    el.deskEmpty.hidden = state.desk.length > 0;

    const ordered = [...state.desk].reverse(); // 최신이 위
    for (const item of ordered) {
      const li = document.createElement("li");
      li.className = "desk-item";

      const head = document.createElement("div");
      head.className = "desk-item-head";
      const who = item.source === "pickle" ? ROLE.pickle : ROLE.muse;
      const whoChip = badge(`${who.avatar} ${who.name}`, who.cls);
      head.appendChild(whoChip);
      const stamp = document.createElement("span");
      stamp.className = "note";
      stamp.textContent = timeLabel(item.created_at);
      head.appendChild(stamp);
      head.appendChild(
        item.status === "done" ? badge("답변 완료", "is-done") : badge("답변 대기", "is-waiting")
      );
      li.appendChild(head);

      const question = document.createElement("p");
      question.className = "desk-question";
      question.textContent = item.message;
      li.appendChild(question);

      if (item.reply) {
        const answer = document.createElement("p");
        answer.className = "desk-answer";
        answer.textContent = item.reply;
        li.appendChild(answer);
      } else {
        const waiting = document.createElement("p");
        waiting.className = "note";
        waiting.textContent = "아직 답변이 없어요 · 다음 확인에서 다시 가져옵니다.";
        li.appendChild(waiting);
      }
      el.deskList.appendChild(li);
    }
  }

  async function sendDesk() {
    const text = el.deskInput.value.trim();
    if (!text || state.busy) return;
    state.busy = true;
    el.deskSend.disabled = true;
    try {
      await api("/api/muse-chat/send", {
        method: "POST",
        body: { message: text, meeting_turns: 1, target: state.target },
      });
      el.deskInput.value = "";
      el.deskInput.style.height = "";
      await refreshDesk();
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message);
    } finally {
      state.busy = false;
      el.deskSend.disabled = false;
    }
  }

  // ────────────────────────────────────────── 에이전트 채팅방
  async function refreshRoom() {
    try {
      const data = await api("/api/agent-chat/feed?limit=60");
      state.feed = data.items || [];
      renderRoom();
    } catch (error) {
      if (error.message !== "unauthorized") setConn(false);
    }
  }

  function stripMeetingHeader(item) {
    const text = item.message || "";
    const matched = text.match(/^\[자동 회의 \d+\/\d+\]\s*주제:\s*([\s\S]*)$/);
    if (matched) return matched[1].trim();
    return item.topic || text;
  }

  function meetingBadge(item) {
    const max = Number(item.max_turns) || 1;
    if (max < 2) return null;
    return badge(`회의 ${item.turn_index}/${max}`, "is-turn");
  }

  function userBubble(item) {
    const wrap = document.createElement("div");
    wrap.className = "msg is-me";

    const bubble = document.createElement("div");
    bubble.className = "bubble bubble-me";

    const text = document.createElement("p");
    text.className = "bubble-text";
    text.textContent = stripMeetingHeader(item);
    bubble.appendChild(text);

    const meta = document.createElement("div");
    meta.className = "bubble-meta";
    const turn = meetingBadge(item);
    if (turn) meta.appendChild(turn);
    const stamp = document.createElement("span");
    stamp.className = "stamp";
    stamp.textContent = timeLabel(item.created_at);
    meta.appendChild(stamp);
    bubble.appendChild(meta);

    wrap.appendChild(bubble);
    return wrap;
  }

  function relayBadgeLine(item) {
    const who = item.source === "pickle" ? ROLE.pickle : ROLE.muse;
    const line = document.createElement("div");
    line.className = "relay-badge";
    const label = item.status === "pending" ? `${who.name}에게 전달 중` : `${who.name} 답변`;
    line.textContent = `🤝 회의 ${item.turn_index}/${item.max_turns} · ${label}`;
    return line;
  }

  function agentBubble(item) {
    const isPickle = item.source === "pickle";
    const role = isPickle ? ROLE.pickle : ROLE.muse;

    const wrap = document.createElement("div");
    wrap.className = `msg is-agent ${role.cls}`;

    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = role.avatar;
    avatar.setAttribute("aria-hidden", "true");
    wrap.appendChild(avatar);

    const column = document.createElement("div");
    column.className = "msg-column";

    const name = document.createElement("span");
    name.className = "msg-name";
    name.textContent = role.name;
    column.appendChild(name);

    const bubble = document.createElement("div");
    bubble.className = `bubble ${isPickle ? "bubble-pickle" : "bubble-muse"}`;
    const text = document.createElement("p");
    text.className = "bubble-text";
    text.textContent = item.reply || "";
    bubble.appendChild(text);

    const meta = document.createElement("div");
    meta.className = "bubble-meta";
    const turn = meetingBadge(item);
    if (turn) meta.appendChild(turn);
    const stamp = document.createElement("span");
    stamp.className = "stamp";
    stamp.textContent = timeLabel(item.replied_at || item.created_at);
    meta.appendChild(stamp);
    bubble.appendChild(meta);

    column.appendChild(bubble);
    wrap.appendChild(column);
    return wrap;
  }

  function renderRoom() {
    const feed = state.feed;
    const visible = state.tidied ? feed.slice(-Math.max(1, TIDY_KEEP)) : feed;

    // 읽고 있던 위치를 튕겨 내지 않도록, 바닥 근처일 때만 따라 내려간다.
    const pinnedToBottom =
      el.feed.scrollHeight - el.feed.scrollTop - el.feed.clientHeight < 80;

    el.feed.replaceChildren();
    el.feedEmpty.hidden = feed.length > 0;
    el.untidy.disabled = !state.tidied || feed.length <= TIDY_KEEP;

    let pendingCount = 0;
    for (const item of visible) {
      if (item.status === "pending") pendingCount += 1;

      if (Number(item.turn_index) >= 2) {
        // 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지로 접어 보여 준다.
        el.feed.appendChild(relayBadgeLine(item));
      } else {
        el.feed.appendChild(userBubble(item));
      }

      if (item.reply) el.feed.appendChild(agentBubble(item));
    }

    const hasPending = pendingCount > 0;
    el.statusLine.hidden = !hasPending;
    if (hasPending) el.statusText.textContent = "다음 답변을 기다려요";

    if (pinnedToBottom) el.feed.scrollTop = el.feed.scrollHeight;
  }

  function scrollRoomToBottom() {
    el.feed.scrollTop = el.feed.scrollHeight;
  }

  async function sendRoom() {
    const text = el.roomInput.value.trim();
    if (!text || state.busy) return;
    state.busy = true;
    el.roomSend.disabled = true;
    const meeting = state.mode === "meeting";
    try {
      await api("/api/muse-chat/send", {
        method: "POST",
        body: {
          message: text,
          meeting_turns: meeting ? state.turns : 1,
          target: "muse",
        },
      });
      el.roomInput.value = "";
      el.roomInput.style.height = "";
      if (state.tidied) setTidied(false);
      await refreshRoom();
      scrollRoomToBottom();
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message);
    } finally {
      state.busy = false;
      el.roomSend.disabled = false;
    }
  }

  function setTidied(next) {
    state.tidied = next;
    renderRoom();
  }

  // ────────────────────────────────────────── 모드·턴 선택
  function updateComposerCopy() {
    const meeting = state.mode === "meeting";
    el.modeSingle.classList.toggle("is-active", !meeting);
    el.modeMeeting.classList.toggle("is-active", meeting);
    el.turnsRow.hidden = !meeting;

    el.roomInput.placeholder = meeting
      ? `회의 주제를 입력하세요 (${state.turns}턴 자동 회의)`
      : "지시할 내용을 입력하세요";

    el.modeNote.textContent = meeting
      ? `🤝 자동 회의 ${state.turns}턴 · 메타 뮤즈가 열고 피클 AI와 번갈아 답해요. ${state.turns}턴이 끝나면 마지막 답변에서 정리돼요.`
      : "💬 1회 질문 · 답변 한 번 받고 끝나요.";
  }

  function setMode(mode) {
    state.mode = mode;
    try {
      sessionStorage.setItem(MODE_KEY, mode);
    } catch {
      /* 무시 */
    }
    updateComposerCopy();
  }

  function setTurns(turns) {
    state.turns = turns;
    try {
      sessionStorage.setItem(TURNS_KEY, String(turns));
    } catch {
      /* 무시 */
    }
    Array.from(el.turnPills.querySelectorAll(".pill")).forEach((pill) => {
      pill.classList.toggle("is-active", Number(pill.dataset.turns) === turns);
    });
    updateComposerCopy();
  }

  function restoreComposer() {
    let mode = "single";
    let turns = MEETING_CHOICES[0] || 4;
    try {
      const savedMode = sessionStorage.getItem(MODE_KEY);
      if (savedMode === "meeting" || savedMode === "single") mode = savedMode;
      const savedTurns = Number(sessionStorage.getItem(TURNS_KEY));
      if (MEETING_CHOICES.includes(savedTurns)) turns = savedTurns;
    } catch {
      /* 무시 */
    }
    state.mode = mode;
    state.turns = turns;
    setTurns(turns);
    setMode(mode);
  }

  // ────────────────────────────────────────── 앱 진입
  function enterApp() {
    el.gate.hidden = true;
    el.app.hidden = false;
    el.me.textContent = state.email || "";
    el.gateNote.hidden = true;
    restoreComposer();
    setTab("desk");
    refreshDesk();
    refreshRoom();
  }

  // ────────────────────────────────────────── 이벤트
  function bindEvents() {
    el.tabs.forEach((button) => {
      button.addEventListener("click", () => setTab(button.dataset.tab));
    });

    el.target.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-target]");
      if (!button) return;
      state.target = button.dataset.target;
      Array.from(el.target.querySelectorAll("button")).forEach((item) => {
        item.classList.toggle("is-active", item === button);
      });
    });

    el.deskSend.addEventListener("click", sendDesk);
    el.deskInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendDesk();
      }
    });

    el.roomSend.addEventListener("click", sendRoom);
    el.roomInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendRoom();
      }
    });

    [el.deskInput, el.roomInput].forEach((input) => {
      input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
      });
    });

    el.modeSingle.addEventListener("click", () => setMode("single"));
    el.modeMeeting.addEventListener("click", () => setMode("meeting"));
    el.turnPills.addEventListener("click", (event) => {
      const pill = event.target.closest("button[data-turns]");
      if (pill) setTurns(Number(pill.dataset.turns));
    });

    el.tidy.addEventListener("click", () => setTidied(true));
    el.untidy.addEventListener("click", () => setTidied(false));
    el.logout.addEventListener("click", () => signOut("로그아웃했어요."));

    document.addEventListener("visibilitychange", () => {
      if (document.hidden || el.app.hidden) {
        stopPolling();
      } else {
        startPolling();
      }
    });
  }

  function boot() {
    bindEvents();
    const session = loadSession();
    if (session) {
      enterApp();
    } else {
      el.gate.hidden = false;
      setupGoogle();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
