// Правила игры «4D в ряд с квантовой суперпозицией и путешествиями во времени».
// Здесь нет ничего от интерфейса и сети: файл можно переносить в движок игры как есть.
//
// Доска: массив из 7 строк (столбцы снизу вверх). 'X' и 'O' — фишки игроков 0 и 1,
// любой другой символ — квантовый диск (символ = номер конкретного диска).
// Чей ход на доске, определяет её время: t % 2.

// Два режима поля. Размер и длина ряда задаются правилом board; по ширине доски размер узнаётся однозначно.
export const BOARDS = Object.freeze({
  c4: { W: 7, H: 6, K: 4 },        // классика: четыре в ряд
  c5: { W: 9, H: 7, K: 5 },        // большое поле: пять в ряд
});
export const sizeOf = rules => BOARDS[rules?.board] || BOARDS.c4;
const byWidth = board => (board.length === BOARDS.c5.W ? BOARDS.c5 : BOARDS.c4);
const CHIPS = 'XO';

export const DEFAULT_RULES = Object.freeze({
  board: 'c4',           // 'c4' — 7×6, четыре в ряд; 'c5' — 9×7, пять в ряд
  pdepth: 0,             // прыжок диска в прошлое: 0 — без ограничения, иначе не дальше стольких досок назад
  swap: true,            // правило обмена: второй игрок может забрать первый ход
  clones: 'nested',      // 'distinct' | 'nested' | 'merge' — как считать похожие четвёрки
  margin: 2,             // перевес по четвёркам для победы
  check: 'turn',         // 'turn' — после каждого хода, 'observe' — только после наблюдения
  charges: 99,           // квантовых пар у каждого игрока за партию (99 = без ограничения)
  observe: 'instead',    // 'instead' — вместо всего хода, 'after' — после обязательных ходов
  observeDelay: true,    // пару нельзя наблюдать на своём следующем ходу
  branchLimit: 2,        // на сколько веток можно опережать соперника (99 = без лимита)
  release: false,        // прыжок в прошлое освобождает остальные доски (как в 5D Chess)
  maxTurns: 120,         // лимит полуходов
});

export class IllegalMove extends Error {}

const emptyBoard = rules => Array(sizeOf(rules).W).fill('');

// ---------- четвёрки ----------
const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

// Отрезки из K и более одинаковых фишек на одной доске (более длинный ряд — тоже один отрезок).
// Дальше «четвёрка» в коде означает такой засчитываемый ряд (в режиме 9×7 это пятёрка).
export function boardRuns(board) {
  const { W, H, K } = byWidth(board);
  const at = (c, r) => (c >= 0 && c < W && r >= 0 && r < H ? board[c][r] : undefined);
  const out = [];
  for (let d = 0; d < 4; d++) {
    const [dc, dr] = DIRS[d];
    for (let c = 0; c < W; c++) {
      for (let r = 0; r < H; r++) {
        const ch = at(c, r);
        if (ch !== 'X' && ch !== 'O') continue;
        if (at(c - dc, r - dr) === ch) continue;       // не начало отрезка
        const cells = [];
        for (let k = 0; at(c + k * dc, r + k * dr) === ch; k++) {
          cells.push((c + k * dc) * H + (r + k * dr));
        }
        if (cells.length >= K) out.push({ player: CHIPS.indexOf(ch), dir: d, cells });
      }
    }
  }
  return out;
}

