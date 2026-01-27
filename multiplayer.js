/* multiplayer.js - Render (WebSocket) version
   Minimal change: replaces Vercel /api calls with WS messages + server broadcasts. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // UI
  const roomCodeLabel = $('roomCodeLabel');
  const connDot = $('connDot');
  const connState = $('connState');

  const oppScore = $('oppScore');
  const timeLeft = $('timeLeft');
  const roundLabel = $('roundLabel');

   // Goal UI (Home overlay)
  const goalOverlay = $('goalOverlay');
const closeGoalBtn = $('closeGoalBtn');
const goalBackBtn = $('goalBackBtn');
const goalConfirmBtn = $('goalConfirmBtn');
const goalSelect = $('goalSelect');
const scoreTargetField = $('scoreTargetField');
const cargoTargetField = $('cargoTargetField');
const targetScoreInput = $('targetScoreInput');
const targetCargoInput = $('targetCargoInput');
const goalSubtitle = $('goalSubtitle');


  const hintBtn = $('hintBtn');
  const soundBtn = $('soundBtn');
  const leaveBtn = $('leaveBtn');
  const settingsBtn = $('settingsBtn');
  const copyRoomBtn = $('copyRoomBtn');

  const homeOverlay = $('homeOverlay');
  const lobbyOverlay = $('lobbyOverlay');
  const startOverlay = $('startOverlay');
  const resultOverlay = $('resultOverlay');
  const settingsOverlay = $('settingsOverlay');

  const closeHomeBtn = $('closeHomeBtn');
  const closeLobbyBtn = $('closeLobbyBtn');
  const closeResultBtn = $('closeResultBtn');
  const closeSettingsBtn = $('closeSettingsBtn');
  const closeSettingsBtn2 = $('closeSettingsBtn2');

  const nameInput = $('nameInput');
  const durationSelect = $('durationSelect');
  const createRoomBtn = $('createRoomBtn');
  const joinRoomBtn = $('joinRoomBtn');
  const joinCodeInput = $('joinCodeInput');
  const practiceBtn = $('practiceBtn');

  const roomCodeBig = $('roomCodeBig');
  const copyRoomBtn2 = $('copyRoomBtn2');
  const leaveRoomBtn = $('leaveRoomBtn');
  const playersList = $('playersList');
  const readyBtn = $('readyBtn');
  const unreadyBtn = $('unreadyBtn');
  const lobbyMsg = $('lobbyMsg');

  const countdownBig = $('countdownBig');

  const finalYou = $('finalYou');
  const finalOpp = $('finalOpp');
  const winnerLine = $('winnerLine');
  const playAgainBtn = $('playAgainBtn');
  const backToLobbyBtn = $('backToLobbyBtn');
  const resultMsg = $('resultMsg');

  // state
  let playerId = localStorage.getItem('cs_playerId') || null;
  let playerName = localStorage.getItem('cs_playerName') || '';
  let soundOn = localStorage.getItem('cs_soundOn');
  soundOn = soundOn === null ? true : (soundOn === 'true');
  let dismissedResultToLobby = false;


  let mode = 'home'; // home | practice | room
  let roomCode = null;
  let room = null;
  let currentObjective = { type: 'timed-score', durationSec: 90, targetScore: 5000, targetCargo: 5 };

  // WebSocket
  let ws = null;
  let wsConnected = false;
  let reconnectTimer = null;

  // time sync
  let serverOffsetMs = 0; // serverNow - Date.now()

  // round tracking
  let activeRoundIndex = null;
  let finalSentForRound = null;

  // practice mode tracking
  let practiceDurationSec = 90;
  let practiceEndAt = null;
  let practiceFinished = false;

  // smooth tick
  let tickHandle = null;

  // score throttling
  let lastScoreSent = 0;
  let scoreSendCooldownUntil = 0;

  function nowServerEstimate() {
    return Date.now() + serverOffsetMs;
  }

  function setConn(text, state) {
    connState.textContent = text;
    connDot.classList.remove('online', 'offline');
    if (state === 'online') connDot.classList.add('online');
    if (state === 'offline') connDot.classList.add('offline');
  }

  function showOverlay(which) {
  const toggle = (el, on) => { if (el) el.classList.toggle('show', !!on); };

  toggle(homeOverlay, which === 'home');
  toggle(lobbyOverlay, which === 'lobby');
  toggle(startOverlay, which === 'start');
  toggle(resultOverlay, which === 'result');
  toggle(settingsOverlay, which === 'settings');
  toggle(goalOverlay, which === 'goal'); // ✅ safe even if goalOverlay is missing
}

  function updateGoalFields() {
  const t = goalSelect.value;
  scoreTargetField.style.display = (t === 'score-race') ? '' : 'none';
  cargoTargetField.style.display = (t === 'timed-cargo') ? '' : 'none';
}

let pendingGoalAction = null; // 'practice' | 'create' | 'join'
let pendingJoinCode = null;


function readObjectiveFromGoalUI(durationSec) {
  const type = goalSelect.value;
  const dur = parseInt(durationSec, 10) || 90;
  const targetScore = Math.max(100, parseInt(targetScoreInput.value, 10) || 5000);
  const targetCargo = Math.max(1, parseInt(targetCargoInput.value, 10) || 5);
  return { type, durationSec: dur, targetScore, targetCargo };
}

function normalizeCode(s) {
    return String(s || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  }

  function makeId() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'p_' + Math.random().toString(16).slice(2) + '_' + Date.now().toString(16);
  }

  function setRoomUI(code, roomObj) {
    roomCodeLabel.textContent = code || 'Offline';
    roomCodeBig.textContent = code || '—';
    copyRoomBtn.disabled = !code;
    copyRoomBtn2.disabled = !code;
    roundLabel.textContent = roomObj?.round?.index ? String(roomObj.round.index) : '—';

    const opp = roomObj ? getOpponent(roomObj) : null;
    oppScore.textContent = opp ? String(opp.score ?? 0) : '—';
  }

  async function copyRoomCode() {
    if (!roomCode) return;
    try { await navigator.clipboard.writeText(roomCode); } catch (_) {}
  }

  function setTimerDisplay(msLeft) {
    if (msLeft == null) {
      timeLeft.textContent = '—';
      return;
    }
    const s = Math.max(0, Math.ceil(msLeft / 1000));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    timeLeft.textContent = `${mm}:${String(ss).padStart(2, '0')}`;
  }

  function syncHintAvailability() {
  if (!hintBtn) return;
  hintBtn.disabled = (mode === 'room');
}

  function setSound(on) {
    soundOn = !!on;
    localStorage.setItem('cs_soundOn', String(soundOn));
    soundBtn.textContent = `Sound: ${soundOn ? 'On' : 'Off'}`;
    window.ColorSwapGame.setSoundEnabled(soundOn);
  }

  function renderPlayersList(roomObj) {
    playersList.innerHTML = '';
    const players = roomObj.players || [];
    for (const p of players) {
      const row = document.createElement('div');
      row.className = 'playerRow';

      const nm = document.createElement('div');
      nm.className = 'playerName';
      nm.textContent = (p.name || 'Player') + (p.id === playerId ? ' (You)' : '');

      const badge = document.createElement('div');
      badge.className = 'playerBadge' + (p.ready ? ' ready' : '');
      badge.textContent = p.ready ? 'Ready' : 'Not ready';

      row.appendChild(nm);
      row.appendChild(badge);
      playersList.appendChild(row);
    }
  }

  function getOpponent(roomObj) {
    const players = roomObj.players || [];
    return players.find(p => p.id !== playerId) || null;
  }

  function connectWS() {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/ws`;
    ws = new WebSocket(url);

    ws.addEventListener('open', () => {
      wsConnected = true;
      setConn(mode === 'room' ? 'Online' : 'Practice', mode === 'room' ? 'online' : 'offline');
    });

    ws.addEventListener('close', () => {
      wsConnected = false;
      if (mode === 'room') setConn('Reconnecting…', 'offline');
      scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      wsConnected = false;
      if (mode === 'room') setConn('Reconnecting…', 'offline');
      scheduleReconnect();
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try { 
        msg = JSON.parse(ev.data); 
      } catch (err) {
        console.error('Failed to parse WebSocket message:', err);
        return;
      }
      
      // Validate message has expected structure
      if (!msg || typeof msg.type !== 'string') {
        console.warn('Invalid message format:', msg);
        return;
      }

      if (msg.type === 'hello' && msg.serverNow) {
        serverOffsetMs = Number(msg.serverNow) - Date.now();
        return;
      }

      if (msg.type === 'error') {
        alert(msg.error || 'Server error');
        return;
      }

      if ((msg.type === 'created' || msg.type === 'joined' || msg.type === 'state') && msg.room) {
        if (msg.serverNow) serverOffsetMs = Number(msg.serverNow) - Date.now();
        room = msg.room;
        roomCode = room.code;
        setRoomUI(roomCode, room);

        if (room?.objective?.type) currentObjective = room.objective;

        if (room.round?.state === 'lobby') {
          showOverlay('lobby');
          renderPlayersList(room);
          const players = room.players || [];
          if (players.length < 2) lobbyMsg.textContent = 'Waiting for opponent…';
          else lobbyMsg.textContent = 'Opponent joined. Ready up!';
        }
        return;
      }
    });
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectWS();
      // if we were in a room, attempt to re-join automatically
      if (mode === 'room' && roomCode && wsConnected) {
        sendWS({ type: 'join', code: roomCode, playerId, playerName });
      }
    }, 900);
  }

  function sendWS(obj) {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify(obj));
  }

  function readObjectiveFromUI(durationSec) {
    const type = (goalSelect && goalSelect.value) ? goalSelect.value : 'timed-score';
    const dur = parseInt(durationSec, 10) || 90;
    const tScore = Math.max(500, parseInt(targetScoreInput?.value, 10) || 5000);
    const tCargo = Math.max(1, parseInt(targetCargoInput?.value, 10) || 5);
    return { type, durationSec: dur, targetScore: tScore, targetCargo: tCargo };
  }

  function applyObjectiveToPractice(obj) {
  // Practice rules:
  // - timed-score: timer ends, highest score result
  // - timed-cargo: NO timer; first to target cargo
  // - score-race: NO timer; first to target score

  // reset to defaults unless a mode overrides
  window.ColorSwapGame.setCargoSpawnChances?.({ cargo: 0.20, cargo2: 0.10 });

  if (obj.type === 'score-race') {
    practiceEndAt = null;
    setTimerDisplay(null);
    window.ColorSwapGame.setGoals({ pointsGoal: obj.targetScore, cargoGoal: 0 });
    return;
  }

  if (obj.type === 'timed-cargo') {
    practiceEndAt = null;
    setTimerDisplay(null);

    window.ColorSwapGame.setCargoSpawnChances?.({ cargo: 0.85, cargo2: 0.35 });
    window.ColorSwapGame.setGoals({ pointsGoal: 0, cargoGoal: obj.targetCargo });
    return;
  }

    // timed-score default
  practiceEndAt = Date.now() + obj.durationSec * 1000;
  setTimerDisplay(obj.durationSec * 1000);
  window.ColorSwapGame.setGoals({ pointsGoal: 0, cargoGoal: 0 });
}

  function endPractice(reasonText) {
    practiceFinished = true;
    window.ColorSwapGame.setLocked(true);

    const sc = window.ColorSwapGame.getScore();
    const cg = window.ColorSwapGame.getCargoDelivered ? window.ColorSwapGame.getCargoDelivered() : 0;

    finalYou.textContent = String(sc);
    finalOpp.textContent = '—';

    if (currentObjective.type === 'timed-cargo') {
      winnerLine.textContent = `Cargo target reached! (${currentObjective.targetCargo})`;
      resultMsg.textContent = `Delivered: ${cg}. ${reasonText || ''}`.trim();
    } else if (currentObjective.type === 'score-race') {
      winnerLine.textContent = `Target reached! (${currentObjective.targetScore})`;
      resultMsg.textContent = `Score race complete. ${reasonText || ''}`.trim();
    } else {
      winnerLine.textContent = 'Practice Complete';
      resultMsg.textContent = `Timed high score complete. ${reasonText || ''}`.trim();
    }

    showOverlay('result');
  }

  function enterPractice(durationSec) {
  mode = 'practice';
  syncHintAvailability();
  roomCode = null;
  room = null;
  activeRoundIndex = null;
  finalSentForRound = null;

  currentObjective = readObjectiveFromUI(durationSec);
    practiceDurationSec = currentObjective.durationSec;
    practiceFinished = false;

  setConn('Practice', 'offline');
  setRoomUI(null, null);
  showOverlay(null);

  window.ColorSwapGame.startNewRound();
  window.ColorSwapGame.setLocked(false);

  applyObjectiveToPractice(currentObjective);
  oppScore.textContent = '—';
  roundLabel.textContent = '—';
}

  async function createRoom() {
    connectWS();
    mode = 'room';
    syncHintAvailability();

    const durationSec = parseInt(durationSelect.value, 10) || 90;
    const name = (nameInput.value || '').trim().slice(0, 16) || 'Player';
    playerName = name;
    localStorage.setItem('cs_playerName', playerName);

    setConn('Connecting…', 'offline');
    showOverlay('lobby');

    const objective = readObjectiveFromUI(durationSec);
    sendWS({ type: 'create', playerId, playerName, durationSec, objective });
   }

  async function joinRoom() {
    connectWS();
    mode = 'room';
    syncHintAvailability();

    const code = normalizeCode(joinCodeInput.value);
    if (!code) throw new Error('Enter a room code.');

    const name = (nameInput.value || '').trim().slice(0, 16) || 'Player';
    playerName = name;
    localStorage.setItem('cs_playerName', playerName);

    setConn('Connecting…', 'offline');
    showOverlay('lobby');

    const objective = readObjectiveFromUI(durationSelect.value);
    sendWS({ type: 'join', code, playerId, playerName });
   }

  async function leaveRoom() {
    mode = 'home';
    syncHintAvailability();
    roomCode = null;
    room = null;
    activeRoundIndex = null;
    finalSentForRound = null;

    setConn('Practice', 'offline');
    setRoomUI(null, null);
    oppScore.textContent = '—';
    setTimerDisplay(null);
    roundLabel.textContent = '—';
    showOverlay('home');
    window.ColorSwapGame.setLocked(true);
  }

  async function setReady(ready) {
    if (!roomCode) return;
    sendWS({ type: 'ready', code: roomCode, playerId, playerName, ready: !!ready });
  }

  async function requestRematch() {
    if (!roomCode) return;
    sendWS({ type: 'rematch', code: roomCode, playerId, playerName });
    // auto-ready like before
    setTimeout(() => setReady(true), 80);
  }

  async function submitFinalIfNeeded() {
    if (!room || !roomCode) return;
    const r = room.round;
    if (!r) return;

    const roundKey = `${roomCode}:${r.index}`;
    if (finalSentForRound === roundKey) return;

    const myFinal = window.ColorSwapGame.getScore();
    finalSentForRound = roundKey;
    sendWS({ type: 'final', code: roomCode, playerId, playerName, finalScore: myFinal });
  }

  async function sendScoreThrottled() {
    if (!room || !roomCode) return;
    const r = room.round;
    if (!r || r.state !== 'running') return;

    const now = Date.now();
    if (now < scoreSendCooldownUntil) return;

    const sc = window.ColorSwapGame.getScore();
    if (sc === lastScoreSent) return;

    lastScoreSent = sc;
    scoreSendCooldownUntil = now + 220;

    sendWS({ type: 'score', code: roomCode, playerId, playerName, score: sc });
  }

  function tick() {
    // PRACTICE MODE
if (mode === 'practice') {
  if (practiceFinished) return;

  // SCORE RACE
  if (currentObjective.type === 'score-race') {
    const sc = window.ColorSwapGame.getScore();
    if (sc >= currentObjective.targetScore) {
      endPractice('Score goal reached.');
    }
    return;
  }

  // CARGO RACE
  if (currentObjective.type === 'timed-cargo') {
    const cg = window.ColorSwapGame.getCargoDelivered
      ? window.ColorSwapGame.getCargoDelivered()
      : 0;

    if (cg >= currentObjective.targetCargo) {
      endPractice('Cargo goal reached.');
    }
    return;
  }

  // TIMED SCORE (only mode with a timer now)
  if (!practiceEndAt) {
    setTimerDisplay(null);
    return;
  }

  const msLeft = practiceEndAt - Date.now();
  if (msLeft > 0) {
    setTimerDisplay(msLeft);
    return;
  }

  setTimerDisplay(0);
  endPractice('Time up.');
  return;
}

    // MULTIPLAYER mode
    if (!room || !room.round) {
      setTimerDisplay(null);
      return;
    }

    const r = room.round;
    if (r && r.state !== 'finished') dismissedResultToLobby = false;
    const now = nowServerEstimate();

    const opp = getOpponent(room);
    oppScore.textContent = opp ? String(opp.score ?? 0) : '—';
    roundLabel.textContent = String(r.index);

    if (r.state === 'running') {
      const startAt = r.startAt || now;
      const endAt = r.endAt || now;

      // new round start detection
      if (activeRoundIndex !== r.index) {
        activeRoundIndex = r.index;
        finalSentForRound = null;
        window.ColorSwapGame.startNewRound();
        window.ColorSwapGame.setLocked(true);
      }

      if (now < startAt) {
        showOverlay('start');
        const sLeft = Math.max(0, Math.ceil((startAt - now) / 1000));
        countdownBig.textContent = String(Math.min(9, sLeft));
        if (currentObjective.type === 'timed-score') setTimerDisplay(endAt - startAt);
else setTimerDisplay(null);
        window.ColorSwapGame.setLocked(true);
      } else if (now >= startAt && now < endAt) {
  showOverlay(null);
  window.ColorSwapGame.setLocked(false);

  // ✅ Only show timer for timed-score. Hide it for score-race + cargo-race.
  if (currentObjective.type === 'timed-score') {
    setTimerDisplay(endAt - now);
  } else {
    setTimerDisplay(null);
  }

  sendScoreThrottled();
}
 else {
        window.ColorSwapGame.setLocked(true);
        setTimerDisplay(0);
        submitFinalIfNeeded();
      }
    } else if (r.state === 'finished') {if (dismissedResultToLobby) {
  setTimerDisplay(null);
  window.ColorSwapGame.setLocked(true);
  showOverlay('lobby');
  renderPlayersList(room);
  return;
}

      window.ColorSwapGame.setLocked(true);
      setTimerDisplay(0);

      const me = (room.players || []).find(p => p.id === playerId);
      const oppp = getOpponent(room);

      const myFinal = me?.finalScore;
      const oppFinal = oppp?.finalScore;

      finalYou.textContent = String(myFinal ?? window.ColorSwapGame.getScore());
      finalOpp.textContent = String(oppFinal ?? (oppp?.score ?? 0));

      if (myFinal != null && oppFinal != null) {
        let winText = 'Tie!';
        if (myFinal > oppFinal) winText = 'You win!';
        if (myFinal < oppFinal) winText = 'You lose!';
        winnerLine.textContent = winText;
        resultMsg.textContent = `Round ${r.index} complete. Click “Play Again” to run another round in this room.`;
      } else {
        winnerLine.textContent = 'Waiting…';
        resultMsg.textContent = 'Waiting for opponent to finish…';
      }

      showOverlay('result');
    } else {
      // lobby
      setTimerDisplay(null);
      window.ColorSwapGame.setLocked(true);
      showOverlay('lobby');
      renderPlayersList(room);
    }
  }

  async function init() {
  // player id
  if (!playerId) {
    playerId = makeId();
    localStorage.setItem('cs_playerId', playerId);
  }

  // name
  if (!playerName) playerName = 'Player';
  nameInput.value = playerName;

  // ✅ await engine init so failures don’t silently kill the game
  try {
    await window.ColorSwapGame.init({
      boardId: 'board',
      boardWrapId: 'boardWrap',
      toastId: 'toast',
      srId: 'srAnnounce',
      scoreId: 'myScore',
      comboId: 'comboLabel',
      swapsId: 'swapsLabel',
      goalPointsId: 'goalPoints',   // ✅ add these two if you use them in game.js
      goalCargoId: 'goalCargo'
    });
  } catch (err) {
    console.error(err);
    alert(err?.message || String(err));
    return;
  }

  window.ColorSwapGame.setLocked(true);
  window.ColorSwapGame.setSoundEnabled(soundOn);

  // buttons
  hintBtn.addEventListener('click', () => window.ColorSwapGame.showHint());
  syncHintAvailability();
  soundBtn.addEventListener('click', () => setSound(!soundOn));

    settingsBtn.addEventListener('click', () => {
  // toggle settings like a drawer
  if (settingsOverlay.classList.contains('show')) showOverlay(null);
  else showOverlay('settings');
});

// Single handler for both close buttons
const closeSettings = () => showOverlay(null);
closeSettingsBtn.addEventListener('click', closeSettings);
closeSettingsBtn2.addEventListener('click', closeSettings);

// tap outside the card to close
settingsOverlay.addEventListener('click', (e) => {
  if (e.target === settingsOverlay) showOverlay(null);
});

    copyRoomBtn.addEventListener('click', copyRoomCode);
    copyRoomBtn2.addEventListener('click', copyRoomCode);

    closeHomeBtn.addEventListener('click', () => showOverlay(null));
    closeLobbyBtn.addEventListener('click', () => showOverlay(null));
    closeResultBtn.addEventListener('click', () => showOverlay(null));

    leaveBtn.addEventListener('click', () => {
      if (mode === 'room') leaveRoom();
      else showOverlay('home');

      if (goalSelect) {
  goalSelect.addEventListener('change', updateGoalFields);
  updateGoalFields(); // keep fields in sync on open
}

    });

    // ---- Goal overlay flow ----
let pendingGoalAction = null; // 'practice' | 'create' | 'join'
let pendingJoinCode = null;

// keep the goal fields in sync with selection
goalSelect.addEventListener('change', updateGoalFields);

// open goal overlay for each entry point
practiceBtn.addEventListener('click', () => {
  pendingGoalAction = 'practice';
  goalSubtitle.textContent = 'Practice has no countdown. Pick your goal and start.';
  updateGoalFields();
  showOverlay('goal');
});

createRoomBtn.addEventListener('click', () => {
  pendingGoalAction = 'create';
  goalSubtitle.textContent = 'Multiplayer: room creator sets the goal for both players.';
  updateGoalFields();
  showOverlay('goal');
});

joinRoomBtn.addEventListener('click', () => {
  pendingGoalAction = 'join';
  pendingJoinCode = normalizeCode(joinCodeInput.value);
  if (!pendingJoinCode) { alert('Enter a room code.'); return; }
  goalSubtitle.textContent = 'Joining: the creator’s goal will be used.';
  updateGoalFields();
  showOverlay('goal');
});

// goal overlay nav
goalBackBtn.addEventListener('click', () => showOverlay('home'));
closeGoalBtn.addEventListener('click', () => showOverlay('home'));

// confirm goal selection
goalConfirmBtn.addEventListener('click', async () => {
  const obj = readObjectiveFromGoalUI(durationSelect.value);
  currentObjective = obj;

  // PRACTICE: apply objective + start (no countdown)
  if (pendingGoalAction === 'practice') {
    showOverlay(null);
    enterPractice(durationSelect.value); // enterPractice should use currentObjective internally
    return;
  }

  // MULTIPLAYER CREATE: creator sets objective
  if (pendingGoalAction === 'create') {
    try {
      showOverlay('lobby');
      await createRoomWithObjective(obj);
    } catch (err) {
      alert(err.message || String(err));
      showOverlay('home');
    }
    return;
  }

  // MULTIPLAYER JOIN: do NOT send objective
  if (pendingGoalAction === 'join') {
    try {
      showOverlay('lobby');
      await joinRoomWithCode(pendingJoinCode);
    } catch (err) {
      alert(err.message || String(err));
      showOverlay('home');
    }
    return;
  }
});


async function createRoomWithObjective(objective) {
  connectWS();
  mode = 'room';
  syncHintAvailability();

  const durationSec = parseInt(durationSelect.value, 10) || 90;
  const name = (nameInput.value || '').trim().slice(0, 16) || 'Player';
  playerName = name;
  localStorage.setItem('cs_playerName', playerName);

  setConn('Connecting…', 'offline');
  showOverlay('lobby');

  sendWS({ type: 'create', playerId, playerName, durationSec, objective }); // ✅ creator decides
}

async function joinRoomWithCode(code) {
  connectWS();
  mode = 'room';
  syncHintAvailability();

  const name = (nameInput.value || '').trim().slice(0, 16) || 'Player';
  playerName = name;
  localStorage.setItem('cs_playerName', playerName);

  setConn('Connecting…', 'offline');
  showOverlay('lobby');

  sendWS({ type: 'join', code, playerId, playerName }); // ✅ DO NOT send objective
}

    joinCodeInput.addEventListener('input', () => {
      joinCodeInput.value = normalizeCode(joinCodeInput.value);
    });

    nameInput.addEventListener('input', () => {
      const v = (nameInput.value || '').slice(0, 16);
      nameInput.value = v;
      playerName = v || 'Player';
      localStorage.setItem('cs_playerName', playerName);
    });

    readyBtn.addEventListener('click', () => setReady(true));
    unreadyBtn.addEventListener('click', () => setReady(false));

    leaveRoomBtn.addEventListener('click', leaveRoom);

    playAgainBtn.addEventListener('click', async () => {
      try {
        await requestRematch();
        showOverlay('lobby');
      } catch (err) {
        alert(err.message || String(err));
      }
    });

    backToLobbyBtn.addEventListener('click', () => {
  dismissedResultToLobby = true;
  showOverlay('lobby');
  if (room) renderPlayersList(room);
});

    // start tick loop
    if (tickHandle) clearInterval(tickHandle);
    tickHandle = setInterval(tick, 120);

    // initial UI
    setSound(soundOn);
    setConn('Practice', 'offline');
    setTimerDisplay(null);
    setRoomUI(null, null);
    showOverlay('home');

    // connect WS lazily (only needed for room), but safe to open now too:
    connectWS();
  }

  window.addEventListener('load', init);
})();
