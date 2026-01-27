
(() => {
  'use strict';

  // =========================
  // Constants (same as before)
  // =========================
  const ROWS = 8;
  const COLS = 8;

  const COLORS = [
    { name: 'Pink',   a: '#ff4fa3', b: '#ff7bd3' },
    { name: 'Cyan',   a: '#2ee8ff', b: '#67b7ff' },
    { name: 'Lime',   a: '#45ff9a', b: '#b6ff4d' },
    { name: 'Gold',   a: '#ffd84a', b: '#ff9e2c' },
    { name: 'Violet', a: '#b15cff', b: '#ff5bff' },
    { name: 'Coral',  a: '#ff5b5b', b: '#ff9a5b' },
  ];

    const SPECIAL = {
    NONE: 'none',
    STRIPED_H: 'striped-h',
    STRIPED_V: 'striped-v',
    WRAPPED: 'wrapped',
    BOMB: 'bomb',
    CARGO: 'cargo',

    // 2x2 cargo entity
    CARGO2: 'cargo2',            // anchor (top-left)
    CARGO2_PART: 'cargo2-part',  // other 3 cells
  };

  const BASE_POINTS_PER_TILE = 10;
  const COMBO_BONUS_STEP = 0.25;
  const CARGO_BONUS = 250;

  // Animation timing (canvas uses easing rather than CSS transitions)
  const SWAP_MS = 140;
  const DROP_MS = 170;
  const CLEAR_MS = 180;
  const CASCADE_PAUSE_MS = 55;

  // Canvas feel
  const FLOAT = {amp: 0.6, speed: 0.4};
  const DROP_EASE = 14;      // higher = snappier
  const SWAP_EASE = 18;
  const CLEAR_EASE = 16;

  // =========================
  // State / UI bindings
  // =========================
  let ui = {};
  let boardWrap = null;
  let canvas = null;
  let ctx = null;

  let toastEl = null;
  let srAnnounce = null;
  let scoreEl = null;
  let comboEl = null;
  let swapsEl = null;

  let board = [];           // board[r][c] = cell or null
  let busy = false;
  let locked = true;

  let selected = null;      // {r,c}
  let score = 0;
  let swaps = 0;
  let comboMult = 1;
  let cascadeCount = 0;

  // Goal tracking
  let goalPointsEl = null;
  let goalCargoEl = null;
  let pointsGoal = 0;
  let cargoGoal = 0;
  let cargoDelivered = 0;
  let goalsMet = false;

  let onScore = () => {};
  let onSwaps = () => {};
  let onCombo = () => {};

  // unique ids
  let uid = 1;

  // =========================
  // Sound (kept from your file)
  // =========================
  let soundOn = true;
  let audioCtx = null;

  function ensureAudio(){
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(()=>{});
  }
  function beep(freq=440, dur=0.06, type='sine', gain=0.04){
    if (!soundOn) return;
    try{
      ensureAudio();
      const t0 = audioCtx.currentTime;
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(gain, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.01);
    }catch(_){}
  }
  const sClick = ()=>beep(520, 0.035, 'sine', 0.03);
  const sBad   = ()=>beep(220, 0.08, 'sawtooth', 0.04);
  const sScore = ()=>{
    beep(660, 0.05, 'triangle', 0.05);
    setTimeout(()=>beep(880, 0.05, 'triangle', 0.045), 55);
  };

    // =========================
  // Sprites (PNG/SVG loader)
  // =========================
  const SPRITE_URLS = {
    // gems (map these 1:1 to your COLORS order)
    gems: [
      'assets/sprites/gems/arcane.png',     // 0
      'assets/sprites/gems/water.png',      // 1
      'assets/sprites/gems/nature.png',     // 2
      'assets/sprites/gems/lightning.png',  // 3
      'assets/sprites/gems/earth.png',      // 4
      'assets/sprites/gems/fire.png',       // 5
    ],

    // specials
    colorBomb: 'assets/sprites/specials/color_bomb.png',
    cargo: 'assets/sprites/cargo/cargo.png',

    // overlays (optional to wire later; leaving here so repo structure matches)
    stripedH: 'assets/overlays/striped_h_512.svg',
    stripedV: 'assets/overlays/striped_v_512.svg',
    wrapped:  'assets/overlays/wrapped_512.svg',
    ice1:  'assets/overlays/ice_1.svg',
    ice2:  'assets/overlays/ice_2.svg',
  };

  const SPRITES = {
    gems: [],
    colorBomb: null,
    cargo: null,
    stripedH: null,
    stripedV: null,
    wrapped: null,
    ready: false,
  };

  function loadImage(url){
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null); // fail soft: fallback to procedural draw
      img.src = url;
    });
  }

  async function loadSprites(){
    // load gem set
    const gemImgs = await Promise.all(SPRITE_URLS.gems.map(loadImage));
    SPRITES.gems = gemImgs;

    // load specials
    SPRITES.colorBomb = await loadImage(SPRITE_URLS.colorBomb);
    SPRITES.cargo = await loadImage(SPRITE_URLS.cargo);

    // overlays (optional usage)
    SPRITES.stripedH = await loadImage(SPRITE_URLS.stripedH);
    SPRITES.stripedV = await loadImage(SPRITE_URLS.stripedV);
    SPRITES.wrapped  = await loadImage(SPRITE_URLS.wrapped);
    SPRITES.ice1 = await loadImage(SPRITE_URLS.ice1);
    SPRITES.ice2 = await loadImage(SPRITE_URLS.ice2);

    // ready if at least gems loaded
    SPRITES.ready = SPRITES.gems.some(Boolean);
  }

  // =========================
  // Helpers
  // =========================
  const sleep = (ms) => new Promise(res => setTimeout(res, ms));
  const inBounds = (r,c)=> r>=0 && r<ROWS && c>=0 && c<COLS;
  const isAdjacent = (a,b)=> (Math.abs(a.r-b.r)+Math.abs(a.c-b.c))===1;

  function randColor(){ return Math.floor(Math.random() * COLORS.length); }
  function makeCell(color, special=SPECIAL.NONE){ return { color, special, id: uid++ }; }
    // =========================
  // 2x2 CARGO (entity system)
  // =========================
  let cargo2NextId = 1;
  const cargo2Map = new Map(); // id -> { id, r, c } anchor top-left

  function isCargo2(cell){
    return cell && (cell.special === SPECIAL.CARGO2 || cell.special === SPECIAL.CARGO2_PART);
  }

  function canPlaceCargo2At(r, c){
    if (!inBounds(r, c) || !inBounds(r+1, c+1)) return false;

    // must occupy 4 existing non-null tiles (we replace them)
    const spots = [
      [r,c],[r,c+1],
      [r+1,c],[r+1,c+1],
    ];

    for (const [rr,cc] of spots){
      const cell = board[rr]?.[cc];
      if (!cell) return false;
      if (cell.special === SPECIAL.CARGO) return false;
      if (isCargo2(cell)) return false;
    }
    return true;
  }

  function placeCargo2(r, c){
    const id = cargo2NextId++;
    cargo2Map.set(id, { id, r, c });

    // anchor (top-left)
    board[r][c] = makeCell(randColor(), SPECIAL.CARGO2);
    board[r][c].cargoId = id;

    // parts
    board[r][c+1] = makeCell(randColor(), SPECIAL.CARGO2_PART);
    board[r][c+1].cargoId = id;

    board[r+1][c] = makeCell(randColor(), SPECIAL.CARGO2_PART);
    board[r+1][c].cargoId = id;

    board[r+1][c+1] = makeCell(randColor(), SPECIAL.CARGO2_PART);
    board[r+1][c+1].cargoId = id;
  }

  function spawnCargo2AtTop(){
    const tries = 12;
    for (let t=0; t<tries; t++){
      const r = 0;
      const c = Math.floor(Math.random() * (COLS - 1));
      if (canPlaceCargo2At(r, c)){
        placeCargo2(r, c);
        return true;
      }
    }
    return false;
  }

  function stepCargo2GravityOnce(){
    let moved = false;

    // move bottom-most first
    const entities = Array.from(cargo2Map.values()).sort((a,b)=> (b.r - a.r));

    for (const e of entities){
      const r = e.r, c = e.c;

      // need space below bottom row: cells (r+2,c) and (r+2,c+1)
      if (!inBounds(r+2, c) || !inBounds(r+2, c+1)) continue;

      if (
  board[r+2][c] === null && board[r+2][c+1] === null &&
  (iceMap?.[r+2]?.[c] ?? 0) === 0 &&
  (iceMap?.[r+2]?.[c+1] ?? 0) === 0
){
        const a00 = board[r][c];
        const a01 = board[r][c+1];
        const a10 = board[r+1][c];
        const a11 = board[r+1][c+1];

        // clear top row
        board[r][c] = null;
        board[r][c+1] = null;

        // shift down
        board[r+1][c]   = a00;
        board[r+1][c+1] = a01;
        board[r+2][c]   = a10;
        board[r+2][c+1] = a11;

        e.r = r + 1;
        cargo2Map.set(e.id, e);
        moved = true;
      }
    }
    return moved;
  }

  function settleCargo2Gravity(){
    let moved;
    do { moved = stepCargo2GravityOnce(); }
    while (moved);
  }

  function resolveCargo2Delivered(){
    let delivered = false;
    for (const e of Array.from(cargo2Map.values())){
      // bottom row of 2x2 is e.r+1; delivered when that hits ROWS-1
      if (e.r + 1 === ROWS - 1){
        const bonus = Math.round((CARGO_BONUS * 2) * comboMult);
        setScore(score + bonus);
        toast(`Big cargo delivered! +${bonus}`);

        const px = padPx + e.c*(tilePx+gapPx) + tilePx;
        const py = padPx + e.r*(tilePx+gapPx) + tilePx;
        spawnPopRing(px, py, tilePx*0.25, tilePx*2.0, 0.35);
        spawnSparkBurst(px, py, 36, 1.6);
        addShake(12, 0.18);

        // remove all 4 cells
        for (let rr=e.r; rr<=e.r+1; rr++){
          for (let cc=e.c; cc<=e.c+1; cc++){
            const cell = board[rr][cc];
            if (cell) animMap.delete(cell.id);
            board[rr][cc] = null;
          }
        }
        cargo2Map.delete(e.id);
        delivered = true;
      }
    }
    return delivered;
  }

  function stepCargoGravityOnce(){
    let moved = false;

    // Process bottom-up so we don't move the same cargo twice
    for (let r = ROWS - 2; r >= 0; r--){
      for (let c = 0; c < COLS; c++){
        const cell = board[r][c];
        
        // Only move regular cargo (not cargo2 parts)
        if (cell && cell.special === SPECIAL.CARGO){
          // Check if space below is empty
          if (board[r + 1][c] === null && (iceMap?.[r+1]?.[c] ?? 0) === 0){
            // Move cargo down
            board[r + 1][c] = cell;
            board[r][c] = null;
            moved = true;
          }
        }
      }
    }
    
    return moved;
  }

  function settleCargoGravity(){
    let moved;
    do { moved = stepCargoGravityOnce(); }
    while (moved);
  }

  function hexToRgb(hex){
    const h = hex.replace('#','');
    return {
      r: parseInt(h.substring(0,2),16),
      g: parseInt(h.substring(2,4),16),
      b: parseInt(h.substring(4,6),16),
    };
  }
  function rgba(hex, a){
    const {r,g,b} = hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  }
  function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
  function lerp(a,b,t){ return a + (b-a)*t; }

  // =========================
  // Toast / HUD (same behavior)
  // =========================
  let toastTimer = null;
  function toast(msg){
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = msg;
    if (srAnnounce) srAnnounce.textContent = msg;
    toastEl.classList.add('show');
    toastTimer = setTimeout(()=>toastEl.classList.remove('show'), 1200);
  }

  function updateHUD(){
  if (scoreEl) scoreEl.textContent = String(score);
  if (comboEl) comboEl.textContent = `x${comboMult.toFixed(2).replace(/\.00$/,'')}`;
  if (swapsEl) swapsEl.textContent = String(swaps);

  // Goals (optional UI)
  if (goalPointsEl){
    goalPointsEl.textContent = pointsGoal > 0 ? `${Math.min(score, pointsGoal)}/${pointsGoal}` : '—';
  }
  if (goalCargoEl){
    goalCargoEl.textContent = cargoGoal > 0 ? `${Math.min(cargoDelivered, cargoGoal)}/${cargoGoal}` : '—';
  }

  checkGoalsAndCelebrate();
}

