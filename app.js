const SUITS = [
  { symbol: '♠', color: 'black', name: 'spades' },
  { symbol: '♥', color: 'red', name: 'hearts' },
  { symbol: '♣', color: 'black', name: 'clubs' },
  { symbol: '♦', color: 'red', name: 'diamonds' }
];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

// Exact suit distributions for 8 decks (104 cards)
const SUIT_SETS = {
  1: [0, 0, 0, 0, 0, 0, 0, 0], // 8 Spades
  2: [0, 0, 0, 0, 1, 1, 1, 1], // 4 Spades, 4 Hearts
  3: [0, 0, 0, 1, 1, 1, 2, 2], // 3 Spades, 3 Hearts, 2 Clubs
  4: [0, 0, 1, 1, 2, 2, 3, 3]  // 2 of each suit
};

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

const RECENT_DEALS_KEY = 'spider-solitaire-recent-deals-v1';

function getRecentDealSigs() {
  try {
    const raw = localStorage.getItem(RECENT_DEALS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function recordDealSig(sig) {
  try {
    const recent = getRecentDealSigs();
    recent.push(sig);
    while (recent.length > 40) recent.shift();
    localStorage.setItem(RECENT_DEALS_KEY, JSON.stringify(recent));
  } catch (_) {}
}

function shuffleOnce(suitCount) {
  const deck = [];
  const distribution = SUIT_SETS[suitCount] || SUIT_SETS[1];
  for (const sIdx of distribution) {
    const suit = SUITS[sIdx];
    for (let r = 1; r <= 13; r++) {
      deck.push({
        rank: r,
        suit: suit.symbol,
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

// Scores an opening layout so deals stay genuinely random and varied,
// while filtering out dead-end or overly buried starts.
function scoreOpeningDeck(deck) {
  // In newGame(), deck is popped from the end:
  // First 54 popped cards -> 10 tableau columns (cols 0..3 get 6, cols 4..9 get 5).
  // Last card of each column is face-up.
  const topRanks = [];
  const topSuits = [];
  let cursor = deck.length;
  for (let c = 0; c < 10; c++) {
    const count = c < 4 ? 6 : 5;
    cursor -= count;
    const faceUpCard = deck[cursor];
    topRanks.push(faceUpCard.rank);
    topSuits.push(faceUpCard.suit);
  }

  let immediateMoves = 0;
  let sameSuitMoves = 0;
  let lowCardCount = 0;
  let highCardCount = 0;
  for (let i = 0; i < 10; i++) {
    if (topRanks[i] <= 3) lowCardCount++;
    if (topRanks[i] >= 11) highCardCount++;
    for (let j = 0; j < 10; j++) {
      if (i === j) continue;
      if (topRanks[i] + 1 === topRanks[j]) {
        immediateMoves++;
        if (topSuits[i] === topSuits[j]) sameSuitMoves++;
      }
    }
  }

  // Must have at least 2 playable opening moves and avoid extreme clustering
  if (immediateMoves < 2) return -1000;
  if (lowCardCount > 5 || highCardCount > 5) return -500;

  // Prefer deals where Aces/Kings aren't all trapped deep in the first 4 face-down rows
  const stockCards = deck.slice(0, 50);
  let stockAces = 0;
  let stockKings = 0;
  for (const card of stockCards) {
    if (card.rank === 1) stockAces++;
    if (card.rank === 13) stockKings++;
  }

  // Avoid too many Aces or Kings stuck in the stock
  let score = immediateMoves * 10 + sameSuitMoves * 14;
  score -= Math.abs(stockAces - 4) * 5;
  score -= Math.abs(stockKings - 4) * 5;
  return score;
}

function buildDeck(suitCount) {
  const recent = new Set(getRecentDealSigs());
  let bestDeck = null;
  let bestScore = -Infinity;
  let bestSig = '';

  const attempts = suitCount === 1 ? 8 : (suitCount === 2 ? 14 : 24);
  for (let a = 0; a < attempts; a++) {
    const candidate = shuffleOnce(suitCount);
    const sig = candidate.slice(-12).map(c => `${c.rank}${c.suit}`).join(',');
    if (recent.has(sig)) continue;
    const sc = scoreOpeningDeck(candidate);
    if (sc > bestScore) {
      bestScore = sc;
      bestDeck = candidate;
      bestSig = sig;
    }
  }

  if (!bestDeck) {
    bestDeck = shuffleOnce(suitCount);
    bestSig = bestDeck.slice(-12).map(c => `${c.rank}${c.suit}`).join(',');
  }
  recordDealSig(bestSig);
  return bestDeck;
}

const STORAGE_KEY = 'spider-solitaire-save-v1';

function saveGameToStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      difficulty: difficultyEl.value,
      columns,
      stock,
      foundations,
      history,
      initialDeal,
      score,
      moves
    }));
  } catch (_) {}
}

function loadGameFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved.columns) || saved.columns.length !== 10) return false;

    difficultyEl.value = saved.difficulty || '1';
    columns = saved.columns;
    stock = saved.stock || [];
    foundations = saved.foundations || [];
    history = saved.history || [];
    initialDeal = saved.initialDeal || null;
    score = typeof saved.score === 'number' ? saved.score : 500;
    moves = typeof saved.moves === 'number' ? saved.moves : 0;
    return true;
  } catch (_) {
    return false;
  }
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
  let w = window.innerWidth;
  let h = window.innerHeight;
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
  const suitsList = ['♠', '♥', '♣', '♦'];
  for (let i = 0; i < 10; i++) {
    const suit = suitsList[i % suitsList.length];
    bouncingCards.push({
      x: w * 0.1 + Math.random() * w * 0.8,
      y: h * 0.15 + Math.random() * h * 0.2,
      vx: (Math.random() > 0.5 ? 1 : -1) * (3 + Math.random() * 3.5),
      vy: -2 - Math.random() * 3,
      w: Math.max(42, Math.min(64, w * 0.11)),
      h: Math.max(60, Math.min(90, w * 0.155)),
      rank: RANKS[12 - (i % 13)],
      suit,
      color: (suit === '♥' || suit === '♦') ? '#c62828' : '#171717',
      delay: i * 18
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

      ctx.save();
      ctx.fillStyle = '#f8f9fa';
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = 1.5;
      ctx.shadowColor = 'rgba(0,0,0,0.32)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect(c.x, c.y, c.w, c.h, 5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = c.color;
      ctx.font = `bold ${Math.round(c.w * 0.3)}px sans-serif`;
      ctx.fillText(c.rank, c.x + 5, c.y + Math.round(c.w * 0.3));
      ctx.font = `${Math.round(c.w * 0.24)}px sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(c.suit, c.x + c.w - 5, c.y + Math.round(c.w * 0.28));
      ctx.font = `${Math.round(c.w * 0.56)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(c.suit, c.x + c.w / 2, c.y + c.h * 0.72);
      ctx.restore();
    }

    winAnimId = requestAnimationFrame(tick);
  }
  tick();
}

// Generates a fresh, non-repeating Spider Solitaire deal by starting from 8 complete
// King->Ace same-suit runs and performing random reverse moves + 5 reverse stock deals.
function generateSolvableLayout(suitCount) {
  const distribution = SUIT_SETS[suitCount] || SUIT_SETS[1];
  const runs = distribution.map(sIdx => {
    const suit = SUITS[sIdx];
    const run = [];
    for (let r = 13; r >= 1; r--) {
      run.push({ rank: r, suit: suit.symbol, color: suit.color, faceUp: false });
    }
    return run;
  });

  // Shuffle run order
  for (let i = runs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [runs[i], runs[j]] = [runs[j], runs[i]];
  }

  const targetSizes = [6, 6, 6, 6, 5, 5, 5, 5, 5, 5];
  const cols = Array.from({ length: 10 }, () => []);

  // Place the 8 complete runs onto 8 random columns
  const colOrder = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = colOrder.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [colOrder[i], colOrder[j]] = [colOrder[j], colOrder[i]];
  }
  runs.forEach((run, i) => {
    cols[colOrder[i]].push(...run);
  });

  function reverseMix(steps) {
    for (let s = 0; s < steps; s++) {
      const nonEmpty = [];
      for (let c = 0; c < 10; c++) {
        if (cols[c].length > 1) nonEmpty.push(c);
      }
      if (nonEmpty.length === 0) break;
      const src = nonEmpty[Math.floor(Math.random() * nonEmpty.length)];
      const maxK = Math.min(cols[src].length - 1, 4);
      const k = 1 + Math.floor(Math.random() * maxK);
      let dst = Math.floor(Math.random() * 9);
      if (dst >= src) dst++;
      const moving = cols[src].splice(cols[src].length - k, k);
      cols[dst].push(...moving);
    }
  }

  function ensureMinPerCol(minCount) {
    for (let guard = 0; guard < 400; guard++) {
      const shortCols = [];
      const donorCols = [];
      for (let c = 0; c < 10; c++) {
        if (cols[c].length < minCount) shortCols.push(c);
        else if (cols[c].length > minCount) donorCols.push(c);
      }
      if (shortCols.length === 0 || donorCols.length === 0) break;
      const dst = shortCols[Math.floor(Math.random() * shortCols.length)];
      const src = donorCols[Math.floor(Math.random() * donorCols.length)];
      cols[dst].push(cols[src].pop());
    }
  }

  // Spread the 8 runs across all 10 columns
  reverseMix(65);

  // Pull 5 stock deals (10 cards each) from the tops of the 10 columns
  const stockDeals = [];
  for (let d = 0; d < 5; d++) {
    ensureMinPerCol(2);
    const dealRow = [];
    for (let c = 0; c < 10; c++) {
      dealRow.push(cols[c].pop());
    }
    stockDeals.push(dealRow);
    // Mix the remaining tableau between reverse deals
    reverseMix(18);
  }

  // Rebalance remaining 54 tableau cards to exact [6,6,6,6,5,5,5,5,5,5]
  for (let guard = 0; guard < 600; guard++) {
    const shortCols = [];
    const tallCols = [];
    for (let c = 0; c < 10; c++) {
      if (cols[c].length < targetSizes[c]) shortCols.push(c);
      else if (cols[c].length > targetSizes[c]) tallCols.push(c);
    }
    if (shortCols.length === 0 || tallCols.length === 0) break;
    const dst = shortCols[Math.floor(Math.random() * shortCols.length)];
    const src = tallCols[Math.floor(Math.random() * tallCols.length)];
    cols[dst].push(cols[src].pop());
  }

  // Set only the top card of each column face-up
  for (let c = 0; c < 10; c++) {
    cols[c].forEach((card, idx) => {
      card.faceUp = (idx === cols[c].length - 1);
    });
  }

  // Flatten stock so pop() deals stockDeals[4] first, down to stockDeals[0] last
  // (reversing the order in which they were removed from the winning state)
  const flatStock = [];
  for (let d = 0; d < stockDeals.length; d++) {
    for (let c = 9; c >= 0; c--) {
      const card = stockDeals[d][c];
      card.faceUp = false;
      flatStock.push(card);
    }
  }

  return { cols, flatStock };
}