// Засчитанные четвёрки по последним доскам всех линий.
export function countedFours(state) {
  const found = [];
  state.lines.forEach((line, li) => {
    for (const run of boardRuns(line.boards[line.boards.length - 1])) {
      const same = found.find(f => f.player === run.player && f.dir === run.dir &&
        f.cells.length === run.cells.length && f.cells.every(x => run.cells.includes(x)));
      if (same) same.places.push({ line: li, cells: run.cells });
      else found.push({ player: run.player, dir: run.dir, cells: run.cells.slice(), places: [{ line: li, cells: run.cells }] });
    }
  });
  const mode = state.rules.clones;
  if (mode === 'distinct') return found;
  for (let a = 0; a < found.length; a++) {
    for (let b = a + 1; b < found.length; b++) {
      const u = found[a], v = found[b];
      if (u.player !== v.player || u.dir !== v.dir) continue;
      const common = v.cells.filter(x => u.cells.includes(x)).length;
      const same = mode === 'nested'
        ? common === u.cells.length || common === v.cells.length
        : common >= sizeOf(state.rules).K - 1;
      if (!same) continue;
      for (const x of v.cells) if (!u.cells.includes(x)) u.cells.push(x);
      u.places.push(...v.places);
      found.splice(b, 1);
      b = a;                                           // набор клеток вырос — проверяем заново
    }
  }
  return found;
}

export function score(state) {
  const n = [0, 0];
  for (const f of countedFours(state)) n[f.player]++;
  return n;
}

// ---------- линии времени ----------
export const lineEnd = line => line.start + line.boards.length - 1;
export const latest = line => line.boards[line.boards.length - 1];
export const boardAt = (line, t) => line.boards[t - line.start];
export const boardFull = board => board.every(col => col.length >= byWidth(board).H);

export function isActive(state, line) {
  return line.owner === null || line.num <= state.created[1 - line.owner] + state.rules.branchLimit;
}

export function presentTime(state) {
  return Math.min(...state.lines.filter(l => isActive(state, l)).map(lineEnd));
}

// ---------- состояние ----------
export function createState(rules = {}) {
  return {
    rules: { ...DEFAULT_RULES, ...rules },
    lines: [{ start: 0, boards: [emptyBoard(rules)], owner: null, num: 0, from: null }],
    player: 0,                  // чей ход: 0 (красные) или 1 (синие)
    turns: 0,                   // сделано полуходов
    pairs: [null, null],        // активная пара: { ids:[a,b], placedAt, at:[{line,t,col,row}] }
    charges: Array(2).fill((rules.charges ?? DEFAULT_RULES.charges)),
    created: [0, 0],            // сколько веток создал каждый
    nextDisc: 0,
    winner: null,               // 0, 1 или 'draw'
    reason: null,               // 'fours' | 'limit' | 'full'
  };
}

export function cloneState(s) {
  return {
    ...s,
    lines: s.lines.map(l => ({ ...l, boards: l.boards.slice() })),   // сами доски не меняются на месте
    pairs: s.pairs.slice(),
    charges: s.charges.slice(),
    created: s.created.slice(),
  };
}

function drop(board, col, ch) {
  if (col < 0 || col >= board.length || board[col].length >= byWidth(board).H) return null;
  const b = board.slice();
  b[col] += ch;
  return b;
}

// ---------- ход игрока ----------
// Ход собирается из действий, пока игрок не нажмёт «подтвердить»:
//   { type: 'chip', line, col }
//   { type: 'pair', targets: [ {line, t, col}, {line, t, col} ] }
//   { type: 'observe', keep: 0 | 1 }
export class Turn {
  constructor(base) {
    if (base.winner !== null) throw new IllegalMove('Партия уже окончена');
    this.base = base;
    this.actions = [];
    this.state = cloneState(base);
    this.startEnds = base.lines.map(lineEnd);
    const present = presentTime(base);
    this.startMandatory = [];
    this.startOptional = [];
    this.startFull = [];
    base.lines.forEach((l, i) => {
      if (lineEnd(l) % 2 !== base.player) return;
      if (boardFull(latest(l))) { this.startFull.push(i); return; }
      if (lineEnd(l) === present && isActive(base, l)) this.startMandatory.push(i);
      else this.startOptional.push(i);
    });
    this.observed = false;
  }