function setGoals({ pointsGoal: pg = 0, cargoGoal: cg = 0 } = {}){
  pointsGoal = Math.max(0, pg|0);
  cargoGoal  = Math.max(0, cg|0);
  cargoDelivered = 0;
  goalsMet = false;
  updateHUD();
}

function checkGoalsAndCelebrate(){
  if (goalsMet) return;
  if (pointsGoal <= 0 && cargoGoal <= 0) return;

  const pointsOk = pointsGoal <= 0 ? true : score >= pointsGoal;
  const cargoOk  = cargoGoal  <= 0 ? true : cargoDelivered >= cargoGoal;

  if (pointsOk && cargoOk){
    goalsMet = true;
    // small bonus + juice, but don't end the round (timer decides)
    const bonus = 750;
    score += bonus;
    if (scoreEl) scoreEl.textContent = String(score);
    toast(`Goals complete! +${bonus}`);
    beep(880, 0.08, 'triangle', 0.07);
  }
}

  function setScore(newScore){
    score = newScore;
    updateHUD();
    onScore(score);
  }
  function setCombo(mult){
    comboMult = mult;
    updateHUD();
    onCombo(comboMult);
  }
  function setSwaps(n){
    swaps = n;
    updateHUD();
    onSwaps(swaps);
  }

  function clearSelection(){ selected = null; }

  // =========================
  // Canvas sizing + board metrics
  // =========================
  let DPR = 1;
  let tilePx = 40;
  let gapPx = 7;
  let padPx = 12;
  let boardPx = 0;

  function readCssMetrics(){
    const root = getComputedStyle(document.documentElement);
    tilePx = parseFloat(root.getPropertyValue('--tile')) || tilePx;
    gapPx  = parseFloat(root.getPropertyValue('--gap')) || gapPx;
    padPx  = parseFloat(root.getPropertyValue('--board-pad')) || padPx;
    boardPx = padPx*2 + tilePx*COLS + gapPx*(COLS-1);
  }

  function clampTileSize(){
    if (!boardWrap) return;

    const wrapRect = boardWrap.getBoundingClientRect();
    const root = getComputedStyle(document.documentElement);
    const gap = parseFloat(root.getPropertyValue('--gap')) || 7;
    const pad = parseFloat(root.getPropertyValue('--board-pad')) || 12;

    const availW = Math.max(240, wrapRect.width);
    const availH = Math.max(240, wrapRect.height);

    const maxTileW = Math.floor((availW - (gap*7) - (pad*2)) / 8);
    const maxTileH = Math.floor((availH - (gap*7) - (pad*2)) / 8);
    const tile = Math.max(28, Math.min(56, Math.min(maxTileW, maxTileH)));

    document.documentElement.style.setProperty('--tile', tile + 'px');
    readCssMetrics();
    resizeCanvasToFit();
  }

  function resizeCanvasToFit(){
    if (!canvas || !ctx) return;
    readCssMetrics();

    const rect = canvas.getBoundingClientRect();
    DPR = Math.max(1, Math.min(3, window.devicePixelRatio || 1));

    canvas.width = Math.floor(rect.width * DPR);
    canvas.height = Math.floor(rect.height * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); // draw in CSS pixels
  }

  function cellToXY(r, c){
    const x = padPx + c*(tilePx + gapPx);
    const y = padPx + r*(tilePx + gapPx);
    return { x, y };
  }

  function getCellFromPoint(clientX, clientY){
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const innerX = x - padPx;
    const innerY = y - padPx;
    if (innerX < 0 || innerY < 0) return null;

    const step = tilePx + gapPx;
    const c = Math.floor(innerX / step);
    const r = Math.floor(innerY / step);

    const withinX = (innerX % step) <= tilePx;
    const withinY = (innerY % step) <= tilePx;

    if (!withinX || !withinY) return null;
    if (!inBounds(r,c)) return null;
    return { r, c };
  }

    // =========================
  // ICE TILES (blocker layer)
  // =========================
  const ICE = {
    chance1: 0.07, // 1-layer ice
    chance2: 0.04, // 2-layer ice
    // If you want fewer ice tiles, lower these.
  };

  // iceMap[r][c] = 0,1,2 (layers of ice on the cell)
  let iceMap = Array.from({ length: ROWS }, () => Array(COLS).fill(0));

  function initIceMap(){
    iceMap = Array.from({ length: ROWS }, () => Array(COLS).fill(0));

    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        // Don't ice the top row too heavily (optional, makes early game feel better)
        const bias = (r <= 1) ? 0.75 : 1.0;

        const roll = Math.random();
        if (roll < ICE.chance2 * bias) iceMap[r][c] = 2;
        else if (roll < (ICE.chance2 + ICE.chance1) * bias) iceMap[r][c] = 1;
      }
    }
  }

  function damageIceAt(r, c){
    if (!iceMap?.[r]) return false;
    if (iceMap[r][c] <= 0) return false;
    iceMap[r][c] -= 1;
    return true;
  }

  function canCreateSpecialAt(r, c){
  return (iceMap?.[r]?.[c] ?? 0) === 0;
}

  function drawIceOverlay(x, y, size, level, alpha = 1) {
  if (!level) return;

  const img = (level >= 2) ? SPRITES.ice2 : SPRITES.ice1;
  if (!img) return;

  // ✅ draw slightly larger than tile to fully cover it
  const scale = 1.16;                 // tweak 1.10–1.22 to taste
  const extra = (size * (scale - 1)) * 0.5;
  const dx = x - extra;
  const dy = y - extra;
  const ds = size * scale;
  const ICE_ALPHA = 0.5; // <-- adjust this (0.6 to 1.0)

  ctx.save();
  ctx.globalAlpha = alpha * ICE_ALPHA;
  ctx.drawImage(img, dx, dy, ds, ds);
  ctx.restore();
}

  // =========================
  // Animation state per tile id
  // =========================
  // animMap: id -> {x,y, tx,ty, scale, tScale, alpha, tAlpha, shake, tShake, clearingUntil}
  const animMap = new Map();
  let raf = 0;
  let lastT = 0;
  let nowT = 0;

  function ensureAnimForCell(cell, r, c){
    if (!cell) return;
    let a = animMap.get(cell.id);
    const {x,y} = cellToXY(r,c);
    if (!a){
      a = {
        x, y, tx: x, ty: y,
        scale: 1, tScale: 1,
        alpha: 1, tAlpha: 1,
        shake: 0, tShake: 0,
        clearingUntil: 0,
      };
      animMap.set(cell.id, a);
    } else {
      a.tx = x;
      a.ty = y;
    }
  }

  function syncAnimTargetsFromBoard(){
    // Ensure every current cell has anim state, and target positions are correct
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        const cell = board[r]?.[c];
        if (cell) ensureAnimForCell(cell, r, c);
      }
    }
  }

  function stepAnim(dt){
    // Exponential smoothing toward targets
    const dropK = 1 - Math.exp(-DROP_EASE * dt);
    const swapK = 1 - Math.exp(-SWAP_EASE * dt);
    const clearK = 1 - Math.exp(-CLEAR_EASE * dt);

    for (const a of animMap.values()){
      // position (swap and drop both use same smoothing; we blend by distance)
      const dx = a.tx - a.x;
      const dy = a.ty - a.y;
      const dist = Math.hypot(dx, dy);

      const k = dist > (tilePx*0.25) ? swapK : dropK;
      a.x += dx * k;
      a.y += dy * k;

      // scale/alpha
      a.scale += (a.tScale - a.scale) * clearK;
      a.alpha += (a.tAlpha - a.alpha) * clearK;

      // shake
      a.shake += (a.tShake - a.shake) * clearK;
      a.tShake *= 0.85;
    }
  }

  // =========================
  // Procedural drawing (sprites later)
  // =========================
  function drawBoardPanel(){
    // board background panel with inset + glow
    const w = boardPx;
    const h = boardPx;

    // panel
    ctx.save();
    ctx.translate(0, 0);

    // subtle outer glow
    ctx.shadowColor = 'rgba(140, 90, 255, 0.15)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = 'rgba(20, 18, 30, 0.92)';
    roundRect(ctx, 0, 0, w, h, 16);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    roundRect(ctx, 1, 1, w-2, h-2, 15);
    ctx.stroke();

    ctx.restore();
  }

  function roundRect(c, x, y, w, h, r){
    const rr = Math.min(r, w*0.5, h*0.5);
    c.beginPath();
    c.moveTo(x+rr, y);
    c.arcTo(x+w, y, x+w, y+h, rr);
    c.arcTo(x+w, y+h, x, y+h, rr);
    c.arcTo(x, y+h, x, y, rr);
    c.arcTo(x, y, x+w, y, rr);
    c.closePath();
  }

    function drawGem(cell, x, y, size, alpha, selectedOn=false, hintOn=false){
    const col = (cell.special === SPECIAL.CARGO) ? {a:'#ff9f2c', b:'#ffe46b'} : COLORS[cell.color];
    const r = size * 0.22;
    const inset = size * 0.10;

    // shadow (centered, deterministic)
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.filter = 'blur(2px)';
    roundRect(ctx, x+size*0.18, y+size*0.20, size*0.64, size*0.64, r);
    ctx.fill();
    ctx.filter = 'none';
    ctx.restore();

    // -------------------------
    // SPRITE PATH (preferred)
    // -------------------------
    // Requires you to have a global SPRITES object:
    // SPRITES.gems[colorIndex], SPRITES.colorBomb, SPRITES.cargo
    // If not loaded yet, we fall back to procedural.
    const pad = Math.max(1, Math.floor(size * 0.03));
    const dx = x + pad, dy = y + pad, ds = size - pad*2;

    let img = null;
    if (cell.special === SPECIAL.BOMB) img = (SPRITES && SPRITES.colorBomb) ? SPRITES.colorBomb : null;
    else if (cell.special === SPECIAL.CARGO || cell.special === SPECIAL.CARGO2 || cell.special === SPECIAL.CARGO2_PART)
      img = (SPRITES && SPRITES.cargo) ? SPRITES.cargo : null;

    else img = (SPRITES && SPRITES.gems && SPRITES.gems[cell.color]) ? SPRITES.gems[cell.color] : null;

    if (img){
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, dx, dy, ds, ds);
      ctx.restore();

      // special overlays (keep your procedural ones for now unless you wire SVGs)
      if (cell.special === SPECIAL.STRIPED_H) drawStripes(x, y, size, true, alpha);
      if (cell.special === SPECIAL.STRIPED_V) drawStripes(x, y, size, false, alpha);
      if (cell.special === SPECIAL.WRAPPED) drawWrapped(x, y, size, alpha);

      // selection / hint glow (same as before)
      if (selectedOn){
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.shadowColor = rgba(col.b, 0.85);
        ctx.shadowBlur = 18;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 3;
        roundRect(ctx, x+2, y+2, size-4, size-4, r);
        ctx.stroke();
        ctx.restore();
      } else if (hintOn){
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.shadowColor = 'rgba(255,255,255,0.65)';
        ctx.shadowBlur = 14;
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 3;
        roundRect(ctx, x+3, y+3, size-6, size-6, r);
        ctx.stroke();
        ctx.restore();
      }

      return; // IMPORTANT: don’t draw the procedural gem body underneath
    }

    // -------------------------
    // PROCEDURAL FALLBACK (your original)
    // -------------------------
    ctx.save();
    ctx.globalAlpha = alpha;

    const gx = x, gy = y;
    const grad = ctx.createLinearGradient(gx + size*0.15, gy + size*0.15, gx + size*0.85, gy + size*0.85);
    grad.addColorStop(0, col.b);
    grad.addColorStop(1, col.a);

    roundRect(ctx, x, y, size, size, r);
    ctx.fillStyle = grad;
    ctx.fill();

    // inner faceted highlight (top-left only)
    ctx.save();
    ctx.globalAlpha = alpha * 0.55;
    const hGrad = ctx.createLinearGradient(gx + size*0.10, gy + size*0.10, gx + size*0.55, gy + size*0.55);
    hGrad.addColorStop(0, 'rgba(255,255,255,0.85)');
    hGrad.addColorStop(1, 'rgba(255,255,255,0)');
    roundRect(ctx, x+inset, y+inset, size-inset*2, size-inset*2, r*0.75);
    ctx.fillStyle = hGrad;
    ctx.fill();
    ctx.restore();

    // rim stroke
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    roundRect(ctx, x+1, y+1, size-2, size-2, r);
    ctx.stroke();

    // special overlays
    if (cell.special === SPECIAL.STRIPED_H) drawStripes(x, y, size, true, alpha);
    if (cell.special === SPECIAL.STRIPED_V) drawStripes(x, y, size, false, alpha);
    if (cell.special === SPECIAL.WRAPPED) drawWrapped(x, y, size, alpha);
    if (cell.special === SPECIAL.BOMB) drawBomb(x, y, size, alpha);
    if (cell.special === SPECIAL.CARGO) drawCargo(x, y, size, alpha);

    // selection / hint glow
    if (selectedOn){
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = rgba(col.b, 0.85);
      ctx.shadowBlur = 18;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 3;
      roundRect(ctx, x+2, y+2, size-4, size-4, r);
      ctx.stroke();
      ctx.restore();
    } else if (hintOn){
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = 'rgba(255,255,255,0.65)';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 3;
      roundRect(ctx, x+3, y+3, size-6, size-6, r);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawStripes(x, y, size, horizontal, alpha){
    ctx.save();
    ctx.globalAlpha = alpha * 0.95;
    ctx.lineWidth = Math.max(3, size * 0.10);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.shadowColor = 'rgba(255,255,255,0.35)';
    ctx.shadowBlur = 10;

    const pad = size * 0.18;
    const n = 3;
    for (let i=0; i<n; i++){
      const t = (i+1)/(n+1);
      if (horizontal){
        const yy = y + lerp(pad, size-pad, t);
        ctx.beginPath();
        ctx.moveTo(x+pad, yy);
        ctx.lineTo(x+size-pad, yy);
        ctx.stroke();
      } else {
        const xx = x + lerp(pad, size-pad, t);
        ctx.beginPath();
        ctx.moveTo(xx, y+pad);
        ctx.lineTo(xx, y+size-pad);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawWrapped(x, y, size, alpha){
    ctx.save();
    ctx.globalAlpha = alpha * 0.95;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = Math.max(2, size*0.06);
    ctx.shadowColor = 'rgba(255,255,255,0.35)';
    ctx.shadowBlur = 12;

    const r = size * 0.18;
    roundRect(ctx, x+size*0.16, y+size*0.30, size*0.68, size*0.40, r);
    ctx.stroke();

    roundRect(ctx, x+size*0.30, y+size*0.16, size*0.40, size*0.68, r);
    ctx.stroke();

    // tiny sparkles (top-left only)
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(x+size*0.26, y+size*0.22, size*0.04, 0, Math.PI*2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.arc(x+size*0.38, y+size*0.18, size*0.025, 0, Math.PI*2);
    ctx.fill();

    ctx.restore();
  }

  function drawBomb(x, y, size, alpha){
    // prismatic core (placeholder)
    ctx.save();
    ctx.globalAlpha = alpha;

    // dark orb
    ctx.fillStyle = 'rgba(15,12,20,0.85)';
    ctx.shadowColor = 'rgba(255,255,255,0.18)';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(x+size*0.5, y+size*0.5, size*0.26, 0, Math.PI*2);
    ctx.fill();

    // sprinkles
    ctx.shadowBlur = 0;
    const spr = [
      'rgba(255,79,163,0.9)','rgba(46,232,255,0.9)','rgba(69,255,154,0.9)',
      'rgba(255,216,74,0.9)','rgba(177,92,255,0.9)','rgba(255,91,91,0.9)'
    ];
    for (let i=0; i<22; i++){
      ctx.fillStyle = spr[i % spr.length];
      const ang = (i/22)*Math.PI*2;
      const rr = size*0.20 + (i%3)*size*0.01;
      const px = x + size*0.5 + Math.cos(ang)*rr*0.75;
      const py = y + size*0.5 + Math.sin(ang)*rr*0.75;
      ctx.beginPath();
      ctx.arc(px, py, size*0.018, 0, Math.PI*2);
      ctx.fill();
    }

    // highlight (top-left)
    const h = ctx.createRadialGradient(x+size*0.38, y+size*0.36, size*0.02, x+size*0.38, y+size*0.36, size*0.22);
    h.addColorStop(0, 'rgba(255,255,255,0.75)');
    h.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = h;
    ctx.beginPath();
    ctx.arc(x+size*0.5, y+size*0.5, size*0.26, 0, Math.PI*2);
    ctx.fill();

    ctx.restore();
  }

  function drawCargo(x, y, size, alpha){
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(255,200,80,0.30)';
    ctx.shadowBlur = 18;

    // embossed sigil
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(x+size*0.50, y+size*0.22);
    ctx.lineTo(x+size*0.58, y+size*0.42);
    ctx.lineTo(x+size*0.80, y+size*0.44);
    ctx.lineTo(x+size*0.62, y+size*0.56);
    ctx.lineTo(x+size*0.68, y+size*0.78);
    ctx.lineTo(x+size*0.50, y+size*0.66);
    ctx.lineTo(x+size*0.32, y+size*0.78);
    ctx.lineTo(x+size*0.38, y+size*0.56);
    ctx.lineTo(x+size*0.20, y+size*0.44);
    ctx.lineTo(x+size*0.42, y+size*0.42);
    ctx.closePath();
    ctx.fill();

    roundRect(ctx, x+2, y+2, size-4, size-4, size*0.22);
    ctx.stroke();
    ctx.restore();
  }

    // =========================
  // JUICE SYSTEM (particles + beams + shockwaves + shake)
  // =========================
  const JUICE = {
    particles: [],
    beams: [],
    shockwaves: [],
    shakeT: 0,
    shakeAmp: 0,
  };

  function rand(min, max){ return min + Math.random() * (max - min); }

  function addShake(amount = 6, duration = 0.12){
    JUICE.shakeAmp = Math.max(JUICE.shakeAmp, amount);
    JUICE.shakeT = Math.max(JUICE.shakeT, duration);
  }

  function spawnSparkBurst(px, py, count = 14, power = 1){
    for (let i=0; i<count; i++){
      const a = Math.random() * Math.PI * 2;
      const sp = rand(120, 320) * power;
      JUICE.particles.push({
        x: px, y: py,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: rand(0.18, 0.34),
        t: 0,
        size: rand(2, 5) * power,
        rot: rand(0, Math.PI*2),
        vr: rand(-8, 8),
        kind: 'spark'
      });
    }
  }

  function spawnPopRing(px, py, r0, r1, duration=0.18){
    JUICE.shockwaves.push({
      x: px, y: py,
      r0, r1,
      t: 0,
      life: duration,
      kind: 'ring'
    });
  }

  function spawnBeamRow(row, yCenter, widthPx, duration=0.18){
    JUICE.beams.push({
      kind: 'row',
      row,
      x0: 0,
      y: yCenter,
      w: widthPx,
      t: 0,
      life: duration,
    });
  }

  function spawnBeamCol(col, xCenter, heightPx, duration=0.18){
    JUICE.beams.push({
      kind: 'col',
      col,
      x: xCenter,
      y0: 0,
      h: heightPx,
      t: 0,
      life: duration,
    });
  }

  function juiceUpdate(dt){
    // particles
    for (let i=JUICE.particles.length-1; i>=0; i--){
      const p = JUICE.particles[i];
      p.t += dt;
      if (p.t >= p.life){
        JUICE.particles.splice(i,1);
        continue;
      }
      const k = 1 - (p.t / p.life);
      // mild gravity + damping
      p.vx *= Math.pow(0.001, dt); // strong damping but dt-safe
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.size = Math.max(0.5, p.size * (0.985 + 0.02*k));
    }

    // beams
    for (let i=JUICE.beams.length-1; i>=0; i--){
      const b = JUICE.beams[i];
      b.t += dt;
      if (b.t >= b.life) JUICE.beams.splice(i,1);
    }

    // shockwaves
    for (let i=JUICE.shockwaves.length-1; i>=0; i--){
      const s = JUICE.shockwaves[i];
      s.t += dt;
      if (s.t >= s.life) JUICE.shockwaves.splice(i,1);
    }

    // shake
    if (JUICE.shakeT > 0){
      JUICE.shakeT -= dt;
      JUICE.shakeAmp *= Math.pow(0.001, dt);
      if (JUICE.shakeT <= 0){
        JUICE.shakeT = 0;
        JUICE.shakeAmp = 0;
      }
    }
  }

  function easeOutCubic(t){ return 1 - Math.pow(1 - t, 3); }
  function easeOutBack(t){
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function juiceDraw(ctx){
    // BEAMS (screen-space additive)
    if (JUICE.beams.length){
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const b of JUICE.beams){
        const t = Math.min(1, b.t / b.life);
        const a = (1 - t) * 0.75;
        const w = (1 - t) * 26 + 12; // thick → thin
        const blur = (1 - t) * 14 + 8;

        ctx.globalAlpha = a;
        ctx.shadowColor = 'rgba(255,248,230,0.75)';
        ctx.shadowBlur = blur;

        // bright core
        ctx.fillStyle = 'rgba(255,248,230,0.75)';
        if (b.kind === 'row'){
          ctx.fillRect(0, b.y - w*0.5, b.w, w);
          ctx.globalAlpha = a * 0.35;
          ctx.fillStyle = 'rgba(255,231,176,0.55)';
          ctx.fillRect(0, b.y - w*1.1, b.w, w*2.2);
        } else {
          ctx.fillRect(b.x - w*0.5, 0, w, b.h);
          ctx.globalAlpha = a * 0.35;
          ctx.fillStyle = 'rgba(255,231,176,0.55)';
          ctx.fillRect(b.x - w*1.1, 0, w*2.2, b.h);
        }
      }
      ctx.restore();
    }

    // SHOCKWAVES
    if (JUICE.shockwaves.length){
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const s of JUICE.shockwaves){
        const t = Math.min(1, s.t / s.life);
        const e = easeOutCubic(t);
        const r = s.r0 + (s.r1 - s.r0) * e;
        const a = (1 - t) * 0.55;

        ctx.globalAlpha = a;
        ctx.strokeStyle = 'rgba(255,248,230,0.75)';
        ctx.lineWidth = 10 * (1 - t) + 2;
        ctx.shadowColor = 'rgba(255,231,176,0.6)';
        ctx.shadowBlur = 18 * (1 - t) + 6;

        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI*2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // PARTICLES
    if (JUICE.particles.length){
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const p of JUICE.particles){
        const t = Math.min(1, p.t / p.life);
        const a = (1 - t) * 0.9;
        ctx.globalAlpha = a;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = 'rgba(255,248,230,0.85)';
        ctx.shadowColor = 'rgba(255,231,176,0.7)';
        ctx.shadowBlur = 10;
        ctx.fillRect(-p.size*0.6, -p.size*0.15, p.size*1.2, p.size*0.3);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // =========================
  // Render loop
  // =========================
  const hintSet = new Set(); // stores "r,c" for hint highlight

function renderFrame() {
  if (!ctx || !canvas) return;

  // clear
  ctx.clearRect(0, 0, canvas.width / DPR, canvas.height / DPR);

  // board-wide shake
  const shakeX = (JUICE.shakeT > 0) ? (Math.random() * 2 - 1) * JUICE.shakeAmp : 0;
  const shakeY = (JUICE.shakeT > 0) ? (Math.random() * 2 - 1) * JUICE.shakeAmp : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);

  // board panel
  drawBoardPanel();

  // tiles
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = board[r]?.[c];
      if (!cell) continue;

      // ✅ 2x2 cargo: NEVER draw the 3 part cells (covered by anchor sprite)
      if (cell.special === SPECIAL.CARGO2_PART) continue;

      const a = animMap.get(cell.id);
      const pos = cellToXY(r, c);
      const px = a ? a.x : pos.x;
      const py = a ? a.y : pos.y;
      const sc = a ? a.scale : 1;
      const al = a ? a.alpha : 1;
      const sh = a ? a.shake : 0;

      const k = `${r},${c}`;
      const isSel = selected && selected.r === r && selected.c === c;
      const isHint = hintSet.has(k);

      ctx.save();

      // per-tile shake
      if (sh !== 0) {
        const sx = (Math.random() * 2 - 1) * sh;
        const sy = (Math.random() * 2 - 1) * sh;
        ctx.translate(sx, sy);
      }

      // idle float (visual only): skip locked/blocker tiles (cargo, cargo2 parts, iced cells)
      const iced = (iceMap?.[r]?.[c] ?? 0) > 0;
      const lockedTile = (cell.special === SPECIAL.CARGO) || isCargo2(cell) || iced;

      if (!lockedTile) {
        const phase = (cell.id * 0.37) % (Math.PI * 2);
        const floatY = Math.sin(nowT * FLOAT.speed * Math.PI * 2 + phase) * FLOAT.amp;
        const floatX = Math.cos(nowT * FLOAT.speed * 0.7 * Math.PI * 2 + phase) * (FLOAT.amp * 0.35);
        ctx.translate(floatX, floatY);
      }

      // scale around tile center
      const cx = px + tilePx * 0.5;
      const cy = py + tilePx * 0.5;
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -cy);

      // ✅ Anchor draw: render ONE 2x2 sprite at the anchor cell
      if (cell.special === SPECIAL.CARGO2) {
        // span across 2 tiles + the internal gap between them
        const size2 = tilePx * 2 + gapPx;

        // slight pad so it doesn’t clip the board border/glow
        const pad = Math.max(1, Math.floor(tilePx * 0.03));
        const dx = px + pad;
        const dy = py + pad;
        const ds = size2 - pad * 2;

        ctx.save();
        ctx.globalAlpha = al;

        // use the same cargo sprite you already have (scaled up)
        const img = (SPRITES && SPRITES.cargo) ? SPRITES.cargo : null;
        if (img) ctx.drawImage(img, dx, dy, ds, ds);
        else drawCargo(px, py, size2, al);

        ctx.restore();

        // draw ice on anchor cell only (optional)
        drawIceOverlay(px, py, tilePx, iceMap[r][c], al);

        ctx.restore();
        continue; // do not draw normal gem underneath
      }

      // normal tiles
      drawGem(cell, px, py, tilePx, al, isSel, isHint);
      drawIceOverlay(px, py, tilePx, iceMap[r][c], al);

      ctx.restore();
    }
  }

  ctx.restore(); // end board shake

  // juice on top of everything
  juiceDraw(ctx);
}

    function tick(t){
      if (!lastT) lastT = t;
  const dt = clamp((t - lastT) / 1000, 0, 0.05);
  lastT = t;

  nowT = t * 0.001; // seconds

  stepAnim(dt);
  juiceUpdate(dt);
  renderFrame();

  raf = requestAnimationFrame(tick);
}

  function startRAF(){
    stopRAF();
    lastT = 0;
    raf = requestAnimationFrame(tick);
  }

  function stopRAF(){
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // =========================
  // Init
  // =========================
  async function init(opts){
    ui = opts || {};
    boardWrap = document.getElementById(ui.boardWrapId || 'boardWrap');
    toastEl = document.getElementById(ui.toastId || 'toast');
    srAnnounce = document.getElementById(ui.srId || 'srAnnounce');
    scoreEl = document.getElementById(ui.scoreId || 'myScore');
    comboEl = document.getElementById(ui.comboId || 'comboLabel');
    swapsEl = document.getElementById(ui.swapsId || 'swapsLabel');
    goalPointsEl = document.getElementById(ui.goalPointsId || 'goalPoints');
    goalCargoEl = document.getElementById(ui.goalCargoId || 'goalCargo');

    // We expect the "board" element id to now be a <canvas>.
    // If it's a div, we replace it with a canvas to keep your HTML mostly unchanged.
    const boardNode = document.getElementById(ui.boardId || 'board');
    if (!boardNode) throw new Error('Missing board element');

    if (boardNode.tagName.toLowerCase() === 'canvas'){
      canvas = boardNode;
    } else {
      // Create canvas element
      const cv = document.createElement('canvas');
      cv.id = boardNode.id;
      cv.className = 'board';  // Explicit class name for CSS
      cv.style.width = '100%';
      cv.style.height = '100%';
      cv.setAttribute('aria-label', 'Match-3 board');
      cv.setAttribute('role', 'application');
      boardNode.parentNode.replaceChild(cv, boardNode);
      canvas = cv;
    }

    ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });

    // Make canvas fill the board panel area (CSS should already size it)
    clampTileSize();
    resizeCanvasToFit();

           // Load sprites (soft-fail). Don't block game forever if something is missing.
    await loadSprites();

    // Real board bootstrap
    generateBoardNoMatches();
    spawnCargoAtTop();
    spawnCargo2AtTop();
    initIceMap();
    syncAnimTargetsFromBoard();
    setAnimInstantToTargets();

    // Input
    wireInput();


    // HUD
    setScore(0);
    setSwaps(0);
    setCombo(1);

    // resize listeners
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        clampTileSize();
        resizeCanvasToFit();
      }, 120);
    });

    startRAF();
    locked = true; // start locked; multiplayer/practice will unlock explicitly
  }

  // =========================
  // Public API (same surface)
  // =========================
    // startNewRound() and showHint() are defined later (Part 2 versions).
  // Keep only setLocked here.
  function setLocked(isLocked){
    locked = !!isLocked;
    if (locked){
      hintSet.clear();
      clearSelection();
    }
  }

  // Cargo spawn tuning (defaults)