function newGame() {
  stopWinAnimation();
  clearHints();
  const suitCount = parseInt(difficultyEl.value, 10);
  const layout = generateSolvableLayout(suitCount);
  columns = layout.cols;
  stock = layout.flatStock;
  foundations = [];
  history = [];
  score = 500;
  moves = 0;
  messageEl.classList.add('hidden');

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
        : `${RANKS[columns[hint.toCol][columns[hint.toCol].length - 1].rank - 1]}${columns[hint.toCol][columns[hint.toCol].length - 1].suit}`;
    showToast(`Move ${RANKS[c.rank - 1]}${c.suit} to ${targetName}`);
  }

  hintTimeout = setTimeout(clearHints, 2600);
}

function getCardElement(colIdx, cardIdx) {
  const colEl = tableauEl.children[colIdx];
  if (!colEl) return null;
  return colEl.children[cardIdx] || null;
}

function animateStackMove(fromRects, toRects, cards, onDone) {
  if (!fromRects.length || !toRects.length) {
    if (onDone) onDone();
    return;
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'flying-card';
  wrapper.style.left = '0px';
  wrapper.style.top = '0px';
  wrapper.style.width = `${fromRects[0].width}px`;
  wrapper.style.background = 'transparent';
  wrapper.style.boxShadow = 'none';
  wrapper.style.overflow = 'visible';

  const baseLeft = fromRects[0].left;
  const baseTop = fromRects[0].top;

  cards.forEach((card, i) => {
    const r = fromRects[i] || fromRects[fromRects.length - 1];
    const el = createCardDOM(card, true);
    if (i === cards.length - 1) el.classList.add('top-card');
    el.style.position = 'absolute';
    el.style.left = `${r.left - baseLeft}px`;
    el.style.top = `${r.top - baseTop}px`;
    el.style.width = `${r.width}px`;
    el.style.height = `${r.height}px`;
    el.style.boxShadow = '0 8px 18px rgba(0, 0, 0, 0.32)';
    wrapper.appendChild(el);
  });

  document.body.appendChild(wrapper);

  const dx = toRects[0].left - baseLeft;
  const dy = toRects[0].top - baseTop;

  const anim = wrapper.animate(
    [
      { transform: `translate3d(${baseLeft}px, ${baseTop}px, 0)` },
      { transform: `translate3d(${baseLeft + dx}px, ${baseTop + dy}px, 0)` }
    ],
    {
      duration: 210,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards'
    }
  );

  anim.onfinish = () => {
    wrapper.remove();
    if (onDone) onDone();
  };
  anim.oncancel = () => {
    wrapper.remove();
    if (onDone) onDone();
  };
}

function checkCompleteRun(colIdx) {
  const col = columns[colIdx];
  if (col.length < 13) return false;
  const start = col.length - 13;
  const suit = col[start].suit;
  for (let i = 0; i < 13; i++) {
    const card = col[start + i];
    if (!card.faceUp || card.suit !== suit || card.rank !== 13 - i) return false;
  }
  col.splice(start, 13);
  foundations.push(SUITS.find(s => s.symbol === suit));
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
  const srcColEl = tableauEl.children[fromCol];
  const movingCards = columns[fromCol].slice(fromIdx);
  const fromRects = [];
  for (let i = fromIdx; i < columns[fromCol].length; i++) {
    const el = srcColEl && srcColEl.children[i];
    if (el) fromRects.push(el.getBoundingClientRect());
  }

  saveState();
  const moved = columns[fromCol].splice(fromIdx);
  const startInsertIdx = columns[toCol].length;
  columns[toCol].push(...moved);
  if (columns[fromCol].length > 0) {
    columns[fromCol][columns[fromCol].length - 1].faceUp = true;
  }
  moves++;
  score = Math.max(0, score - 1);
  const completed = checkCompleteRun(toCol);

  render();

  if (animate && !completed && fromRects.length === movingCards.length) {
    const destColEl = tableauEl.children[toCol];
    const toRects = [];
    const destEls = [];
    for (let i = 0; i < moved.length; i++) {
      const el = destColEl && destColEl.children[startInsertIdx + i];
      if (el) {
        destEls.push(el);
        toRects.push(el.getBoundingClientRect());
        el.style.visibility = 'hidden';
      }
    }
    animateStackMove(fromRects, toRects, movingCards, () => {
      destEls.forEach(el => { el.style.visibility = ''; });
    });
  }
}

let isDealing = false;

function dealStock() {
  if (isDealing) return;
  clearHints();
  if (stock.length < 10) return;
  if (columns.some(col => col.length === 0)) {
    showToast('Fill all empty columns before dealing');
    return;
  }

  // Capture stock pile origin rect before dealing
  const stockPile = stockEl.lastElementChild || stockEl;
  const originRect = stockPile.getBoundingClientRect();

  saveState();
  isDealing = true;
  const dealtCards = [];
  for (let c = 0; c < 10; c++) {
    const card = stock.pop();
    card.faceUp = true;
    columns[c].push(card);
    dealtCards.push({ col: c, card, idx: columns[c].length - 1 });
  }
  moves++;
  render();

  let remaining = 0;
  dealtCards.forEach(({ col, card, idx }, i) => {
    const colEl = tableauEl.children[col];
    const destEl = colEl && colEl.children[idx];
    if (!destEl) return;
    const destRect = destEl.getBoundingClientRect();
    destEl.style.visibility = 'hidden';

    const flyer = createCardDOM(card, true);
    flyer.classList.add('flying-card', 'top-card');
    flyer.style.left = '0px';
    flyer.style.top = '0px';
    flyer.style.width = `${destRect.width}px`;
    flyer.style.height = `${destRect.height}px`;
    flyer.style.boxShadow = '0 8px 18px rgba(0, 0, 0, 0.35)';
    document.body.appendChild(flyer);

    remaining++;
    const anim = flyer.animate(
      [
        {
          transform: `translate3d(${originRect.left}px, ${originRect.top}px, 0) scale(0.88) rotate(-4deg)`,
          opacity: 0.9
        },
        {
          transform: `translate3d(${destRect.left}px, ${destRect.top}px, 0) scale(1) rotate(0deg)`,
          opacity: 1
        }
      ],
      {
        duration: 240,
        delay: i * 42,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both'
      }
    );

    const finishOne = () => {
      flyer.remove();
      destEl.style.visibility = '';
      remaining--;
      if (remaining === 0) {
        let anyCompleted = false;
        for (let c = 0; c < 10; c++) {
          if (checkCompleteRun(c)) anyCompleted = true;
        }
        if (anyCompleted) render();
        isDealing = false;
      }
    };
    anim.onfinish = finishOne;
    anim.oncancel = finishOne;
  });

  if (remaining === 0) {
    isDealing = false;
  }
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

// Simple high-readability layout: rank top-left, small suit top-right, large suit center
function createCardDOM(card, isMovable) {
  const el = document.createElement('div');
  el.className = 'card';
  if (!card.faceUp) {
    el.classList.add('face-down');
    return el;
  }
  el.classList.add(card.color);
  if (!isMovable) el.classList.add('blocked');

  const rankLabel = RANKS[card.rank - 1];
  el.innerHTML = `
    <div class="card-header">
      <span class="card-rank">${rankLabel}</span>
      <span class="card-suit-mini">${card.suit}</span>
    </div>
    <div class="card-center-suit">${card.suit}</div>
  `;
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
  ghost.className = 'drag-ghost';
  ghost.style.left = '0px';
  ghost.style.top = '0px';
  ghost.style.width = `${rect.width}px`;
  ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;

  const stepY = Math.max(18, Math.min(28, rect.height * 0.28));
  stackCards.forEach((item, i) => {
    const clone = createCardDOM(item.card, true);
    if (i === stackCards.length - 1) clone.classList.add('top-card');
    clone.style.position = 'absolute';
    clone.style.top = `${i * stepY}px`;
    clone.style.left = '0';
    clone.style.width = `${rect.width}px`;
    clone.style.height = `${rect.height}px`;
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
    const x = e.clientX - dragState.offsetX;
    const y = e.clientY - dragState.offsetY;
    dragState.ghost.style.transform = `translate3d(${x}px, ${y}px, 0)`;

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

  // Foundations
  foundationsEl.innerHTML = '';
  for (let i = 0; i < 8; i++) {
    const slot = document.createElement('div');
    slot.className = 'foundation-slot';
    if (foundations[i]) {
      slot.classList.add('filled');
      slot.style.color = foundations[i].color === 'red' ? 'var(--red)' : 'var(--black)';
      slot.textContent = foundations[i].symbol;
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

  // Tableau with tight stacking matching the reference look
  tableauEl.innerHTML = '';
  columns.forEach((col, cIdx) => {
    const colEl = document.createElement('div');
    colEl.className = 'column';
    if (col.length === 0) {
      colEl.classList.add('empty-slot');
    } else {
      const overlapDown = col.length > 14 ? '-130%' : '-124%';
      const overlapUp = col.length > 15 ? '-100%' : (col.length > 11 ? '-92%' : '-84%');
      col.forEach((card, cardIdx) => {
        const movable = isMovableRun(cIdx, cardIdx);
        const cardEl = createCardDOM(card, movable);
        if (cardIdx === col.length - 1) {
          cardEl.classList.add('top-card');
        }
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

  saveGameToStorage();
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

if (!loadGameFromStorage()) {
  newGame();
} else {
  render();
}
