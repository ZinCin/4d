// Отрисовка мультивселенной в SVG. Ничего не знает о сети и кнопках.
import { sizeOf, lineEnd, boardAt, isActive, presentTime, countedFours } from './engine.js';

const PITCH = 17.5, PAD = 3.5;
// Размеры зависят от режима поля и выставляются перед каждой отрисовкой.
let W, H, MX, MY;
export let BOARD_W, BOARD_H, CELL_W, CELL_H;  // клетка сетки (время × линия)
function setSize(rules) {
  ({ W, H } = sizeOf(rules));
  BOARD_W = W * PITCH + PAD * 2;
  BOARD_H = H * PITCH + PAD * 2;
  CELL_W = BOARD_W + 22.5;
  CELL_H = BOARD_H + 20;
  MX = (CELL_W - BOARD_W) / 2;
  MY = (CELL_H - BOARD_H) / 2;
}
setSize();

export const COLORS = ['#f4604e', '#3ea0ef'];
export const NAMES = ['красные', 'синие'];
const BOARD_COLOR = '#312a78', HOLE = '#fdfdfb';

// Ветки красных уходят вниз, синих — вверх (как стороны в 5D Chess).
export function lineRows(state) {
  const used = [0, 0];
  return state.lines.map(l => {
    if (l.owner === null) return 0;
    used[l.owner] += 1;
    return l.owner === 0 ? used[0] : -used[1];
  });
}

export const boardXY = (rows, line, t) => [t * CELL_W + MX, rows[line] * CELL_H + MY];
const holeXY = (bx, by, c, r) => [bx + PAD + c * PITCH + PITCH / 2, by + PAD + (H - 1 - r) * PITCH + PITCH / 2];

function discMap(state) {
  const map = new Map();
  state.pairs.forEach((pair, p) => pair?.ids.forEach((id, k) => map.set(id, { p, k })));
  return map;
}

function piece(cx, cy, ch, discs, extra = '') {
  if (ch === 'X' || ch === 'O') {
    return `<circle cx="${cx}" cy="${cy}" r="7.8" fill="${COLORS[ch === 'X' ? 0 : 1]}" ${extra}/>`;
  }
  const d = discs.get(ch);
  if (!d) return '';
  return `<g ${extra}><circle cx="${cx}" cy="${cy}" r="7.8" fill="${COLORS[d.p]}" fill-opacity="0.85"/>` +
    `<circle cx="${cx}" cy="${cy}" r="6" fill="none" stroke="#fff" stroke-width="1.3" stroke-dasharray="2.6 2.1"/>` +
    `<text x="${cx}" y="${cy + 3}" font-size="10" font-weight="800" text-anchor="middle" fill="#fff">${d.k + 1}</text></g>`;
}

/**
 * view = {
 *   marks:   Map "line:t" -> 'must' | 'may' | 'past' | 'target' — рамки досок
 *   changed: Set "line:t" — доски, изменённые соперником
 *   hits:    Map "line:t" -> цвет призрачной фишки         — столбцы, по которым можно щёлкнуть
 *   observe: номер игрока, чьи диски можно щёлкнуть (или null)
 *   ghost:   {line, t, col} — уже выбранный первый диск пары
 *   fresh:   Set "line:t:c:r" — что появилось за последний ход (белое колечко)
 *   obs:     следы наблюдения {marks, arrows, color}
 *   fours:   показывать засчитанные четвёрки
 *   present: показывать линию настоящего
 * }
 */
