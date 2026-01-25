/* game.js - Match-3 engine (touch drag + tap), specials, combos, cargo objective.
   Exposes window.ColorSwapGame for multiplayer.js to control rounds. */
(() => {
  'use strict';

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
  };

  const SWAP_MS = 130;
  const DROP_MS = 140;
  const CASCADE_PAUSE_MS = 55;

  const BASE_POINTS_PER_TILE = 10;
  const COMBO_BONUS_STEP = 0.25;     // x1, x1.25, x1.5...
  const CARGO_BONUS = 250;           // bonus points when cargo reaches bottom

  let ui = {};
  let boardEl, boardWrap;
  let toastEl, srAnnounce;
  let scoreEl, comboEl, swapsEl;

  let tiles = [];
  let board = [];
  let busy = false;
  let locked = true;

  let selected = null;
  let score = 0;
  let swaps = 0;
  let comboMult = 1;
  let cascadeCount = 0;

  let onScore = () => {};
  let onSwaps = () => {};
  let onCombo = () => {};

  // sound
  let soundOn = true;
  let audioCtx = null;

  // unique ids for debugging
  let uid = 1;

  // drag
  let drag = {
    active: false,
    pointerId: null,
    startCell: null,
    startX: 0,
    startY: 0,
  };

  const sleep = (ms) => new Promise(res => setTimeout(res, ms));
  const inBounds = (r,c)=> r>=0 && r<ROWS && c>=0 && c<COLS;
  const isAdjacent = (a,b)=> (Math.abs(a.r-b.r)+Math.abs(a.c-b.c))===1;

  // --- Candy Crush special helpers ---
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

  let toastTimer = null;
  function toast(msg){
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = msg;
    if (srAnnounce) srAnnounce.textContent = msg;
    toastEl.classList.add('show');
    toastTimer = setTimeout(()=>toastEl.classList.remove('show'), 1200);
  }

  function randColor(){ return Math.floor(Math.random() * COLORS.length); }
  function makeCell(color, special=SPECIAL.NONE){ return { color, special, id: uid++ }; }

  function hexToRgba(hex, a){
    const h = hex.replace('#','');
    const r = parseInt(h.substring(0,2),16);
    const g = parseInt(h.substring(2,4),16);
    const b = parseInt(h.substring(4,6),16);
    return `rgba(${r},${g},${b},${a})`;
  }

  function clampTileSize(){
    if (!boardWrap) return;
    const wrapRect = boardWrap.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 7;
    const pad = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--board-pad')) || 12;

    const availW = Math.max(240, wrapRect.width);
    const availH = Math.max(240, wrapRect.height);

    // board = tile*8 + gap*7 + pad*2
    const maxTileW = Math.floor((availW - (gap*7) - (pad*2)) / 8);
    const maxTileH = Math.floor((availH - (gap*7) - (pad*2)) / 8);
    const tile = Math.max(28, Math.min(52, Math.min(maxTileW, maxTileH)));

    document.documentElement.style.setProperty('--tile', tile + 'px');
  }

  function buildBoardDOM(){
    boardEl.innerHTML = '';
    tiles = Array.from({length: ROWS}, ()=>Array(COLS).fill(null));

    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        const div = document.createElement('div');
        div.className = 'tile';
        div.setAttribute('role', 'gridcell');
        div.dataset.r = String(r);
        div.dataset.c = String(c);

        const mark = document.createElement('div');
        mark.className = 'mark';
        div.appendChild(mark);

        boardEl.appendChild(div);
        tiles[r][c] = div;
      }
    }

    boardEl.addEventListener('pointerdown', onPointerDown, {passive:false});
    boardEl.addEventListener('pointermove', onPointerMove, {passive:false});
    boardEl.addEventListener('pointerup', onPointerUp, {passive:true});
    boardEl.addEventListener('pointercancel', onPointerUp, {passive:true});
  }

  function paintTile(el, cell){
    el.classList.remove('striped-h','striped-v','wrapped','bomb','cargo','selected','hint','clearing');

    if (cell.special === SPECIAL.CARGO){
      el.classList.add('cargo');
      el.style.background = `linear-gradient(180deg, #ffe46b, #ff9f2c)`;
      el.style.boxShadow = `0 14px 26px rgba(0,0,0,.45), 0 0 18px rgba(255,230,120,.22)`;
    } else {
      const col = COLORS[cell.color];
      el.style.background = `linear-gradient(180deg, ${col.b}, ${col.a})`;
      el.style.boxShadow = `0 10px 22px rgba(0,0,0,.35), 0 0 18px ${hexToRgba(col.a, 0.16)}`;
    }

    if (cell.special === SPECIAL.STRIPED_H) el.classList.add('striped-h');
    if (cell.special === SPECIAL.STRIPED_V) el.classList.add('striped-v');
    if (cell.special === SPECIAL.WRAPPED) el.classList.add('wrapped');
    if (cell.special === SPECIAL.BOMB) el.classList.add('bomb');
  }

  function render(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        paintTile(tiles[r][c], board[r][c]);
      }
    }
    if (selected){
      tiles[selected.r][selected.c].classList.add('selected');
    }
    updateHUD();
  }

  function updateHUD(){
    if (scoreEl) scoreEl.textContent = String(score);
    if (comboEl) comboEl.textContent = `x${comboMult.toFixed(2).replace(/\.00$/,'')}`;
    if (swapsEl) swapsEl.textContent = String(swaps);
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

  function generateBoardNoMatches(){
    let tries = 0;
    while (tries++ < 2000){
      const b = Array.from({length: ROWS}, ()=>Array(COLS).fill(null));
      for (let r=0; r<ROWS; r++){
        for (let c=0; c<COLS; c++){
          let col = randColor();
          let safety = 0;
          while (safety++ < 25){
            const left1 = (c>=1) ? b[r][c-1]?.color : null;
            const left2 = (c>=2) ? b[r][c-2]?.color : null;
            const up1 = (r>=1) ? b[r-1][c]?.color : null;
            const up2 = (r>=2) ? b[r-2][c]?.color : null;

            const makesRow = (left1!==null && left2!==null && left1===col && left2===col);
            const makesCol = (up1!==null && up2!==null && up1===col && up2===col);
            if (!makesRow && !makesCol) break;
            col = randColor();
          }
          b[r][c] = makeCell(col);
        }
      }
      board = b;
      if (findMatches().matches.size === 0 && hasValidMove()) return;
    }
  }

  function spawnCargoAtTop(){
    // cargo is NOT swappable; it only moves via gravity
    const c = Math.floor(Math.random() * COLS);
    board[0][c] = makeCell(0, SPECIAL.CARGO);
  }

  function findMatches(){
    const matches = new Set();
    const groups = [];

    // horizontal
    for (let r=0; r<ROWS; r++){
      let runStart = 0;
      for (let c=1; c<=COLS; c++){
        const prev = board[r][c-1];
        const cur = (c<COLS) ? board[r][c] : null;

        const sameColor =
          c<COLS &&
          prev && cur &&
          prev.special !== SPECIAL.CARGO &&
          cur.special !== SPECIAL.CARGO &&
          prev.color === cur.color;

        if (!sameColor){
          const len = c - runStart;
          if (len >= 3){
            const color = board[r][runStart].color;
            const cells = [];
            for (let k=runStart; k<c; k++){
              matches.add(`${r},${k}`);
              cells.push({r,c:k});
            }
            groups.push({cells, dir:'h', len, color});
          }
          runStart = c;
        }
      }
    }

    // vertical
    for (let c=0; c<COLS; c++){
      let runStart = 0;
      for (let r=1; r<=ROWS; r++){
        const prev = board[r-1][c];
        const cur = (r<ROWS) ? board[r][c] : null;

        const sameColor =
          r<ROWS &&
          prev && cur &&
          prev.special !== SPECIAL.CARGO &&
          cur.special !== SPECIAL.CARGO &&
          prev.color === cur.color;

        if (!sameColor){
          const len = r - runStart;
          if (len >= 3){
            const color = board[runStart][c].color;
            const cells = [];
            for (let k=runStart; k<r; k++){
              matches.add(`${k},${c}`);
              cells.push({r:k,c});
            }
            groups.push({cells, dir:'v', len, color});
          }
          runStart = r;
        }
      }
    }

    return { matches, groups };
  }

  function swapInBoard(a,b){
    const t = board[a.r][a.c];
    board[a.r][a.c] = board[b.r][b.c];
    board[b.r][b.c] = t;
  }

  function hasValidMove(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        const a = {r,c};
        const neigh = [{r, c:c+1},{r:r+1, c}];
        for (const b of neigh){
          if (!inBounds(b.r,b.c)) continue;

          // disallow swaps involving cargo
          const A = board[a.r][a.c];
          const B = board[b.r][b.c];
          if (A.special === SPECIAL.CARGO) continue;
          if (B.special === SPECIAL.CARGO) continue;

          // Candy Crush rule: swapping a special activates (valid move)
          if (isSpecial(A) || isSpecial(B)) return true;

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
          const A = board[a.r][a.c];
          const B = board[b.r][b.c];
          if (A.special === SPECIAL.CARGO) continue;
          if (B.special === SPECIAL.CARGO) continue;

          // Candy Crush rule: swapping a special activates (valid hint)
          if (isSpecial(A) || isSpecial(B)) return [a,b];

          swapInBoard(a,b);
          const ok = findMatches().matches.size > 0;
          swapInBoard(a,b);
          if (ok) return [a,b];
        }
      }
    }
    return null;
  }

  // Adjusted: special placement always lands on the tile the player "dragged to" (swapB)
  function pickSpecialFromGroups(groups, swapA, swapB){
    const keyA = `${swapA.r},${swapA.c}`;
    const keyB = `${swapB.r},${swapB.c}`; // destination of the dragged tile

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

    // T/L overlap -> wrapped (prefer keyB if it is an overlap)
    const overlaps = [];
    for (const [k,v] of seen.entries()){
      if (v.h && v.v) overlaps.push(k);
    }
    if (overlaps.length){
      const vb = seen.get(keyB);
      const va = seen.get(keyA);
      const placeKey =
        (vb?.h && vb?.v) ? keyB :
        (va?.h && va?.v) ? keyA :
        overlaps[0];
      const [r,c] = placeKey.split(',').map(Number);
      return {r,c,special:SPECIAL.WRAPPED};
    }

    // 5+ -> bomb (prefer keyB if it is in any match)
    const five = groups.find(g=>g.len>=5);
    if (five){
      const placeKey =
        (seen.has(keyB) ? keyB :
          (seen.has(keyA) ? keyA :
            `${five.cells[Math.floor(five.cells.length/2)].r},${five.cells[Math.floor(five.cells.length/2)].c}`));
      const [r,c] = placeKey.split(',').map(Number);
      return {r,c,special:SPECIAL.BOMB};
    }

    // 4 -> striped in direction (prefer keyB if it is in match)
    const four = groups.find(g=>g.len===4);
    if (four){
      const placeKey =
        (seen.has(keyB) ? keyB :
          (seen.has(keyA) ? keyA :
            `${four.cells[1].r},${four.cells[1].c}`));
      const [r,c] = placeKey.split(',').map(Number);
      return {r,c,special: (four.dir==='h' ? SPECIAL.STRIPED_H : SPECIAL.STRIPED_V)};
    }

    return null;
  }

  // Candy Crush special swap combos (resolved immediately after swap)
  function buildSpecialSwapClear(a, b){
    const A = board[a.r][a.c];
    const B = board[b.r][b.c];
    if (!A || !B) return null;

    if (A.special === SPECIAL.CARGO || B.special === SPECIAL.CARGO) return null;

    const clear = new Set();

    const aStriped = isStriped(A);
    const bStriped = isStriped(B);
    const aWrapped = isWrapped(A);
    const bWrapped = isWrapped(B);
    const aBomb = isBomb(A);
    const bBomb = isBomb(B);

    // Bomb + Bomb => clear whole board
    if (aBomb && bBomb){
      addWholeBoard(clear);
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'bomb+bomb' };
    }

    // Bomb + anything => CC rules
    if (aBomb || bBomb){
      const bombPos = aBomb ? a : b;
      const otherPos = aBomb ? b : a;
      const otherCell = aBomb ? B : A;

      // Bomb + striped => convert all of that color into striped and fire
      if (isStriped(otherCell)){
        const color = otherCell.color;
        for (let r=0; r<ROWS; r++){
          for (let c=0; c<COLS; c++){
            const cell = board[r][c];
            if (!cell || cell.special === SPECIAL.CARGO) continue;
            if (cell.color === color){
              cell.special = randomStripedSpecial();
              clear.add(`${r},${c}`);
            }
          }
        }
        clear.add(`${bombPos.r},${bombPos.c}`);
        clear.add(`${otherPos.r},${otherPos.c}`);
        return { clear, type: 'bomb+striped' };
      }

      // Bomb + wrapped => convert all of that color into wrapped and fire
      if (isWrapped(otherCell)){
        const color = otherCell.color;
        for (let r=0; r<ROWS; r++){
          for (let c=0; c<COLS; c++){
            const cell = board[r][c];
            if (!cell || cell.special === SPECIAL.CARGO) continue;
            if (cell.color === color){
              cell.special = SPECIAL.WRAPPED;
              clear.add(`${r},${c}`);
            }
          }
        }
        clear.add(`${bombPos.r},${bombPos.c}`);
        clear.add(`${otherPos.r},${otherPos.c}`);
        return { clear, type: 'bomb+wrapped' };
      }

      // Bomb + normal => clear all of that color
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

    // Striped + Striped => cross clears through both
    if (aStriped && bStriped){
      addRow(clear, a.r);
      addCol(clear, a.c);
      addRow(clear, b.r);
      addCol(clear, b.c);
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'striped+striped' };
    }

    // Wrapped + Wrapped => bigger blast (we do 5x5 around both)
    if (aWrapped && bWrapped){
      for (let rr=a.r-2; rr<=a.r+2; rr++){
        for (let cc=a.c-2; cc<=a.c+2; cc++){
          if (inBounds(rr,cc)) clear.add(`${rr},${cc}`);
        }
      }
      for (let rr=b.r-2; rr<=b.r+2; rr++){
        for (let cc=b.c-2; cc<=b.c+2; cc++){
          if (inBounds(rr,cc)) clear.add(`${rr},${cc}`);
        }
      }
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'wrapped+wrapped' };
    }

    // Striped + Wrapped => 3 rows + 3 cols centered on the wrapped (or the striped if wrapped missing)
    if ((aStriped && bWrapped) || (aWrapped && bStriped)){
      const center = bWrapped ? b : a;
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

  // Single-special activation swap (striped/wrapped/bomb swapped with normal triggers)
  function buildSingleSpecialSwapClear(a, b){
    const A = board[a.r][a.c];
    const B = board[b.r][b.c];
    if (!A || !B) return null;

    if (A.special === SPECIAL.CARGO || B.special === SPECIAL.CARGO) return null;

    // special+special handled elsewhere
    if (isSpecial(A) && isSpecial(B)) return null;

    // If one is special, firing it is always a valid swap in Candy Crush
    if (isSpecial(A) || isSpecial(B)){
      const clear = new Set();
      clear.add(`${a.r},${a.c}`);
      clear.add(`${b.r},${b.c}`);
      return { clear, type: 'single-special' };
    }

    return null;
  }

  function expandSpecialClear(clearSet){
    // If a special is being cleared, expand its effect.
    // Candy Crush-style: wrapped explodes twice.
    let changed = true;
    const wrappedBlasts = [];

    while (changed){
      changed = false;
      const keys = Array.from(clearSet);

      for (const key of keys){
        const [r,c] = key.split(',').map(Number);
        const cell = board[r]?.[c];
        if (!cell) continue;
        if (cell.special === SPECIAL.CARGO) continue;

        if (cell.special === SPECIAL.STRIPED_H){
          addRow(clearSet, r);
          cell.special = SPECIAL.NONE;
          changed = true;
        } else if (cell.special === SPECIAL.STRIPED_V){
          addCol(clearSet, c);
          cell.special = SPECIAL.NONE;
          changed = true;
        } else if (cell.special === SPECIAL.WRAPPED){
          add3x3(clearSet, r, c);
          wrappedBlasts.push({r,c});
          cell.special = SPECIAL.NONE;
          changed = true;
        } else if (cell.special === SPECIAL.BOMB){
          const target = cell.color;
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

    // second wrapped blast
    for (const w of wrappedBlasts){
      add3x3(clearSet, w.r, w.c);
    }
  }

  async function animateSwap(a,b){
    const elA = tiles[a.r][a.c];
    const elB = tiles[b.r][b.c];

    const dx = b.c - a.c;
    const dy = b.r - a.r;

    const tilePx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tile')) || 40;
    const gapPx  = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 7;
    const stepX = dx * (tilePx + gapPx);
    const stepY = dy * (tilePx + gapPx);

    elA.style.transition = `transform ${SWAP_MS}ms ease`;
    elB.style.transition = `transform ${SWAP_MS}ms ease`;
    elA.style.transform = `translate3d(${stepX}px, ${stepY}px, 0)`;
    elB.style.transform = `translate3d(${-stepX}px, ${-stepY}px, 0)`;

    await sleep(SWAP_MS);

    elA.style.transition = '';
    elB.style.transition = '';
    elA.style.transform = 'translate3d(0,0,0)';
    elB.style.transform = 'translate3d(0,0,0)';
  }

  async function animateDrop(moves){
    const tilePx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tile')) || 40;
    const gapPx  = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 7;

    for (const m of moves){
      const dest = tiles[m.toR][m.c];
      const delta = (m.fromR - m.toR) * (tilePx + gapPx);
      dest.style.transition = '';
      dest.style.transform = `translate3d(0, ${delta}px, 0)`;
    }

    boardEl.getBoundingClientRect();

    for (const m of moves){
      const dest = tiles[m.toR][m.c];
      dest.style.transition = `transform ${DROP_MS}ms ease`;
      dest.style.transform = 'translate3d(0,0,0)';
    }

    await sleep(DROP_MS);

    for (const m of moves){
      tiles[m.toR][m.c].style.transition = '';
    }
  }

  async function clearMatches(clearSet){
    if (clearSet.size === 0) return 0;

    expandSpecialClear(clearSet);

    // animate
    for (const key of clearSet){
      const [r,c] = key.split(',').map(Number);
      tiles[r][c].classList.add('clearing');
    }

    const cleared = clearSet.size;
    const base = cleared * BASE_POINTS_PER_TILE;
    const points = Math.round(base * comboMult);
    setScore(score + points);
    sScore();

    await sleep(190);

    // apply
    for (const key of clearSet){
      const [r,c] = key.split(',').map(Number);
      const cell = board[r][c];
      if (!cell) continue;

      // cargo does not clear from matches/specials
      if (cell.special === SPECIAL.CARGO) continue;

      board[r][c] = null;
    }

    toast(`+${points}`);
    return cleared;
  }

  function dropTiles(){
    const moves = [];
    for (let c=0; c<COLS; c++){
      let write = ROWS - 1;
      for (let r=ROWS-1; r>=0; r--){
        if (board[r][c] !== null){
          if (write !== r){
            board[write][c] = board[r][c];
            board[r][c] = null;
            moves.push({fromR:r, toR:write, c});
          }
          write--;
        }
      }
    }
    return moves;
  }

  function refillTiles(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        if (board[r][c] === null){
          board[r][c] = makeCell(randColor(), SPECIAL.NONE);
        }
      }
    }
  }

  function checkCargoBottom(){
    // if cargo reaches bottom row, award bonus and remove it
    for (let c=0; c<COLS; c++){
      const cell = board[ROWS-1][c];
      if (cell && cell.special === SPECIAL.CARGO){
        const bonus = Math.round(CARGO_BONUS * comboMult);
        setScore(score + bonus);
        toast(`Cargo delivered! +${bonus}`);
        beep(780, 0.06, 'triangle', 0.05);
        board[ROWS-1][c] = null;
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

      // create special only on first cascade after player swap
      if (cascadeCount === 1 && swapA && swapB){
        const placement = pickSpecialFromGroups(groups, swapA, swapB);
        if (placement){
          const k = `${placement.r},${placement.c}`;
          if (matches.has(k) && board[placement.r][placement.c].special !== SPECIAL.CARGO){
            matches.delete(k);
            board[placement.r][placement.c].special = placement.special;

            toast(
              placement.special === SPECIAL.BOMB ? 'Color Bomb!' :
              placement.special === SPECIAL.WRAPPED ? 'Wrapped!' :
              placement.special === SPECIAL.STRIPED_H ? 'Striped Row!' :
              'Striped Col!'
            );
            beep(740, 0.05, 'triangle', 0.045);
          }
        }
      }

      await clearMatches(matches);

      const moves = dropTiles();
      refillTiles();
      render();
      await animateDrop(moves);

      if (checkCargoBottom()){
        const moves2 = dropTiles();
        refillTiles();
        render();
        await animateDrop(moves2);
      }

      await sleep(CASCADE_PAUSE_MS);
    }

    // if stuck, reshuffle board (keep score)
    if (!hasValidMove()){
      generateBoardNoMatches();
      render();
      toast('Board refreshed!');
    }

    setCombo(1);
  }

  async function trySwap(a,b){
    if (busy || locked) return;
    if (!isAdjacent(a,b)) return;

    // disallow swapping cargo directly
    if (board[a.r][a.c].special === SPECIAL.CARGO) return;
    if (board[b.r][b.c].special === SPECIAL.CARGO) return;

    busy = true;
    sClick();

    await animateSwap(a,b);
    swapInBoard(a,b);

    // Candy Crush: special+special swaps resolve immediately even if no normal match
    const specialCombo = buildSpecialSwapClear(a,b);
    if (specialCombo){
      setSwaps(swaps + 1);
      clearSelection();
      render();

      cascadeCount = 0;
      setCombo(1);
      cascadeCount++;
      setCombo(1 + (cascadeCount - 1) * COMBO_BONUS_STEP);

      await clearMatches(specialCombo.clear);

      const moves = dropTiles();
      refillTiles();
      render();
      await animateDrop(moves);

      if (checkCargoBottom()){
        const moves2 = dropTiles();
        refillTiles();
        render();
        await animateDrop(moves2);
      }

      await resolveBoard(null, null);

      busy = false;
      return;
    }

    // Candy Crush: swapping a single special activates it (even if not creating a 3-match)
    const singleSpecial = buildSingleSpecialSwapClear(a,b);
    if (singleSpecial){
      setSwaps(swaps + 1);
      clearSelection();
      render();

      cascadeCount = 0;
      setCombo(1);
      cascadeCount++;
      setCombo(1 + (cascadeCount - 1) * COMBO_BONUS_STEP);

      await clearMatches(singleSpecial.clear);

      const moves = dropTiles();
      refillTiles();
      render();
      await animateDrop(moves);

      if (checkCargoBottom()){
        const moves2 = dropTiles();
        refillTiles();
        render();
        await animateDrop(moves2);
      }

      await resolveBoard(null, null);

      busy = false;
      return;
    }

    // Otherwise: swap must create a match
    const { matches } = findMatches();
    if (matches.size === 0){
      sBad();
      toast('Swap must create a match.');
      swapInBoard(a,b);
      await animateSwap(a,b);
      busy = false;
      return;
    }

    setSwaps(swaps + 1);
    clearSelection();
    render();

    await resolveBoard(a,b);

    busy = false;
  }

  function getCellFromPoint(clientX, clientY){
    const rect = boardEl.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const tile = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tile')) || 40;
    const gap  = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 7;
    const pad  = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--board-pad')) || 12;

    const innerX = x - pad;
    const innerY = y - pad;
    if (innerX < 0 || innerY < 0) return null;

    const step = tile + gap;
    const c = Math.floor(innerX / step);
    const r = Math.floor(innerY / step);

    const withinX = (innerX % step) <= tile;
    const withinY = (innerY % step) <= tile;

    if (!withinX || !withinY) return null;
    if (!inBounds(r,c)) return null;
    return {r,c};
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
    boardEl.setPointerCapture(e.pointerId);

    // tap-select flow
    if (!selected){
      selected = cell;
    } else {
      if (selected.r === cell.r && selected.c === cell.c){
        selected = null;
      } else if (isAdjacent(selected, cell)){
        const a = selected;   // "dragged from"
        const b = cell;       // "dragged to"
        selected = null;
        render();
        trySwap(a, b);
        return;
      } else {
        selected = cell;
      }
    }
    render();
    sClick();
  }

  function onPointerMove(e){
    if (!drag.active || busy || locked) return;
    if (e.pointerId !== drag.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const tile = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tile')) || 40;
    const threshold = tile * 0.35;

    if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) return;

    let dir;
    if (Math.abs(dx) > Math.abs(dy)){
      dir = dx > 0 ? {dr:0, dc:1} : {dr:0, dc:-1};
    } else {
      dir = dy > 0 ? {dr:1, dc:0} : {dr:-1, dc:0};
    }

    const a = drag.startCell; // "dragged from"
    const b = { r: a.r + dir.dr, c: a.c + dir.dc }; // "dragged to"
    if (!inBounds(b.r,b.c)) return;

    drag.active = false;
    drag.pointerId = null;

    selected = null;
    render();
    trySwap(a,b);
  }

  function onPointerUp(e){
    if (!drag.active) return;
    if (e.pointerId !== drag.pointerId) return;
    drag.active = false;
    drag.pointerId = null;
  }

  function clearHints(){
    for (let r=0; r<ROWS; r++){
      for (let c=0; c<COLS; c++){
        tiles[r][c].classList.remove('hint');
      }
    }
  }

  function showHint(){
    if (busy || locked) return;
    clearHints();
    const pair = findAnyValidMove();
    if (!pair){
      toast('No moves. Refreshing…');
      generateBoardNoMatches();
      render();
      return;
    }
    const [a,b] = pair;
    tiles[a.r][a.c].classList.add('hint');
    tiles[b.r][b.c].classList.add('hint');
    toast('Hint highlighted!');
    beep(740, 0.05, 'triangle', 0.04);
    setTimeout(clearHints, 1000);
  }

  function init(opts){
    ui = opts || {};
    boardEl = document.getElementById(ui.boardId || 'board');
    boardWrap = document.getElementById(ui.boardWrapId || 'boardWrap');
    toastEl = document.getElementById(ui.toastId || 'toast');
    srAnnounce = document.getElementById(ui.srId || 'srAnnounce');

    scoreEl = document.getElementById(ui.scoreId || 'myScore');
    comboEl = document.getElementById(ui.comboId || 'comboLabel');
    swapsEl = document.getElementById(ui.swapsId || 'swapsLabel');

    clampTileSize();
    buildBoardDOM();

    // start with a board but locked until round
    generateBoardNoMatches();
    spawnCargoAtTop();
    render();
    locked = true;

    // resize
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { clampTileSize(); }, 120);
    });
  }

  function startNewRound(){
    clearHints();
    clearSelection();
    busy = false;
    locked = false;

    setScore(0);
    setSwaps(0);
    setCombo(1);

    generateBoardNoMatches();
    spawnCargoAtTop();
    render();
  }

  function setLocked(isLocked){
    locked = !!isLocked;
    if (locked){
      clearSelection();
      clearHints();
      render();
    }
  }

  function setSoundEnabled(on){
    soundOn = !!on;
    if (soundOn) ensureAudio();
  }

  function getScore(){ return score; }
  function getSwaps(){ return swaps; }

  function onScoreChange(fn){ onScore = typeof fn === 'function' ? fn : ()=>{}; }
  function onSwapsChange(fn){ onSwaps = typeof fn === 'function' ? fn : ()=>{}; }
  function onComboChange(fn){ onCombo = typeof fn === 'function' ? fn : ()=>{}; }

  window.ColorSwapGame = {
    init,
    startNewRound,
    setLocked,
    showHint,
    setSoundEnabled,
    getScore,
    getSwaps,
    onScoreChange,
    onSwapsChange,
    onComboChange,
    clampTileSize,
  };
})();