  // На доске этой линии в этот ход ещё не ходили, и там сейчас наш ход.
  canMoveOn(i) {
    const l = this.state.lines[i];
    return !this.observed && i < this.startEnds.length && lineEnd(l) === this.startEnds[i] &&
      lineEnd(l) % 2 === this.state.player && !boardFull(latest(l));
  }

  // Обязательные доски, на которых ещё нужно сходить.
  pending() {
    if (this.observed) return [];
    let list = this.startMandatory;
    if (this.state.rules.release) {
      // как в 5D Chess: «настоящее» пересчитывается по ходу дела
      const present = presentTime(this.state);
      list = list.filter(i => lineEnd(this.state.lines[i]) === present);
    }
    return list.filter(i => this.canMoveOn(i));
  }

  canObserve() {
    const s = this.state, pair = this.base.pairs[s.player];
    if (this.observed || !pair || !s.pairs[s.player]) return false;
    if (this.base.rules.observeDelay && this.base.turns - pair.placedAt <= 2) return false;
    if (s.rules.observe === 'instead') return this.actions.length === 0;
    // 'after': все обязательные сделаны, необязательных ходов нет
    return this.pending().length === 0 && this.actions.every(a => this.touchedOnlyMandatory(a));
  }

  touchedOnlyMandatory(a) {
    return a.type !== 'chip' || this.startMandatory.includes(a.line);
  }

  canPlacePair() {
    const s = this.state, p = s.player;
    return !this.observed && !s.pairs[p] && s.charges[p] > 0;
  }

  // Все доски, куда можно поставить диск пары: [{line, t}].
  discTargets() {
    if (!this.canPlacePair()) return [];
    const s = this.state, out = [];
    this.startEnds.forEach((end, i) => {
      const l = s.lines[i];
      for (let t = l.start; t <= end; t++) {
        if (t % 2 !== s.player) continue;
        if (s.rules.pdepth && end - t > s.rules.pdepth) continue;
        if (t === end && lineEnd(l) !== end) continue;   // на этой доске уже сходили
        if (!boardFull(boardAt(l, t))) out.push({ line: i, t });
      }
    });
    return out;
  }

  apply(action) {
    const next = cloneState(this.state);
    if (action.type === 'chip') this.applyChip(next, action);
    else if (action.type === 'pair') this.applyPair(next, action);
    else if (action.type === 'observe') this.applyObserve(next, action);
    else throw new IllegalMove('Неизвестное действие');
    this.state = next;
    this.actions.push(structuredClone(action));
    if (action.type === 'observe') this.observed = true;
    return this;
  }

  applyChip(s, { line, col }) {
    if (!this.canMoveOn(line)) throw new IllegalMove('На эту доску сейчас ходить нельзя');
    const l = s.lines[line];
    const b = drop(latest(l), col, CHIPS[s.player]);
    if (!b) throw new IllegalMove('Столбец заполнен');
    l.boards.push(b);
  }

  applyPair(s, { targets }) {
    const p = s.player;
    if (!this.canPlacePair()) throw new IllegalMove('Сейчас нельзя поставить пару');
    if (!Array.isArray(targets) || targets.length !== 2) throw new IllegalMove('В паре два диска');
    const allowed = this.discTargets();
    const ids = [String.fromCharCode(0x100 + s.nextDisc), String.fromCharCode(0x101 + s.nextDisc)];
    const groups = new Map();
    targets.forEach((tg, k) => {
      if (!allowed.some(a => a.line === tg.line && a.t === tg.t)) throw new IllegalMove('Сюда диск поставить нельзя');
      const key = tg.line + ':' + tg.t;
      if (!groups.has(key)) groups.set(key, { line: tg.line, t: tg.t, discs: [] });
      groups.get(key).discs.push({ col: tg.col, k });
    });
    const at = [null, null], ready = [];
    for (const g of groups.values()) {
      let board = boardAt(s.lines[g.line], g.t);
      for (const { col, k } of g.discs) {
        const row = board[col]?.length;
        board = drop(board, col, ids[k]);
        if (!board) throw new IllegalMove('Столбец заполнен');
        at[k] = { col, row };
      }
      ready.push({ ...g, board });
    }
    for (const g of ready) {
      const l = s.lines[g.line];
      let lineIndex = g.line;
      if (g.t === lineEnd(l)) l.boards.push(g.board);
      else {
        s.created[p] += 1;
        s.lines.push({ start: g.t + 1, boards: [g.board], owner: p, num: s.created[p], from: { line: g.line, t: g.t } });
        lineIndex = s.lines.length - 1;
      }
      for (const { k } of g.discs) Object.assign(at[k], { line: lineIndex, t: g.t + 1, fromLine: g.line });
    }
    s.pairs[p] = { ids, placedAt: s.turns, at };
    s.charges[p] -= 1;
    s.nextDisc += 2;
  }

