const SUITS = [
  { symbol: '♠', color: 'black', name: 'spades' },
  { symbol: '♥', color: 'red', name: 'hearts' },
  { symbol: '♣', color: 'black', name: 'clubs' },
  { symbol: '♦', color: 'red', name: 'diamonds' }
];
const RANK_NAMES = {
  1: 'ace', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7',
  8: '8', 9: '9', 10: '10', 11: 'jack', 12: 'queen', 13: 'king'
};
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

const SUIT_SETS = {
  1: [3, 3, 3, 3, 3, 3, 3, 3], // 8 Spades
  2: [3, 3, 3, 3, 1, 1, 1, 1], // 4 Spades, 4 Hearts
  3: [3, 3, 3, 1, 1, 1, 0, 0], // 3 Spades, 3 Hearts, 2 Clubs
  4: [0, 0, 1, 1, 2, 2, 3, 3]  // 2 of each suit
};

function getCardImagePath(card) {
  return `./cards/${RANK_NAMES[card.rank]}_of_${card.suitName}.png`;
}

// Preload card PNGs for instant rendering & win cascade
const imgCache = {};
for (const suit of SUITS) {
  for (let r = 1; r <= 13; r++) {
    const path = `./cards/${RANK_NAMES[r]}_of_${suit.name}.png`;
    const img = new Image();
    img.src = path;
    imgCache[path] = img;
  }
}

let columns = [];
let stock = [];
let foundations = [];
let history = [];
let initialDeal = null;
let score = 500;
let moves = 0;
let dragState = null;
let hintTimeout = null;
let winAnimId = null;

const tableauEl = document.getElementById('tableau');
const stockEl = document.getElementById('stock');
const foundationsEl = document.getElementById('foundations');
const dragLayerEl = document.getElementById('drag-layer');
const scoreEl = document.getElementById('score');
const movesEl = document.getElementById('moves');
const difficultyEl = document.getElementById('difficulty');
const messageEl = document.getElementById('message');
const toastEl = document.getElementById('toast');
const winCanvas = document.getElementById('win-canvas');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200);
}

function clearHints() {
  clearTimeout(hintTimeout);
  document.querySelectorAll('.hint-source').forEach(el => el.classList.remove('hint-source'));
  document.querySelectorAll('.hint-target').forEach(el => el.classList.remove('hint-target'));
  stockEl.classList.remove('hint-stock');
}