export function renderWorld(state, view = {}) {
  setSize(state.rules);
  const rows = lineRows(state);
  const discs = discMap(state);
  const marks = view.marks || new Map(), hits = view.hits || new Map();
  const tMax = Math.max(...state.lines.map(lineEnd));
  const rowMin = Math.min(...rows), rowMax = Math.max(...rows);
  const out = [];

  // клетчатый фон
  for (let t = -3; t <= tMax + 4; t++) {
    for (let row = rowMin - 3; row <= rowMax + 3; row++) {
      out.push(`<rect x="${t * CELL_W}" y="${row * CELL_H}" width="${CELL_W}" height="${CELL_H}" fill="${(t + row) & 1 ? '#f6f5f1' : '#fffef9'}"/>`);
    }
  }

  // стрелки внутри линий и ветвления
  state.lines.forEach((l, i) => {
    for (let t = l.start; t < lineEnd(l); t++) {
      const [x, y] = boardXY(rows, i, t);
      const y0 = y + BOARD_H / 2, x0 = x + BOARD_W + 1, x1 = x + CELL_W - 2;
      out.push(`<path d="M${x0} ${y0 - 3}H${x1 - 8}V${y0 - 8}L${x1} ${y0}L${x1 - 8} ${y0 + 8}V${y0 + 3}H${x0}Z" fill="#c9c4e4"/>`);
    }
    if (l.from) {
      const [sx, sy] = boardXY(rows, l.from.line, l.from.t);
      const [nx, ny] = boardXY(rows, i, l.start);
      const down = rows[i] > rows[l.from.line];
      const x0 = sx + BOARD_W / 2, y0 = down ? sy + BOARD_H : sy;
      const x1 = nx - 3, y1 = ny + BOARD_H / 2;
      const color = COLORS[l.owner];
      out.push(`<path d="M${x0} ${y0}C${x0} ${y1} ${x0} ${y1} ${x1 - 7} ${y1}" fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="7"/>` +
        `<path d="M${x1 - 10} ${y1 - 9}L${x1 + 2} ${y1}L${x1 - 10} ${y1 + 9}Z" fill="${color}" fill-opacity="0.75"/>`);
    }
  });

  // линия настоящего
  const present = presentTime(state);
  if (view.present !== false && state.winner === null) {
    const x = present * CELL_W + CELL_W / 2 - 14;
    out.push(`<rect x="${x}" y="${(rowMin - 3) * CELL_H}" width="28" height="${(rowMax - rowMin + 7) * CELL_H}" fill="#7a5cc4" fill-opacity="0.16" pointer-events="none"/>`);
  }

  // подписи времени
  for (let t = 0; t <= tMax; t++) {
    const x = t * CELL_W + CELL_W / 2, y = rowMin * CELL_H - 10;
    out.push(`<circle cx="${x - 30}" cy="${y - 4}" r="5" fill="${COLORS[t % 2]}"/>` +
      `<text x="${x - 20}" y="${y}" font-size="12" fill="#77748c">${t === present && state.winner === null ? 'настоящее · ' : ''}t${t}</text>`);
  }

  // доски
  state.lines.forEach((l, i) => {
    const active = isActive(state, l);
    for (let t = l.start; t <= lineEnd(l); t++) {
      const key = i + ':' + t;
      const [x, y] = boardXY(rows, i, t);
      const board = boardAt(l, t);
      const mark = marks.get(key);
      const past = t < lineEnd(l);
      out.push(`<g class="board${past ? ' past' : ''}" opacity="${active ? 1 : 0.5}">`);
      if (mark === 'must') out.push(`<rect x="${x - 6}" y="${y - 6}" width="${BOARD_W + 12}" height="${BOARD_H + 12}" rx="11" fill="none" stroke="#f2b21d" stroke-width="4"/>`);
      if (view.changed?.has(key)) out.push(`<rect class="pulse-fill" x="${x - 10}" y="${y - 10}" width="${BOARD_W + 20}" height="${BOARD_H + 20}" rx="14" fill="#38c6e0" fill-opacity="0.6"/>`);
      if (mark === 'past') out.push(`<rect x="${x - 4}" y="${y - 4}" width="${BOARD_W + 8}" height="${BOARD_H + 8}" rx="9" fill="none" stroke="#7a5cc4" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 7"/>`);
      if (mark === 'may') out.push(`<rect x="${x - 5}" y="${y - 5}" width="${BOARD_W + 10}" height="${BOARD_H + 10}" rx="10" fill="none" stroke="#9a93c9" stroke-width="3" stroke-dasharray="9 6"/>`);
      if (mark === 'target') out.push(`<rect x="${x - 4}" y="${y - 4}" width="${BOARD_W + 8}" height="${BOARD_H + 8}" rx="9" fill="none" stroke="#2fb380" stroke-width="3"/>`);
      out.push(`<rect x="${x}" y="${y}" width="${BOARD_W}" height="${BOARD_H}" rx="6" fill="${BOARD_COLOR}"/>`);
      const ghost = view.ghost && view.ghost.line === i && view.ghost.t === t ? view.ghost : null;
      for (let c = 0; c < W; c++) {
        for (let r = 0; r < H; r++) {
          const [cx, cy] = holeXY(x, y, c, r);
          out.push(`<circle cx="${cx}" cy="${cy}" r="7.8" fill="${HOLE}"/>`);
          const ch = board[c][r];
          if (ch) {
            const d = discs.get(ch);
            const clickable = d && view.observe === d.p;
            out.push(piece(cx, cy, ch, discs, clickable ? `class="pick" data-keep="${d.k}"` : ''));
            if (view.fresh?.has(`${i}:${t}:${c}:${r}`)) {
              out.push(`<circle cx="${cx}" cy="${cy}" r="9" fill="none" stroke="#fff" stroke-width="1.8" pointer-events="none"/>`);
            }
          }
        }
        if (ghost && ghost.col === c && board[c].length < H) {
          const [cx, cy] = holeXY(x, y, c, board[c].length);
          out.push(`<circle cx="${cx}" cy="${cy}" r="7.8" fill="${COLORS[state.player]}" fill-opacity="0.6" stroke="#fff" stroke-dasharray="2.6 2.1"/>`);
        }
      }
      if (hits.has(key)) {
        for (let c = 0; c < W; c++) {
          const height = board[c].length + (ghost && ghost.col === c ? 1 : 0);
          if (height >= H) continue;
          const [cx, cy] = holeXY(x, y, c, height);
          out.push(`<g class="hit" data-line="${i}" data-t="${t}" data-col="${c}">` +
            `<rect x="${x + PAD + c * PITCH}" y="${y}" width="${PITCH}" height="${BOARD_H}" fill="#fff" fill-opacity="0"/>` +
            `<circle class="ghost" cx="${cx}" cy="${cy}" r="7.8" fill="${hits.get(key)}"/></g>`);
        }
      }
      out.push('</g>');
    }
    if (!active) {
      const [x, y] = boardXY(rows, i, l.start);
      out.push(`<text x="${x}" y="${y + BOARD_H + 11}" font-size="11" fill="#77748c">неактивная линия</text>`);
    }
  });

  // следы наблюдения: кто стал фишкой, откуда диск исчез
  if (view.obs) {
    const { marks: list, arrows, color } = view.obs;
    const boards = new Set();
    for (const m of list) {
      const [bx, by] = boardXY(rows, m.line, m.t);
      const [cx, cy] = holeXY(bx, by, m.c, m.r);
      boards.add(m.line + ':' + m.t);
      if (m.kind === 'kept') {
        out.push(`<circle class="pulse" cx="${cx}" cy="${cy}" r="10.5" fill="none" stroke="#ffd23f" stroke-width="3" pointer-events="none"/>`);
      } else {
        out.push(`<g pointer-events="none"><circle cx="${cx}" cy="${cy}" r="8.6" fill="none" stroke="#c9c4e4" stroke-width="1.6" stroke-dasharray="3 2.4"/>` +
          `<path d="M${cx - 5} ${cy - 5}L${cx + 5} ${cy + 5}M${cx + 5} ${cy - 5}L${cx - 5} ${cy + 5}" stroke="#111" stroke-width="4.5" stroke-linecap="round"/>` +
          `<path d="M${cx - 5} ${cy - 5}L${cx + 5} ${cy + 5}M${cx + 5} ${cy - 5}L${cx - 5} ${cy + 5}" stroke="#fff" stroke-width="2" stroke-linecap="round"/></g>`);
      }
    }
    for (const key of boards) {
      const [line, t] = key.split(':').map(Number);
      const [bx, by] = boardXY(rows, line, t);
      const x = bx + BOARD_W - 2, y = by + 2;
      out.push(`<g pointer-events="none"><circle cx="${x}" cy="${y}" r="10" fill="#fff" stroke="${color}" stroke-width="2"/>` +
        `<path d="M${x - 7} ${y}q7 -8 14 0q-7 8 -14 0z" fill="none" stroke="#312a78" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="2.2" fill="#312a78"/></g>`);
    }
    for (const a of arrows) {
      const [ax, ay] = holeXY(...boardXY(rows, a.from.line, a.from.t), a.from.c, a.from.r);
      const [bx, by] = holeXY(...boardXY(rows, a.to.line, a.to.t), a.to.c, a.to.r);
      const mx = (ax + bx) / 2, my = Math.min(ay, by) - 46;
      const angle = Math.atan2(by - my, bx - mx) * 180 / Math.PI;
      out.push(`<g pointer-events="none"><path d="M${ax} ${ay}Q${mx} ${my} ${bx} ${by}" fill="none" stroke="${color}" stroke-width="3.5" stroke-dasharray="7 4"/>` +
        `<path d="M0 0L-12 -6L-12 6Z" transform="translate(${bx} ${by}) rotate(${angle})" fill="${color}" stroke="#fff" stroke-width="1"/></g>`);
    }
  }

  // связь двух дисков пары
  state.pairs.forEach((pair, p) => {
    if (!pair) return;
    const pts = pair.at.map((a, k) => {
      const board = boardAt(state.lines[a.line], a.t);
      const col = board.findIndex(s => s.includes(pair.ids[k]));
      if (col < 0) return null;
      const [bx, by] = boardXY(rows, a.line, a.t);
      return holeXY(bx, by, col, board[col].indexOf(pair.ids[k]));
    });
    if (!pts[0] || !pts[1]) return;
    const [[ax, ay], [bx, by]] = pts;
    const mx = (ax + bx) / 2, my = (ay + by) / 2 - 36;
    out.push(`<path d="M${ax} ${ay}Q${mx} ${my} ${bx} ${by}" fill="none" stroke="${COLORS[p]}" stroke-width="2" stroke-dasharray="5 4" pointer-events="none"/>`);
  });

  // четвёрки: золотая черта — засчитана, белый пунктир — повтор той же самой
  if (view.fours !== false) {
    for (const four of countedFours(state)) {
      four.places.forEach((place, n) => {
        const [bx, by] = boardXY(rows, place.line, lineEnd(state.lines[place.line]));
        const sorted = place.cells.slice().sort((a, b) => a - b);
        const [x1, y1] = holeXY(bx, by, Math.floor(sorted[0] / H), sorted[0] % H);
        const [x2, y2] = holeXY(bx, by, Math.floor(sorted.at(-1) / H), sorted.at(-1) % H);
        out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-linecap="round" pointer-events="none" ` +
          (n === 0 ? 'stroke="#ffd23f" stroke-width="4.5"/>' : 'stroke="#fff" stroke-width="2.5" stroke-dasharray="4 5"/>'));
      });
    }
  }

  const bounds = {
    x: 0, y: rowMin * CELL_H - 24,
    w: (tMax + 1) * CELL_W, h: (rowMax - rowMin + 1) * CELL_H + 24,
  };
  return { svg: out.join(''), bounds, rows, present };
}