  applyObserve(s, { keep }) {
    const p = s.player;
    if (!this.canObserve()) throw new IllegalMove('Сейчас наблюдать нельзя');
    if (keep !== 0 && keep !== 1) throw new IllegalMove('Выберите диск');
    const win = s.pairs[p].ids[keep], lose = s.pairs[p].ids[1 - keep];
    for (const l of s.lines) {
      l.boards = l.boards.map(b => b.some(c => c.includes(win) || c.includes(lose))
        ? b.map(c => c.replaceAll(win, CHIPS[p]).replaceAll(lose, ''))
        : b);
    }
    s.pairs[p] = null;
  }

  canSubmit() {
    return this.observed || this.pending().length === 0;
  }

  // Завершить ход и получить новое состояние.
  submit() {
    if (!this.canSubmit()) throw new IllegalMove('Сначала сходите на всех обязательных досках');
    const s = cloneState(this.state);
    if (this.observed) {
      for (const i of this.startMandatory) {
        const l = s.lines[i];
        if (lineEnd(l) === this.startEnds[i]) l.boards.push(latest(l));
      }
    }
    // заполненные доски, стоящие в настоящем, пропускаются сами
    this.startEnds.forEach((end, i) => {
      const l = s.lines[i];
      if (lineEnd(l) === end && end % 2 === s.player && (boardFull(latest(l)) || this.startFull.includes(i))) l.boards.push(latest(l));
    });
    finishTurn(s, this.observed);
    return s;
  }
}

function finishTurn(s, observed) {
  const [x, o] = score(s);
  if ((s.rules.check === 'turn' || observed) && Math.abs(x - o) >= s.rules.margin) {
    s.winner = x > o ? 0 : 1;
    s.reason = 'fours';
  }
  s.turns += 1;
  s.player = 1 - s.player;
  const stuck = s.lines.every(l => boardFull(latest(l)));
  if (s.winner === null && (stuck || s.turns >= s.rules.maxTurns)) {
    s.winner = x > o ? 0 : o > x ? 1 : 'draw';
    s.reason = stuck ? 'full' : 'limit';
  }
}

// ---------- партия целиком ----------
// История — список ходов: { actions: [...] } или { swap: true }.
export const canSwap = (rules, history) => rules.swap && history.length === 1 && !history[0].swap;
export const isSwapped = history => history.some(e => e.swap);

export function applyEntry(state, history, entry) {
  if (entry.swap) {
    if (!canSwap(state.rules, history)) throw new IllegalMove('Обмен сейчас невозможен');
    return state;                       // позиция не меняется, игроки меняются цветами
  }
  const turn = new Turn(state);
  for (const a of entry.actions) turn.apply(a);
  return turn.submit();
}

export function replay(rules, history) {
  let state = createState(rules);
  const done = [];
  for (const entry of history) {
    state = applyEntry(state, done, entry);
    done.push(entry);
  }
  return state;
}

// Короткая подпись состояния, чтобы заметить расхождение между игроками.
export function stateHash(s) {
  const text = JSON.stringify([s.lines.map(l => [l.start, l.boards, l.owner]), s.player, s.turns, s.charges, s.winner]);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