function buildDeck(suitCount) {
  const deck = [];
  const distribution = SUIT_SETS[suitCount] || SUIT_SETS[1];
  for (const sIdx of distribution) {
    const suit = SUITS[sIdx];
    for (let r = 1; r <= 13; r++) {
      deck.push({
        rank: r,
        suit: suit.symbol,
        suitName: suit.name,
        color: suit.color,
        faceUp: false
      });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function snapshot() {
  return JSON.stringify({ columns, stock, foundations, score, moves });
}

function saveState() {
  history.push(snapshot());
}

function stopWinAnimation() {
  if (winAnimId) {
    cancelAnimationFrame(winAnimId);
    winAnimId = null;
  }
  winCanvas.classList.add('hidden');
}

function startWinAnimation() {
  winCanvas.classList.remove('hidden');
  const ctx = winCanvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  winCanvas.width = w * dpr;
  winCanvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const confetti = [];
  const colors = ['#facc15', '#38bdf8', '#f87171', '#4ade80', '#c084fc', '#fb923c', '#ffffff'];
  for (let i = 0; i < 140; i++) {
    confetti.push({
      x: Math.random() * w,
      y: -Math.random() * h * 0.6,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 2 + Math.random() * 4.5,
      size: 6 + Math.random() * 7,
      color: colors[i % colors.length],
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2
    });
  }

  const bouncingCards = [];
  for (let i = 0; i < 12; i++) {
    const suit = SUITS[i % SUITS.length];
    const rank = 13 - (i % 13);
    const imgPath = `./cards/${RANK_NAMES[rank]}_of_${suit.name}.png`;
    const cardW = Math.max(46, Math.min(72, w * 0.12));
    const cardH = cardW * (726 / 500);
    bouncingCards.push({
      x: w * 0.1 + Math.random() * w * 0.8,
      y: h * 0.12 + Math.random() * h * 0.2,
      vx: (Math.random() > 0.5 ? 1 : -1) * (3 + Math.random() * 3.5),
      vy: -2 - Math.random() * 3,
      w: cardW,
      h: cardH,
      img: imgCache[imgPath],
      delay: i * 16
    });
  }

  let frame = 0;
  function tick() {
    frame++;
    ctx.clearRect(0, 0, w, h);

    for (const p of confetti) {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      if (p.y > h + 20) {
        p.y = -15;
        p.x = Math.random() * w;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }

    for (const c of bouncingCards) {
      if (frame < c.delay) continue;
      c.vy += 0.42;
      c.x += c.vx;
      c.y += c.vy;

      if (c.y + c.h > h - 6) {
        c.y = h - 6 - c.h;
        c.vy *= -0.82;
      }
      if (c.x < 4 || c.x + c.w > w - 4) {
        c.vx *= -1;
      }

      if (c.img && c.img.complete) {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.32)';
        ctx.shadowBlur = 10;
        ctx.drawImage(c.img, c.x, c.y, c.w, c.h);
        ctx.restore();
      }
    }

    winAnimId = requestAnimationFrame(tick);
  }
  tick();
}

function newGame() {
  stopWinAnimation();
  clearHints();
  const suitCount = parseInt(difficultyEl.value, 10);
  const deck = buildDeck(suitCount);
  columns = Array.from({ length: 10 }, () => []);
  foundations = [];
  history = [];
  score = 500;
  moves = 0;
  messageEl.classList.add('hidden');

  for (let c = 0; c < 10; c++) {
    const count = c < 4 ? 6 : 5;
    for (let i = 0; i < count; i++) {
      const card = deck.pop();
      if (i === count - 1) card.faceUp = true;
      columns[c].push(card);
    }
  }
  stock = deck;
  initialDeal = snapshot();
  render();
}

function replayHand() {
  if (!initialDeal) return;
  stopWinAnimation();
  clearHints();
  const start = JSON.parse(initialDeal);
  columns = start.columns;
  stock = start.stock;
  foundations = start.foundations;
  score = start.score;
  moves = start.moves;
  history = [];
  messageEl.classList.add('hidden');
  render();
  showToast('Replaying this exact hand');
}

function isMovableRun(colIdx, startIdx) {
  const col = columns[colIdx];
  if (!col[startIdx] || !col[startIdx].faceUp) return false;
  for (let i = startIdx; i < col.length - 1; i++) {
    if (col[i].suit !== col[i + 1].suit || col[i].rank !== col[i + 1].rank + 1) {
      return false;
    }
  }
  return true;
}

function canPlaceOnColumn(movingCard, targetColIdx) {
  const targetCol = columns[targetColIdx];
  if (targetCol.length === 0) return true;
  const top = targetCol[targetCol.length - 1];
  return top.faceUp && top.rank === movingCard.rank + 1;
}

function findBestMove(fromCol, fromIdx) {
  const movingCard = columns[fromCol][fromIdx];
  let sameSuitTarget = -1;
  let diffSuitTarget = -1;
  let emptyTarget = -1;

  for (let c = 0; c < 10; c++) {
    if (c === fromCol) continue;
    const col = columns[c];
    if (col.length === 0) {
      if (emptyTarget === -1) emptyTarget = c;
    } else {
      const top = col[col.length - 1];
      if (top.faceUp && top.rank === movingCard.rank + 1) {
        if (top.suit === movingCard.suit) {
          if (sameSuitTarget === -1) sameSuitTarget = c;
        } else {
          if (diffSuitTarget === -1) diffSuitTarget = c;
        }
      }
    }
  }

  if (sameSuitTarget !== -1) return sameSuitTarget;
  if (diffSuitTarget !== -1) return diffSuitTarget;
  if (emptyTarget !== -1) return emptyTarget;
  return -1;
}

function findBestHint() {
  let best = null;

  for (let fromCol = 0; fromCol < 10; fromCol++) {
    const col = columns[fromCol];
    if (col.length === 0) continue;

    let runStart = col.length - 1;
    while (runStart > 0 && isMovableRun(fromCol, runStart - 1)) {
      runStart--;
    }

    const movingCard = col[runStart];
    const exposesCard = runStart > 0 && !col[runStart - 1].faceUp;
    const clearsColumn = runStart === 0;
    const prevCard = runStart > 0 ? col[runStart - 1] : null;
    const alreadySameSuit =
      prevCard && prevCard.faceUp && prevCard.suit === movingCard.suit && prevCard.rank === movingCard.rank + 1;
    const alreadyAnyRank =
      prevCard && prevCard.faceUp && prevCard.rank === movingCard.rank + 1;

    for (let toCol = 0; toCol < 10; toCol++) {
      if (toCol === fromCol) continue;
      const targetCol = columns[toCol];

      if (targetCol.length === 0) {
        if (clearsColumn) continue;
        const priority = exposesCard ? 35 : 15;
        if (!best || priority > best.priority) {
          best = { type: 'move', fromCol, fromIdx: runStart, toCol, priority };
        }
      } else {
        const top = targetCol[targetCol.length - 1];
        if (!top.faceUp || top.rank !== movingCard.rank + 1) continue;

        const isSameSuit = top.suit === movingCard.suit;
        if (!isSameSuit && alreadyAnyRank && !exposesCard && !clearsColumn) continue;
        if (isSameSuit && alreadySameSuit) continue;

        let priority = 0;
        if (isSameSuit && exposesCard) priority = 100;
        else if (isSameSuit && clearsColumn) priority = 95;
        else if (isSameSuit) priority = 85;
        else if (exposesCard) priority = 65;
        else if (clearsColumn) priority = 55;
        else priority = 30;

        if (!best || priority > best.priority) {
          best = { type: 'move', fromCol, fromIdx: runStart, toCol, priority };
        }
      }
    }
  }

  if (best) return best;
  if (stock.length >= 10) return { type: 'deal' };
  return null;
}

function showHint() {
  clearHints();
  const hint = findBestHint();
  if (!hint) {
    showToast('No moves left — try Undo or Replay');
    return;
  }

  if (hint.type === 'deal') {
    stockEl.classList.add('hint-stock');
    showToast('No tableau moves — deal from the stock');
  } else {
    const colEl = tableauEl.children[hint.fromCol];
    for (let i = hint.fromIdx; i < columns[hint.fromCol].length; i++) {
      if (colEl.children[i]) colEl.children[i].classList.add('hint-source');
    }
    tableauEl.children[hint.toCol].classList.add('hint-target');
    const c = columns[hint.fromCol][hint.fromIdx];
    const targetName =
      columns[hint.toCol].length === 0
        ? 'the empty column'
        : `${RANK_LABELS[columns[hint.toCol][columns[hint.toCol].length - 1].rank - 1]}${columns[hint.toCol][columns[hint.toCol].length - 1].suit}`;
    showToast(`Move ${RANK_LABELS[c.rank - 1]}${c.suit} to ${targetName}`);
  }

  hintTimeout = setTimeout(clearHints, 2600);
}

function getCardElement(colIdx, cardIdx) {
  const colEl = tableauEl.children[colIdx];
  if (!colEl) return null;
  return colEl.children[cardIdx] || null;
}

function animateMove(fromRect, toRect, card, onDone) {
  const el = createCardDOM(card, true);
  el.classList.add('flying-card');
  el.style.width = `${fromRect.width}px`;
  el.style.left = `${fromRect.left}px`;
  el.style.top = `${fromRect.top}px`;
  el.style.transform = 'translate(0, 0)';
  document.body.appendChild(el);

  requestAnimationFrame(() => {
    const dx = toRect.left - fromRect.left;
    const dy = toRect.top - fromRect.top;
    el.style.transform = `translate(${dx}px, ${dy}px)`;
  });

  setTimeout(() => {
    el.remove();
    if (onDone) onDone();
  }, 250);
}

function checkCompleteRun(colIdx) {
  const col = columns[colIdx];
  if (col.length < 13) return false;
  const start = col.length - 13;
  const suit = col[start].suit;
  const suitName = col[start].suitName;
  for (let i = 0; i < 13; i++) {
    const card = col[start + i];
    if (!card.faceUp || card.suit !== suit || card.rank !== 13 - i) return false;
  }
  col.splice(start, 13);
  foundations.push({ symbol: suit, name: suitName });
  score += 100;
  if (col.length > 0) col[col.length - 1].faceUp = true;
  showToast(`Completed ${suit} run! +100`);

  if (foundations.length === 8) {
    document.getElementById('message-text').textContent =
      `Final Score: ${score} in ${moves} moves.`;
    messageEl.classList.remove('hidden');
    startWinAnimation();
  }
  return true;
}

function performMove(fromCol, fromIdx, toCol, animate = false) {
  clearHints();
  const srcCardEl = getCardElement(fromCol, fromIdx);
  const targetColEl = tableauEl.children[toCol];
  const movingCard = columns[fromCol][fromIdx];
  const fromRect = srcCardEl ? srcCardEl.getBoundingClientRect() : null;

  let toRect = null;
  if (targetColEl) {
    if (targetColEl.children.length === 0) {
      toRect = targetColEl.getBoundingClientRect();
    } else {
      const last = targetColEl.lastElementChild.getBoundingClientRect();
      toRect = { left: last.left, top: last.top + 18, width: last.width, height: last.height };
    }
  }

  saveState();
  const moved = columns[fromCol].splice(fromIdx);
  columns[toCol].push(...moved);
  if (columns[fromCol].length > 0) {
    columns[fromCol][columns[fromCol].length - 1].faceUp = true;
  }
  moves++;
  score = Math.max(0, score - 1);
  checkCompleteRun(toCol);

  if (animate && fromRect && toRect) {
    render();
    const newEl = getCardElement(toCol, columns[toCol].length - moved.length);
    if (newEl) newEl.style.opacity = '0';
    animateMove(fromRect, toRect, movingCard, () => {
      if (newEl) newEl.style.opacity = '1';
    });
  } else {
    render();
  }
}

function dealStock() {
  clearHints();
  if (stock.length < 10) return;
  if (columns.some(col => col.length === 0)) {
    showToast('Fill all empty columns before dealing');
    return;
  }
  saveState();
  for (let c = 0; c < 10; c++) {
    const card = stock.pop();
    card.faceUp = true;
    columns[c].push(card);
    checkCompleteRun(c);
  }
  moves++;
  render();
}

function undo() {
  clearHints();
  if (history.length === 0) return;
  const prev = JSON.parse(history.pop());
  columns = prev.columns;
  stock = prev.stock;
  foundations = prev.foundations;
  score = prev.score;
  moves = prev.moves;
  render();
}

function createCardDOM(card, isMovable) {
  const el = document.createElement('div');
  el.className = 'card';
  if (!card.faceUp) {
    el.classList.add('face-down');
    return el;
  }
  if (!isMovable) el.classList.add('blocked');

  const img = document.createElement('img');
  img.className = 'card-img';
  img.src = getCardImagePath(card);
  img.alt = `${RANK_LABELS[card.rank - 1]} of ${card.suitName}`;
  img.draggable = false;
  el.appendChild(img);
  return el;
}

function startPointerDrag(e, colIdx, cardIdx) {
  clearHints();
  if (!isMovableRun(colIdx, cardIdx)) {
    const badEl = getCardElement(colIdx, cardIdx);
    if (badEl) {
      badEl.classList.remove('shake');
      void badEl.offsetWidth;
      badEl.classList.add('shake');
    }
    return;
  }

  e.preventDefault();
  const colEl = tableauEl.children[colIdx];
  const firstEl = colEl.children[cardIdx];
  const rect = firstEl.getBoundingClientRect();

  const stackCards = [];
  for (let i = cardIdx; i < columns[colIdx].length; i++) {
    stackCards.push({ card: columns[colIdx][i], el: colEl.children[i] });
  }

  const offsetX = e.clientX - rect.left;
  const offsetY = e.clientY - rect.top;

  const ghost = document.createElement('div');
  ghost.style.position = 'fixed';
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  ghost.style.width = `${rect.width}px`;
  ghost.style.pointerEvents = 'none';
  ghost.style.zIndex = '1000';

  const stepY = Math.max(18, Math.min(28, rect.height * 0.28));
  stackCards.forEach((item, i) => {
    const clone = createCardDOM(item.card, true);
    clone.style.position = 'absolute';
    clone.style.top = `${i * stepY}px`;
    clone.style.left = '0';
    clone.style.width = '100%';
    clone.style.boxShadow = '0 10px 22px rgba(0,0,0,0.35)';
    ghost.appendChild(clone);
  });

  dragState = {
    pointerId: e.pointerId,
    fromCol: colIdx,
    fromIdx: cardIdx,
    startX: e.clientX,
    startY: e.clientY,
    offsetX,
    offsetY,
    ghost,
    stackEls: stackCards.map(s => s.el),
    moved: false,
    hoverCol: -1
  };

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
}

function findDropColumn(clientX, fromCol) {
  let bestCol = -1;
  let bestDist = Infinity;
  for (let c = 0; c < 10; c++) {
    if (c === fromCol) continue;
    const r = tableauEl.children[c].getBoundingClientRect();
    if (clientX >= r.left - 8 && clientX <= r.right + 8) {
      const center = (r.left + r.right) / 2;
      const dist = Math.abs(clientX - center);
      if (dist < bestDist) {
        bestDist = dist;
        bestCol = c;
      }
    }
  }
  return bestCol;
}

function clearDropHighlights() {
  for (let c = 0; c < 10; c++) {
    tableauEl.children[c].classList.remove('drop-target');
  }
}

function onPointerMove(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);

  if (!dragState.moved && dist > 6) {
    dragState.moved = true;
    dragLayerEl.appendChild(dragState.ghost);
    dragState.stackEls.forEach(el => el.classList.add('dragging-source'));
  }

  if (dragState.moved) {
    dragState.ghost.style.left = `${e.clientX - dragState.offsetX}px`;
    dragState.ghost.style.top = `${e.clientY - dragState.offsetY}px`;

    const col = findDropColumn(e.clientX, dragState.fromCol);
    if (col !== dragState.hoverCol) {
      clearDropHighlights();
      dragState.hoverCol = col;
      if (col !== -1) {
        const movingCard = columns[dragState.fromCol][dragState.fromIdx];
        if (canPlaceOnColumn(movingCard, col)) {
          tableauEl.children[col].classList.add('drop-target');
        }
      }
    }
  }
}

function onPointerUp(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerUp);

  const state = dragState;
  dragState = null;
  clearDropHighlights();
  state.ghost.remove();
  state.stackEls.forEach(el => el.classList.remove('dragging-source'));

  if (!state.moved) {
    const bestCol = findBestMove(state.fromCol, state.fromIdx);
    if (bestCol !== -1) {
      performMove(state.fromCol, state.fromIdx, bestCol, true);
    } else {
      const badEl = getCardElement(state.fromCol, state.fromIdx);
      if (badEl) {
        badEl.classList.remove('shake');
        void badEl.offsetWidth;
        badEl.classList.add('shake');
      }
    }
  } else {
    const targetCol = state.hoverCol;
    const movingCard = columns[state.fromCol][state.fromIdx];
    if (targetCol !== -1 && canPlaceOnColumn(movingCard, targetCol)) {
      performMove(state.fromCol, state.fromIdx, targetCol, false);
    }
  }
}

function render() {
  scoreEl.textContent = `Score: ${score}`;
  movesEl.textContent = `Moves: ${moves}`;

  // Foundations (completed Ace-of-suit stacks)
  foundationsEl.innerHTML = '';
  for (let i = 0; i < 8; i++) {
    const slot = document.createElement('div');
    slot.className = 'foundation-slot';
    if (foundations[i]) {
      slot.classList.add('filled');
      const img = document.createElement('img');
      img.src = `./cards/ace_of_${foundations[i].name}.png`;
      img.alt = `Completed ${foundations[i].name}`;
      slot.appendChild(img);
    }
    foundationsEl.appendChild(slot);
  }

  // Stock
  stockEl.innerHTML = '';
  const dealsLeft = Math.floor(stock.length / 10);
  for (let i = 0; i < dealsLeft; i++) {
    const pile = document.createElement('div');
    pile.className = 'stock-pile';
    stockEl.appendChild(pile);
  }

  // Tableau
  tableauEl.innerHTML = '';
  columns.forEach((col, cIdx) => {
    const colEl = document.createElement('div');
    colEl.className = 'column';
    if (col.length === 0) {
      colEl.classList.add('empty-slot');
    } else {
      const overlapDown = col.length > 14 ? '-134%' : '-128%';
      const overlapUp = col.length > 14 ? '-114%' : '-105%';
      col.forEach((card, cardIdx) => {
        const movable = isMovableRun(cIdx, cardIdx);
        const cardEl = createCardDOM(card, movable);
        if (cardIdx > 0) {
          cardEl.style.marginTop = col[cardIdx - 1].faceUp ? overlapUp : overlapDown;
        }
        if (card.faceUp) {
          cardEl.addEventListener('pointerdown', (e) => startPointerDrag(e, cIdx, cardIdx));
        }
        colEl.appendChild(cardEl);
      });
    }
    tableauEl.appendChild(colEl);
  });
}

stockEl.addEventListener('click', dealStock);
document.getElementById('hint-btn').addEventListener('click', showHint);
document.getElementById('undo-btn').addEventListener('click', undo);
document.getElementById('replay-btn').addEventListener('click', replayHand);
document.getElementById('modal-replay-btn').addEventListener('click', replayHand);
document.getElementById('new-game-btn').addEventListener('click', newGame);
document.getElementById('play-again-btn').addEventListener('click', newGame);
difficultyEl.addEventListener('change', newGame);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js');
}

newGame();