let CARGO_SPAWN_CHANCE = 0.20;
let CARGO2_SPAWN_CHANCE = 0.10;

let cargoSpawnChance = 0.20;
let cargo2SpawnChance = 0.10;

function setCargoSpawnChances({ cargo = 0.20, cargo2 = 0.10 } = {}) {
  CARGO_SPAWN_CHANCE = Math.max(0, Math.min(1, cargo));
  CARGO2_SPAWN_CHANCE = Math.max(0, Math.min(1, cargo2));
}

function setSoundEnabled(on){
    soundOn = !!on;
    if (soundOn) ensureAudio();
  }

  function getScore(){ return score; }
  function getSwaps(){ return swaps; }
  function getCargoDelivered(){ return cargoDelivered; }

  function onScoreChange(fn){ onScore = typeof fn === 'function' ? fn : ()=>{}; }
  function onSwapsChange(fn){ onSwaps = typeof fn === 'function' ? fn : ()=>{}; }
  function onComboChange(fn){ onCombo = typeof fn === 'function' ? fn : ()=>{}; }

  function setCargoSpawnChances(opts = {}){
  const c1 = Number(opts.cargo);
  const c2 = Number(opts.cargo2);
  if (!Number.isNaN(c1)) cargoSpawnChance = Math.max(0, Math.min(1, c1));
  if (!Number.isNaN(c2)) cargo2SpawnChance = Math.max(0, Math.min(1, c2));
}
  window.ColorSwapGame = {
    init,
    startNewRound,
    setLocked,
    showHint,
    setSoundEnabled,
    getScore,
    getSwaps,
    getCargoDelivered,
    onScoreChange,
    onSwapsChange,
    onComboChange,
    setCargoSpawnChances,
    setGoals,
    clampTileSize,
};

  
  function isStriped(cell){ return cell.special === SPECIAL.STRIPED_H || cell.special === SPECIAL.STRIPED_V; }
  function isWrapped(cell){ return cell.special === SPECIAL.WRAPPED; }
  function isBomb(cell){ return cell.special === SPECIAL.BOMB; }
  function isSpecial(cell){ return isStriped(cell) || isWrapped(cell) || isBomb(cell); }

  function addRow(set, r){ for (let c=0; c<COLS; c++) set.add(`${r},${c}`); }
  function addCol(set, c){ for (let r=0; r<ROWS; r++) set.add(`${r},${c}`); }
  function add3x3(set, r, c){
    for (let rr=r-1; rr<=r+1; rr++){
      for (let cc=c-1; cc<=c+1; cc++){
        if (inBounds(rr,cc)) set.add(`${rr},${cc}`);
      }
    }
  }
  function addWholeBoard(set){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        set.add(`${r},${c}`);
      }
    }
  }
  function randomStripedSpecial(){
    return Math.random() < 0.5 ? SPECIAL.STRIPED_H : SPECIAL.STRIPED_V;
  }

  // =========================
  // Replace Part 1 placeholder with real board generator
  // =========================
  function swapInBoard(a,b){
    const t = board[a.r][a.c];
    board[a.r][a.c] = board[b.r][b.c];
    board[b.r][b.c] = t;
  }

  function generateBoardNoMatches(){
    let tries = 0;
    while (tries++ < 2500){
      const b = Array.from({length: ROWS}, ()=>Array(COLS).fill(null));
      for (let r=0; r<ROWS; r++){
        for (let c=0; c<COLS; c++){
          let col = randColor();
          let safety = 0;
          while (safety++ < 30){
            const left1 = (c>=1) ? b[r][c-1]?.color : null;
            const left2 = (c>=2) ? b[r][c-2]?.color : null;
            const up1 = (r>=1) ? b[r-1][c]?.color : null;
            const up2 = (r>=2) ? b[r-2][c]?.color : null;

            const makesRow = (left1!==null && left2!==null && left1===col && left2===col);
            const makesCol = (up1!==null && up2!==null && up1===col && up2===col);
            if (!makesRow && !makesCol) break;
            col = randColor();
          }
          b[r][c] = makeCell(col, SPECIAL.NONE);
        }
      }
      board = b;
      if (findMatches().matches.size === 0 && hasValidMove()) return;
    }

    // fallback (should be rare)
    board = Array.from({length: ROWS}, ()=>Array.from({length: COLS}, ()=>makeCell(randColor(), SPECIAL.NONE)));
  }

  function spawnCargoAtTop(){
    const c = Math.floor(Math.random() * COLS);
    board[0][c] = makeCell(0, SPECIAL.CARGO);
  }

  function findMatches(){
    const matches = new Set();
    const groups = [];

    // horizontal runs
    for (let r=0; r<ROWS; r++){
      let runStart = 0;
      for (let c=1; c<=COLS; c++){
        const prev = board[r][c-1];
        const cur = (c<COLS) ? board[r][c] : null;

        const sameColor =
          c<COLS &&
          prev && cur &&
          prev.special !== SPECIAL.CARGO && !isCargo2(prev) &&
          cur.special !== SPECIAL.CARGO && !isCargo2(cur) &&
          prev.color === cur.color;

        if (!sameColor){
          const len = c - runStart;
          if (len >= 3){
            const color = board[r][runStart].color;
            const cells = [];
            for (let k=runStart; k<c; k++){
              matches.add(`${r},${k}`);
              cells.push({r, c:k});
            }
            groups.push({cells, dir:'h', len, color});
          }
          runStart = c;
        }
      }
    }

    // vertical runs
    for (let c=0; c<COLS; c++){
      let runStart = 0;
      for (let r=1; r<=ROWS; r++){
        const prev = board[r-1][c];
        const cur = (r<ROWS) ? board[r][c] : null;

        const sameColor =
          r<ROWS &&
          prev && cur &&
          prev.special !== SPECIAL.CARGO && !isCargo2(prev) &&
          cur.special !== SPECIAL.CARGO && !isCargo2(cur) &&
          prev.color === cur.color;

        if (!sameColor){
          const len = r - runStart;
          if (len >= 3){
            const color = board[runStart][c].color;
            const cells = [];
            for (let k=runStart; k<r; k++){
              matches.add(`${k},${c}`);
              cells.push({r:k, c});
            }
            groups.push({cells, dir:'v', len, color});
          }
          runStart = r;
        }
      }
    }

    return { matches, groups };
  }

  function hasValidMove(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        const a = {r,c};
        const neigh = [{r, c:c+1},{r:r+1, c}];
        for (const b of neigh){
          if (!inBounds(b.r,b.c)) continue;

          const A = board[a.r][a.c];
          const B = board[b.r][b.c];
          if (A.special === SPECIAL.CARGO) continue;
          if (B.special === SPECIAL.CARGO) continue;

          // Candy Crush: swapping a special is always a valid “move”
          if (isBomb(A) || isBomb(B)) return true;

          swapInBoard(a,b);
          const ok = findMatches().matches.size > 0;
          swapInBoard(a,b);
          if (ok) return true;
        }
      }
    }
    return false;
  }

  function findAnyValidMove(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        const a = {r,c};
        const neighbors = [{r, c:c+1},{r:r+1, c},{r, c:c-1},{r:r-1, c}];
        for (const b of neighbors){
          if (!inBounds(b.r,b.c)) continue;

          // ✅ ice is NOT swappable → never suggest these
        if ((iceMap?.[a.r]?.[a.c] ?? 0) > 0) continue;
        if ((iceMap?.[b.r]?.[b.c] ?? 0) > 0) continue;

          const A = board[a.r][a.c];
          const B = board[b.r][b.c];
          if (!A || !B) continue;

          if (A.special === SPECIAL.CARGO || isCargo2(A)) continue;
          if (B.special === SPECIAL.CARGO || isCargo2(B)) continue;

          if (isBomb(A) || isBomb(B)) return [a,b];

          swapInBoard(a,b);
          const ok = findMatches().matches.size > 0;
          swapInBoard(a,b);
          if (ok) return [a,b];
        }
      }
    }
    return null;
  }

  // Special creation placement: ALWAYS prefer the destination tile (swapB = dragged-to)
// Ice rule: cannot create a special on an iced cell; try another cell in the same match, else skip.
function pickSpecialFromGroups(groups, swapA, swapB){
  const keyA = `${swapA.r},${swapA.c}`;
  const keyB = `${swapB.r},${swapB.c}`;

  const seen = new Map(); // key -> {h,v}
  for (const g of groups){
    for (const p of g.cells){
      const k = `${p.r},${p.c}`;
      const cur = seen.get(k) || {h:false,v:false};
      if (g.dir==='h') cur.h = true;
      if (g.dir==='v') cur.v = true;
      seen.set(k, cur);
    }
  }

  const isIced = (r,c) => ((iceMap?.[r]?.[c] ?? 0) > 0);

  // Helper: choose placement key with strict preference:
  // 1) swapB if eligible
  // 2) swapA if eligible
  // 3) first eligible from candidates
  // Ice blocks special creation.
  function choosePlacementKey(candidateKeys){
    // 1) prefer swapB
    if (candidateKeys.includes(keyB)){
      const [rb,cb] = keyB.split(',').map(Number);
      if (!isIced(rb,cb)) return keyB;
    }
    // 2) then swapA
    if (candidateKeys.includes(keyA)){
      const [ra,ca] = keyA.split(',').map(Number);
      if (!isIced(ra,ca)) return keyA;
    }
    // 3) then any non-iced candidate
    for (const k of candidateKeys){
      const [r,c] = k.split(',').map(Number);
      if (!isIced(r,c)) return k;
    }
    return null;
  }

  // T/L overlap -> wrapped
  const overlaps = [];
  for (const [k,v] of seen.entries()){
    if (v.h && v.v) overlaps.push(k);
  }
  if (overlaps.length){
    const placeKey = choosePlacementKey(overlaps);
    if (!placeKey) return null; // all overlap cells iced -> no special
    const [r,c] = placeKey.split(',').map(Number);
    return {r,c,special:SPECIAL.WRAPPED};
  }

  // 5+ -> bomb
  const five = groups.find(g=>g.len>=5);
  if (five){
    const candidateKeys = five.cells.map(p => `${p.r},${p.c}`);
    const placeKey = choosePlacementKey(candidateKeys);
    if (!placeKey) return null; // entire 5-group iced -> no special
    const [r,c] = placeKey.split(',').map(Number);
    return {r,c,special:SPECIAL.BOMB};
  }

  // 4 -> striped (directional)
  const four = groups.find(g=>g.len===4);
  if (four){
    const candidateKeys = four.cells.map(p => `${p.r},${p.c}`);
    const placeKey = choosePlacementKey(candidateKeys);
    if (!placeKey) return null; // entire 4-group iced -> no special
    const [r,c] = placeKey.split(',').map(Number);
    return {r,c,special: (four.dir==='h' ? SPECIAL.STRIPED_H : SPECIAL.STRIPED_V)};
  }

  return null;
}

  // =========================
  // Candy Crush special swaps
  // =========================
    // =========================
  // Candy Crush special swaps (swap-time resolution)
  // Option B: only bombs can be swapped without a match;
  // special+special combos ALWAYS resolve here.
  // =========================
  function buildSpecialSwapClear(a, b){
    const A = board[a.r][a.c];
    const B = board[b.r][b.c];
    if (!A || !B) return null;
    if (A.special === SPECIAL.CARGO || B.special === SPECIAL.CARGO) return null;

    // Only handle when BOTH are specials (combo swap)
    if (!(isSpecial(A) && isSpecial(B))) return null;

    // Center effects on the dragged-to tile (b) for consistency
    const center = b;

    const clear = new Set();

    const aH = A.special === SPECIAL.STRIPED_H;
    const aV = A.special === SPECIAL.STRIPED_V;
    const bH = B.special === SPECIAL.STRIPED_H;
    const bV = B.special === SPECIAL.STRIPED_V;

    const aStriped = isStriped(A);
    const bStriped = isStriped(B);
    const aWrapped = isWrapped(A);
    const bWrapped = isWrapped(B);
    const aBomb = isBomb(A);
    const bBomb = isBomb(B);

    // Bomb + Bomb: clear whole board (except cargo later)
    if (aBomb && bBomb){
      addWholeBoard(clear);
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'bomb+bomb' };
    }

    // Bomb + (Striped/Wrapped/Color)
    if (aBomb || bBomb){
      const bombPos = aBomb ? a : b;
      const otherPos = aBomb ? b : a;
      const otherCell = aBomb ? B : A;

      // Bomb + Striped: turn all of that color into striped, then trigger them
      if (isStriped(otherCell)){
        const color = otherCell.color;
        for (let r=0; r<ROWS; r++){
          for (let c=0; c<COLS; c++){
            const cell = board[r][c];
            if (!cell || cell.special === SPECIAL.CARGO) continue;
            if (cell.color === color){
              cell.special = randomStripedSpecial();
              clear.add(`${r},${c}`); // will expand in expandSpecialClear
            }
          }
        }
        clear.add(`${bombPos.r},${bombPos.c}`);
        clear.add(`${otherPos.r},${otherPos.c}`);
        return { clear, type: 'bomb+striped' };
      }

      // Bomb + Wrapped: turn all of that color into wrapped, then trigger them
      if (isWrapped(otherCell)){
        const color = otherCell.color;
        for (let r=0; r<ROWS; r++){
          for (let c=0; c<COLS; c++){
            const cell = board[r][c];
            if (!cell || cell.special === SPECIAL.CARGO) continue;
            if (cell.color === color){
              cell.special = SPECIAL.WRAPPED;
              clear.add(`${r},${c}`); // will expand in expandSpecialClear
            }
          }
        }
        clear.add(`${bombPos.r},${bombPos.c}`);
        clear.add(`${otherPos.r},${otherPos.c}`);
        return { clear, type: 'bomb+wrapped' };
      }

      // Bomb + Color: clear all tiles of that color
      {
        const color = otherCell.color;
        for (let r=0; r<ROWS; r++){
          for (let c=0; c<COLS; c++){
            const cell = board[r][c];
            if (!cell || cell.special === SPECIAL.CARGO) continue;
            if (cell.color === color) clear.add(`${r},${c}`);
          }
        }
        clear.add(`${bombPos.r},${bombPos.c}`);
        clear.add(`${otherPos.r},${otherPos.c}`);
        return { clear, type: 'bomb+color' };
      }
    }

    // Striped + Striped:
    // - H+V => cross at center
    // - H+H => 3 rows centered on center.r
    // - V+V => 3 cols centered on center.c
    if (aStriped && bStriped){
      if ((aH && bV) || (aV && bH)){
        addRow(clear, center.r);
        addCol(clear, center.c);
        clear.add(`${center.r},${center.c}`);
        clear.add(`${a.r},${a.c}`);
        clear.add(`${b.r},${b.c}`);
        return { clear, type: 'striped+striped-cross' };
      }

      if (aH && bH){
        for (let dr=-1; dr<=1; dr++){
          const rr = center.r + dr;
          if (inBounds(rr, 0)) addRow(clear, rr);
        }
        clear.add(`${a.r},${a.c}`);
        clear.add(`${b.r},${b.c}`);
        return { clear, type: 'striped+striped-3rows' };
      }

      if (aV && bV){
        for (let dc=-1; dc<=1; dc++){
          const cc = center.c + dc;
          if (inBounds(0, cc)) addCol(clear, cc);
        }
        clear.add(`${a.r},${a.c}`);
        clear.add(`${b.r},${b.c}`);
        return { clear, type: 'striped+striped-3cols' };
      }

      // safety fallback (shouldn't hit)
      addRow(clear, center.r);
      addCol(clear, center.c);
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'striped+striped-fallback' };
    }

    // Wrapped + Wrapped: big 5x5 centered on center
    if (aWrapped && bWrapped){
      for (let rr=center.r-2; rr<=center.r+2; rr++){
        for (let cc=center.c-2; cc<=center.c+2; cc++){
          if (inBounds(rr,cc)) clear.add(`${rr},${cc}`);
        }
      }
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'wrapped+wrapped' };
    }

    // Wrapped + Striped: 3 rows + 3 cols centered on center
    if ((aStriped && bWrapped) || (aWrapped && bStriped)){
      for (let dr=-1; dr<=1; dr++){
        const rr = center.r + dr;
        if (inBounds(rr,0)) addRow(clear, rr);
      }
      for (let dc=-1; dc<=1; dc++){
        const cc = center.c + dc;
        if (inBounds(0,cc)) addCol(clear, cc);
      }
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'striped+wrapped' };
    }

    return null;
  }


    function buildSingleSpecialSwapClear(a, b){
    const A = board[a.r][a.c];
    const B = board[b.r][b.c];
    if (!A || !B) return null;
    if (A.special === SPECIAL.CARGO || B.special === SPECIAL.CARGO) return null;
    if (isSpecial(A) && isSpecial(B)) return null;

    // Only Color Bomb (BOMB) activates on a direct swap without a match.
    // Striped/Wrapped must be triggered by being part of a real match clearSet
    // or by another special expansion.
    if (isBomb(A) || isBomb(B)){
      const clear = new Set();
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'single-bomb' };
    }

    return null;
  }


  // =========================
  // Special expansion on clear (wrapped double blast)
  // =========================
   function expandSpecialClear(clearSet){
    let changed = true;
    const wrappedBlasts = [];

    // helper to convert board cell (r,c) to canvas center
    const centerOf = (r, c) => ({
      x: padPx + c * (tilePx + gapPx) + tilePx * 0.5,
      y: padPx + r * (tilePx + gapPx) + tilePx * 0.5
    });

    while (changed){
      changed = false;
      const keys = Array.from(clearSet);

      for (const key of keys){
        const [r,c] = key.split(',').map(Number);
        const cell = board[r]?.[c];
        if (!cell) continue;
        if (cell.special === SPECIAL.CARGO || isCargo2(cell)) continue;


        if (cell.special === SPECIAL.STRIPED_H){
          // Clear logic
          addRow(clearSet, r);

          // JUICE: row beam + small shake
          const yCenter = padPx + r * (tilePx + gapPx) + tilePx * 0.5;
          spawnBeamRow(r, yCenter, boardPx, 0.18);
          addShake(7, 0.10);

          cell.special = SPECIAL.NONE;
          changed = true;

        } else if (cell.special === SPECIAL.STRIPED_V){
          // Clear logic
          addCol(clearSet, c);

          // JUICE: col beam + small shake
          const xCenter = padPx + c * (tilePx + gapPx) + tilePx * 0.5;
          spawnBeamCol(c, xCenter, boardPx, 0.18);
          addShake(7, 0.10);

          cell.special = SPECIAL.NONE;
          changed = true;

        } else if (cell.special === SPECIAL.WRAPPED){
          // Clear logic (first blast)
          add3x3(clearSet, r, c);
          wrappedBlasts.push({r,c});
          cell.special = SPECIAL.NONE;
          changed = true;

          // JUICE: shockwave + burst + bigger shake
          const p = centerOf(r,c);
          spawnPopRing(p.x, p.y, tilePx * 0.18, tilePx * 1.05, 0.22);
          spawnPopRing(p.x, p.y, tilePx * 0.35, tilePx * 1.35, 0.28);
          spawnSparkBurst(p.x, p.y, 22, 1.25);
          addShake(10, 0.12);

        } else if (cell.special === SPECIAL.BOMB){
          // Clear logic: remove all of a target color
          const target = cell.color;
          const p = centerOf(r,c);

          // JUICE: bomb flare (spark + ring, subtle shake)
          spawnSparkBurst(p.x, p.y, 26, 1.35);
          spawnPopRing(p.x, p.y, tilePx * 0.20, tilePx * 1.55, 0.28);
          addShake(10, 0.14);

          for (let rr=0; rr<ROWS; rr++){
            for (let cc=0; cc<COLS; cc++){
              const other = board[rr][cc];
              if (other && other.special !== SPECIAL.CARGO && other.color === target){
                clearSet.add(`${rr},${cc}`);
              }
            }
          }
          cell.special = SPECIAL.NONE;
          changed = true;
        }
      }
    }

    // second wrapped blast (no special tile anymore, but we can juice it again)
    for (const w of wrappedBlasts){
      add3x3(clearSet, w.r, w.c);

      // JUICE: second shockwave (slightly smaller)
      const p = {
        x: padPx + w.c * (tilePx + gapPx) + tilePx * 0.5,
        y: padPx + w.r * (tilePx + gapPx) + tilePx * 0.5
      };
      spawnPopRing(p.x, p.y, tilePx * 0.12, tilePx * 1.10, 0.22);
      spawnSparkBurst(p.x, p.y, 14, 1.05);
      addShake(6, 0.10);
    }
  }

  // =========================
  // Canvas-friendly animation helpers
  // =========================
  function setAnimInstantToTargets(){
    // Snap all anim positions to their current targets (useful for resets)
    syncAnimTargetsFromBoard();
    for (const cell of iterCells()){
      const a = animMap.get(cell.id);
      if (!a) continue;
      a.x = a.tx; a.y = a.ty;
      a.scale = a.tScale = 1;
      a.alpha = a.tAlpha = 1;
      a.shake = a.tShake = 0;
    }
  }

  function* iterCells(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        const cell = board[r]?.[c];
        if (cell) yield cell;
      }
    }
  }

  async function animateSwapCanvas(a, b){
    // Tween tiles by swapping their target positions briefly, then snap via board sync.
    const A = board[a.r][a.c];
    const B = board[b.r][b.c];
    if (!A || !B) return;

    ensureAnimForCell(A, a.r, a.c);
    ensureAnimForCell(B, b.r, b.c);

    const animA = animMap.get(A.id);
    const animB = animMap.get(B.id);

    // swap targets pre-swap for animation feel
    const posA = cellToXY(a.r, a.c);
    const posB = cellToXY(b.r, b.c);

    animA.tx = posB.x; animA.ty = posB.y;
    animB.tx = posA.x; animB.ty = posA.y;

    await sleep(SWAP_MS);
  }

  function dropTiles(){
  const movedIds = [];

  for (let c=0; c<COLS; c++){
    let write = ROWS - 1;

    for (let r=ROWS-1; r>=0; r--){
      const cell = board[r][c];

      // ✅ ICE rejects gravity: iced cells behave like solid blockers
      if ((iceMap?.[r]?.[c] ?? 0) > 0) {
        write = r - 1;
        continue;
      }

      // existing: 2x2 cargo blocks
      if (cell && isCargo2(cell)){
        write = r - 1;
        continue;
      }

      // existing: 1x1 cargo blocks normal drop (keeps your current model)
      if (cell && cell.special === SPECIAL.CARGO){
        write = r - 1;
        continue;
      }

      if (cell !== null){
        if (write !== r){
          while (write >= 0){
            const wcell = board[write][c];

            // ✅ also skip iced destinations
            if ((iceMap?.[write]?.[c] ?? 0) > 0) { write--; continue; }

            if (wcell && isCargo2(wcell)) { write--; continue; }
            if (wcell && wcell.special === SPECIAL.CARGO) { write--; continue; }
            break;
          }

          if (write >= 0 && write !== r){
            board[write][c] = cell;
            board[r][c] = null;
            movedIds.push(cell.id);
          }
        }
        write--;
      }
    }
  }

  return movedIds;
}


  function refillTiles(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        if (board[r][c] === null){
          board[r][c] = makeCell(randColor(), SPECIAL.NONE);
          // spawn new tiles slightly above their target (nice drop-in)
          ensureAnimForCell(board[r][c], r, c);
          const a = animMap.get(board[r][c].id);
          if (a){
            a.y = a.ty - (tilePx + gapPx) * 2.2;
            a.x = a.tx;
          }
        }
      }
    }
  }

  async function animateDropCanvas(){
    // Just wait while the smoothing brings tiles to targets
    syncAnimTargetsFromBoard();
    await sleep(DROP_MS);
  }

      async function animateClearCanvas(keys){
    // Pop: scale up slightly then fade/shrink
    const t0 = performance.now();

    // JUICE per cleared tile (center burst)
    for (const key of keys){
      const [r,c] = key.split(',').map(Number);
      const cell = board[r]?.[c];
      if (!cell) continue;
      if (cell.special === SPECIAL.CARGO || isCargo2(cell)) continue;


      ensureAnimForCell(cell, r, c);
      const a = animMap.get(cell.id);
      if (!a) continue;

      const px = a.x + tilePx * 0.5;
      const py = a.y + tilePx * 0.5;
      spawnSparkBurst(px, py, 12, 1);
      spawnPopRing(px, py, tilePx*0.12, tilePx*0.55, 0.16);

      a.tScale = 1.12;
      a.tAlpha = 0.0;
      a.tShake = Math.max(a.tShake, 1.2);
    }

    // small delay then shrink
    await sleep(Math.floor(CLEAR_MS * 0.45));
    for (const key of keys){
      const [r,c] = key.split(',').map(Number);
      const cell = board[r]?.[c];
      if (!cell) continue;
      if (cell.special === SPECIAL.CARGO || isCargo2(cell)) continue;

      const a = animMap.get(cell.id);
      if (!a) continue;
      a.tScale = 0.55;
    }

    // optional: bigger clear -> little screen shake
    if (keys.size >= 7){
      addShake(6 + keys.size * 0.2, 0.12);
    }

    // finish
    const elapsed = performance.now() - t0;
    const remain = Math.max(0, CLEAR_MS - elapsed);
    await sleep(remain);
  }

  // =========================
  // Clearing / scoring / cascades (logic stays the same)
  // =========================
  async function clearMatches(clearSet){
  if (clearSet.size === 0) return 0;

  expandSpecialClear(clearSet);

  // Split into:
  // - crackOnly: iced cells that will NOT clear the tile this hit
  // - realClear: cells that will actually be removed from the board
  const crackOnly = new Set();
  const realClear = new Set();

  for (const key of clearSet){
    const [r,c] = key.split(',').map(Number);
    const cell = board[r]?.[c];
    if (!cell) continue;
    if (cell.special === SPECIAL.CARGO || isCargo2(cell)) continue;

    const iceLvl = (iceMap?.[r]?.[c] ?? 0);

    // If iced:
    // - lvl >= 2 => this hit only cracks ice, tile stays
    // - lvl === 1 => this hit breaks last layer, tile may clear
    if (iceLvl > 0){
      if (iceLvl === 1) realClear.add(key);
      else crackOnly.add(key);
    } else {
      realClear.add(key);
    }
  }

  // Animate ONLY tiles that actually clear
  if (realClear.size > 0){
    await animateClearCanvas(realClear);
  } else {
    // Still allow crack feedback even if nothing clears
    // (no animation)
  }

  // Score ONLY from real clears
  const cleared = realClear.size;
  if (cleared > 0){
    const base = cleared * BASE_POINTS_PER_TILE;
    const points = Math.round(base * comboMult);
    setScore(score + points);
    sScore();
    toast(`+${points}`);
  }

  // Crack-only cells: damage ice + feedback, but KEEP the tile visible
  for (const key of crackOnly){
    const [r,c] = key.split(',').map(Number);

    if (damageIceAt(r, c)){
      const cx = padPx + c*(tilePx+gapPx) + tilePx*0.5;
      const cy = padPx + r*(tilePx+gapPx) + tilePx*0.5;
      spawnSparkBurst(cx, cy, 8, 0.7);
      spawnPopRing(cx, cy, tilePx*0.1, tilePx*0.4, 0.15);
      beep(620, 0.04, 'sine', 0.03);
    }

    // Ensure the underlying tile doesn't remain faded from any prior anim state
    const cell = board[r]?.[c];
    if (cell){
      const a = animMap.get(cell.id);
      if (a){
        a.alpha = 1;
        a.scale = 1;
        a.shake = 0;
      }
    }
  }

  // Real clears: if iced, break last layer first, then remove tile
  for (const key of realClear){
    const [r,c] = key.split(',').map(Number);
    const cell = board[r]?.[c];
    if (!cell) continue;
    if (cell.special === SPECIAL.CARGO || isCargo2(cell)) continue;

    // If this cell had ice, this hit breaks the final layer
    if ((iceMap?.[r]?.[c] ?? 0) > 0){
      if (damageIceAt(r, c)){
        const cx = padPx + c*(tilePx+gapPx) + tilePx*0.5;
        const cy = padPx + r*(tilePx+gapPx) + tilePx*0.5;
        spawnSparkBurst(cx, cy, 10, 0.9);
        spawnPopRing(cx, cy, tilePx*0.12, tilePx*0.48, 0.18);
        beep(680, 0.05, 'sine', 0.035);
      }
    }

    animMap.delete(cell.id);
    board[r][c] = null;
  }

  return cleared;
}

  function checkCargoBottom(){
  for (let c=0; c<COLS; c++){
    const cell = board[ROWS-1][c];
    if (cell && cell.special === SPECIAL.CARGO){
      cargoDelivered++;

      const bonus = Math.round(CARGO_BONUS * comboMult);
      setScore(score + bonus);
      toast(`Cargo delivered! +${bonus}`);
      beep(780, 0.06, 'triangle', 0.05);

      animMap.delete(cell.id);
      board[ROWS-1][c] = null;
      
      updateHUD(); // Update HUD after all changes
      checkGoalsAndCelebrate(); // Check if goals met
      
      return true;
    }
  }
  return false;
}


  async function resolveBoard(swapA=null, swapB=null){
    cascadeCount = 0;
    setCombo(1);

    for (let loop=0; loop<40; loop++){
      const { matches, groups } = findMatches();
      if (matches.size === 0) break;

      cascadeCount++;
      setCombo(1 + (cascadeCount - 1) * COMBO_BONUS_STEP);

      // Create special only on first cascade after player swap
      if (cascadeCount === 1 && swapA && swapB){
        const placement = pickSpecialFromGroups(groups, swapA, swapB);
        if (placement){
          const k = `${placement.r},${placement.c}`;
          const cell = board[placement.r][placement.c];
          if (matches.has(k) && cell && cell.special !== SPECIAL.CARGO){
            matches.delete(k);
            cell.special = placement.special;

            toast(
              placement.special === SPECIAL.BOMB ? 'Prism Core!' :
              placement.special === SPECIAL.WRAPPED ? 'Wrapped!' :
              placement.special === SPECIAL.STRIPED_H ? 'Striped Row!' :
              'Striped Col!'
            );
            beep(740, 0.05, 'triangle', 0.045);
          }
        }
      }

      await clearMatches(matches);

      dropTiles();            // normal gems fall
settleCargoGravity();  // 1x1 cargo falls into empty space
settleCargo2Gravity(); // 2x2 cargo settles as an entity
dropTiles();            // gems fall again after cargo moves
refillTiles();     // 2x2 cargo gravity
      syncAnimTargetsFromBoard();
      await animateDropCanvas();
      
      let delivered1 = checkCargoBottom();
      let delivered2 = resolveCargo2Delivered();

      if (delivered1 || delivered2){
        dropTiles();            // normal gems fall
settleCargoGravity();  // 1x1 cargo falls into empty space
settleCargo2Gravity(); // 2x2 cargo settles as an entity
dropTiles();            // gems fall again after cargo moves
refillTiles();     // 2x2 cargo gravity
        syncAnimTargetsFromBoard();
        await animateDropCanvas();
        
        // Chance to spawn new cargo after delivery
        if (Math.random() < CARGO_SPAWN_CHANCE) spawnCargoAtTop();
        if (Math.random() < CARGO2_SPAWN_CHANCE) spawnCargo2AtTop();
      }

      await sleep(CASCADE_PAUSE_MS);
    }

    // reshuffle if stuck
    if (!hasValidMove()){
      animMap.clear();
      generateBoardNoMatches();
      spawnCargoAtTop();
      spawnCargo2AtTop();
      initIceMap();
      syncAnimTargetsFromBoard();
      setAnimInstantToTargets();
      toast('Board refreshed!');
    }

    setCombo(1);
  }

  // =========================
  // IMPORTANT: Update Part 1 startNewRound to use real generator
  // Replace the body of startNewRound() in Part 1 with this:
  // =========================

  function startNewRound(){
    hintSet.clear();
    clearSelection();
    busy = false;
    locked = false;

    setScore(0);
    setSwaps(0);
    setCombo(1);

    cargoDelivered = 0;
    goalsMet = false;
    updateHUD();

    animMap.clear();
    generateBoardNoMatches();
    spawnCargoAtTop();
    spawnCargo2AtTop();
    initIceMap();
    
    // Let cargo settle to proper positions before game starts
    settleCargoGravity();
    settleCargo2Gravity();
    
    syncAnimTargetsFromBoard();
    setAnimInstantToTargets();
  }

  /*
  // =========================
  // IMPORTANT: Update Part 1 showHint to use real hint logic
  // Replace showHint() in Part 1 with this:
  // =========================
  */
  function showHint(){
    if (busy || locked) return;
hintSet.clear();
const pair = findAnyValidMove();
if (!pair){
  toast('No moves. Refreshing…');
  animMap.clear();
  generateBoardNoMatches();
  spawnCargoAtTop();
  spawnCargo2AtTop();
  initIceMap();
  syncAnimTargetsFromBoard();
  setAnimInstantToTargets();
  return;
}
const [a,b] = pair;
hintSet.add(`${a.r},${a.c}`);
hintSet.add(`${b.r},${b.c}`);
toast('Hint highlighted!');
beep(740, 0.05, 'triangle', 0.04);
setTimeout(()=>hintSet.clear(), 1000);

  }


  // =========================
  // Drag / tap interaction (pointer events on canvas)
  // =========================
  const drag = {
    active: false,
    pointerId: null,
    startCell: null,
    startX: 0,
    startY: 0,
  };

  function clearHints(){
    hintSet.clear();
  }

  function onPointerDown(e){
    e.preventDefault();
    if (busy || locked) return;

    if (soundOn) ensureAudio();

    const cell = getCellFromPoint(e.clientX, e.clientY);
    if (!cell) return;

    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.startCell = cell;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    canvas.setPointerCapture(e.pointerId);

    // tap-select behavior
    if (!selected){
      selected = cell;
    } else {
      if (selected.r === cell.r && selected.c === cell.c){
        selected = null;
      } else if (isAdjacent(selected, cell)){
        const a = selected;  // dragged-from
        const b = cell;      // dragged-to
        selected = null;
        clearHints();
        sClick();
        trySwap(a, b);
        return;
      } else {
        selected = cell;
      }
    }

    clearHints();
    sClick();
  }

  function onPointerMove(e){
    if (!drag.active || busy || locked) return;
    if (e.pointerId !== drag.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    const threshold = tilePx * 0.35;
    if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) return;

    let dir;
    if (Math.abs(dx) > Math.abs(dy)){
      dir = dx > 0 ? {dr:0, dc:1} : {dr:0, dc:-1};
    } else {
      dir = dy > 0 ? {dr:1, dc:0} : {dr:-1, dc:0};
    }

    const a = drag.startCell; // dragged from
    const b = { r: a.r + dir.dr, c: a.c + dir.dc }; // dragged to
    if (!inBounds(b.r, b.c)) return;

    drag.active = false;
    drag.pointerId = null;

    selected = null;
    clearHints();
    sClick();
    trySwap(a, b);
  }

  function onPointerUp(e){
    if (!drag.active) return;
    if (e.pointerId !== drag.pointerId) return;
    drag.active = false;
    drag.pointerId = null;
  }

  // =========================
  // Swap execution (Candy Crush rules)
  // =========================
  async function trySwap(a, b){
  if (busy || locked) return;
  if (!isAdjacent(a,b)) return;

  // ❌ disallow swapping iced tiles (ice rejects swap)
  if ((iceMap?.[a.r]?.[a.c] ?? 0) > 0) {
    sBad(); toast('Frozen! Break the ice first.');
    return;
  }
  if ((iceMap?.[b.r]?.[b.c] ?? 0) > 0) {
    sBad(); toast('Frozen! Break the ice first.');
    return;
  }

  // ❌ disallow swapping cargo directly
  if (board[a.r][a.c].special === SPECIAL.CARGO || isCargo2(board[a.r][a.c])) return;
  if (board[b.r][b.c].special === SPECIAL.CARGO || isCargo2(board[b.r][b.c])) return;

  busy = true;

  // Animate swap visually BEFORE we commit logic (feels better)
  await animateSwapCanvas(a, b);

  // Commit swap in board state
  swapInBoard(a, b);

  // After swap, resync targets so tiles “land” in their new cells
  syncAnimTargetsFromBoard();

  // 1) Special + Special combos resolve immediately
  const specialCombo = buildSpecialSwapClear(a, b);
  if (specialCombo){
    setSwaps(swaps + 1);
    clearSelection();

    cascadeCount = 0;
    setCombo(1);
    cascadeCount++;
    setCombo(1 + (cascadeCount - 1) * COMBO_BONUS_STEP);

    await clearMatches(specialCombo.clear);

    dropTiles();
    settleCargoGravity();
    settleCargo2Gravity();
    dropTiles();
    refillTiles();

    syncAnimTargetsFromBoard();
    await animateDropCanvas();

    const delivered1 = checkCargoBottom();
    const delivered2 = resolveCargo2Delivered();

    if (delivered1 || delivered2){
      dropTiles();
      settleCargoGravity();
      settleCargo2Gravity();
      dropTiles();
      refillTiles();

      syncAnimTargetsFromBoard();
      await animateDropCanvas();
    }

    await resolveBoard(null, null);

    busy = false;
    return;
  }

  // 2) Single special activation swap (striped/wrapped/bomb with normal)
  const singleSpecial = buildSingleSpecialSwapClear(a, b);
  if (singleSpecial){
    setSwaps(swaps + 1);
    clearSelection();

    cascadeCount = 0;
    setCombo(1);
    cascadeCount++;
    setCombo(1 + (cascadeCount - 1) * COMBO_BONUS_STEP);

    await clearMatches(singleSpecial.clear);

    dropTiles();
    settleCargoGravity();
    settleCargo2Gravity();
    dropTiles();
    refillTiles();

    syncAnimTargetsFromBoard();
    await animateDropCanvas();

    const delivered1 = checkCargoBottom();
    const delivered2 = resolveCargo2Delivered();

    if (delivered1 || delivered2){
      dropTiles();
      settleCargoGravity();
      settleCargo2Gravity();
      dropTiles();
      refillTiles();

      syncAnimTargetsFromBoard();
      await animateDropCanvas();
    }

    await resolveBoard(null, null);

    busy = false;
    return;
  }

  // 3) Normal swap must create a match
  const { matches } = findMatches();
  if (matches.size === 0){
    sBad();
    toast('Swap must create a match.');

    // Swap back in logic
    await animateSwapCanvas(b, a);
    swapInBoard(a, b);

    syncAnimTargetsFromBoard();
    busy = false;
    return;
  }

  setSwaps(swaps + 1);
  clearSelection();

  // Pass swapA/swapB so special placement prefers dragged-to tile (swapB)
  await resolveBoard(a, b);

  busy = false;
}

  // Wire canvas pointer input (must be inside IIFE so it can see canvas/etc.)
  function wireInput(){
    if (!canvas) return;
    canvas.addEventListener('pointerdown', onPointerDown, { passive:false });
    canvas.addEventListener('pointermove', onPointerMove, { passive:false });
    canvas.addEventListener('pointerup', onPointerUp, { passive:true });
    canvas.addEventListener('pointercancel', onPointerUp, { passive:true });
  }

  // Patch: call wireInput once canvas exists
  // (We call it from init at the end; see Error 4 fix.)

})(); 
