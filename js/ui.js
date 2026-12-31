// Экран партии: доски, кнопки хода, перемещение по полю.
import { Turn, score, lineEnd, latest, boardAt } from './engine.js';
import { renderWorld, boardXY, BOARD_W, BOARD_H, CELL_W, COLORS, NAMES } from './render.js';
import { describeRules, words } from './rulesText.js';
import { beep, blink, stopBlink, isMuted, toggleMute } from './alert.js';

const $ = id => document.getElementById(id);
const dot = p => `<span class="dot" style="background:${COLORS[p]}"></span>`;

// Что появилось за последний ход: новые фишки и диски отмечаются точкой.
function freshPieces(prev, state) {
  const fresh = new Set();
  if (!prev) return fresh;
  state.lines.forEach((l, i) => {
    const old = prev.lines[i];
    const from = old ? lineEnd(old) + 1 : l.start;
    for (let t = from; t <= lineEnd(l); t++) {
      const parent = t > l.start ? boardAt(l, t - 1) : boardAt(state.lines[l.from.line], l.from.t);
      boardAt(l, t).forEach((col, c) => {
        for (let r = 0; r < col.length; r++) if (col[r] !== parent[c][r]) fresh.add(`${i}:${t}:${c}:${r}`);
      });
    }
  });
  return fresh;
}

// Что изменило наблюдение: сравниваем доски до и после.
function observation(prev, next, keep) {
  const who = prev.player, pair = prev.pairs[who];
  if (!pair) return null;
  const win = pair.ids[keep], lose = pair.ids[1 - keep];
  const marks = [];
  next.lines.forEach((l, i) => {
    const old = prev.lines[i];
    if (!old) return;
    for (let t = l.start; t <= lineEnd(l); t++) {
      // новые доски — копии последней старой
      boardAt(old, Math.min(t, lineEnd(old))).forEach((col, c) => {
        const k = col.indexOf(win), x = col.indexOf(lose);
        if (k >= 0) marks.push({ line: i, t, c, r: k - (x >= 0 && x < k ? 1 : 0), kind: 'kept' });
        if (x >= 0) marks.push({ line: i, t, c, r: x, kind: 'lost' });
      });
    }
  });
  // стрелка от исчезнувшего диска к оставшемуся — там, где их ставили
  const find = (k, id, kind) => {
    const a = pair.at[k];
    return marks.find(m => m.line === a.line && m.t === a.t && m.kind === kind);
  };
  const from = find(1 - keep, lose, 'lost'), to = find(keep, win, 'kept');
  return { marks, arrows: from && to ? [{ from, to }] : [], color: COLORS[who], who, keep };
}

function describe(prev, entry) {
  if (!entry) return '';
  if (entry.swap) return 'Прошлый ход: обмен цветами';
  const p = prev.player, parts = [];
  const chips = entry.actions.filter(a => a.type === 'chip').length;
  for (const a of entry.actions) {
    if (a.type === 'pair') {
      const past = a.targets.filter(t => t.t < lineEnd(prev.lines[t.line])).length;
      parts.push('пара дисков' + (past ? ` (в прошлое: ${past})` : ''));
    }
    if (a.type === 'observe') parts.push('наблюдение');
  }
  if (chips) parts.push(chips === 1 ? 'фишка' : `фишки ×${chips}`);
  return `Прошлый ход (${NAMES[p]}): ${parts.join(', ') || 'пропуск'}`;
}

export function createGameView({ onSubmit, onSwap, onSave, onNewGame, onLeave }) {
  const svg = $('field'), world = $('world');
  let model = null, turn = null, mode = 'chip', first = null, showFours = true;
  let pan = { x: 40, y: 200, k: 1 }, drag = null, needCenter = true, peek = false;

  // ---------- перемещение по полю ----------
  const applyPan = () => world.setAttribute('transform', `translate(${pan.x} ${pan.y}) scale(${pan.k})`);

  function center(force) {
    const rendered = renderInfo;
    if (!rendered) return;
    const state = turn ? turn.state : model.state;
    const { rows, present } = rendered;
    let lines = turn ? turn.pending() : [];
    if (!lines.length) lines = state.lines.map((l, i) => i).filter(i => lineEnd(state.lines[i]) === present);
    if (!lines.length) lines = [0];
    const w = svg.clientWidth, h = svg.clientHeight;
    const pts = lines.map(i => boardXY(rows, i, lineEnd(state.lines[i])));
    const visible = pts.every(([x, y]) => {
      const sx = x * pan.k + pan.x, sy = y * pan.k + pan.y;
      return sx > 260 && sy > 10 && sx + BOARD_W * pan.k < w - 80 && sy + BOARD_H * pan.k < h - 110;
    });
    if (visible && !force) return;
    const avgY = pts.reduce((s, p) => s + p[1] + BOARD_H / 2, 0) / pts.length;
    const maxX = Math.max(...pts.map(p => p[0] + BOARD_W / 2));
    pan.x = w / 2 + CELL_W * pan.k * 0.7 - maxX * pan.k;
    pan.y = h / 2 - avgY * pan.k;
    applyPan();
  }

  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false, target: e.target };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (drag.moved) { pan.x = drag.px + dx; pan.y = drag.py + dy; applyPan(); }
  });
  svg.addEventListener('pointerup', () => {
    if (drag && !drag.moved) click(drag.target);
    drag = null;
  });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const k = Math.min(2.2, Math.max(0.3, pan.k * Math.exp(-e.deltaY * 0.0012)));
    const rect = svg.getBoundingClientRect(), mx = e.clientX - rect.left, my = e.clientY - rect.top;
    pan.x = mx - (mx - pan.x) * (k / pan.k);
    pan.y = my - (my - pan.y) * (k / pan.k);
    pan.k = k;
    applyPan();
  }, { passive: false });
  svg.addEventListener('dblclick', e => { if (!e.target.closest('.board')) center(true); });

  // ---------- действия ----------
  function click(target) {
    if (!turn || peek) return;
    const pick = target.closest('.pick');
    if (pick && mode === 'observe') return act({ type: 'observe', keep: Number(pick.dataset.keep) });
    const hit = target.closest('.hit');
    if (!hit) return;
    const spot = { line: Number(hit.dataset.line), t: Number(hit.dataset.t), col: Number(hit.dataset.col) };
    if (mode === 'chip') act({ type: 'chip', line: spot.line, col: spot.col });
    else if (mode === 'pair') {
      if (!first) { first = spot; render(); }
      else act({ type: 'pair', targets: [first, spot] });
    }
  }

  function act(action) {
    peek = false;
    toast = '';
    try {
      turn.apply(action);
      mode = 'chip';
      first = null;
    } catch (err) {
      flash(err.message);
    }
    render();
  }

  function undo() {
    if (!turn) return;
    if (first) first = null;
    else if (mode !== 'chip') mode = 'chip';
    else {
      const actions = turn.actions.slice(0, -1);
      turn = new Turn(model.state);
      for (const a of actions) turn.apply(a);
    }
    render();
  }

  function submit() {
    if (peek) return;
    if (!turn || first || !turn.canSubmit() || !model.connected) return;
    onSubmit(turn.actions.slice(), turn.submit());
  }

  function setMode(next) {
    if (!turn) return;
    first = null;
    mode = mode === next ? 'chip' : next;
    render();
  }

  let flashTimer = 0, flashText = '';
  function flash(text) {
    flashText = text;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashText = ''; render(); }, 2500);
  }

  $('mode-chip').onclick = () => { first = null; mode = 'chip'; render(); };
  $('mode-pair').onclick = () => setMode('pair');
  $('mode-observe').onclick = () => setMode('observe');
  $('btn-submit').onclick = submit;
  $('btn-ready').onclick = submit;
  $('toast').onclick = () => { toast = ''; render(); };
  $('btn-sound').onclick = () => { toggleMute(); render(); };
  $('btn-undo').onclick = undo;
  $('btn-fours').onclick = () => { showFours = !showFours; render(); };
  $('btn-rules').onclick = () => {
    $('rules-list').innerHTML = describeRules(model.rules).map(r =>
      `<dt>${r.title}: <b class="${r.changed ? 'changed' : ''}">${r.value}</b></dt><dd>${r.help}</dd>`).join('');
    $('rules-dialog').showModal();
  };
  $('btn-save').onclick = () => onSave();
  $('btn-new').onclick = () => { if (model.state.winner !== null || confirm('Начать новую партию? Текущая не сохранится сама.')) onNewGame(); };
  $('btn-leave').onclick = () => onLeave();
  $('btn-peek').onclick = () => { peek = !peek; render(); };
  $('btn-copy').onclick = () => {
    const link = location.href.split('#')[0] + '#' + model.code;
    navigator.clipboard.writeText(link).then(() => flash('Ссылка скопирована'), () => flash(link)).finally(render);
  };
  $('banner').addEventListener('click', e => {
    const what = e.target.dataset.what;
    if (what === 'swap') onSwap();
    if (what === 'save') onSave();
    if (what === 'new') onNewGame();
    if (what === 'close') { bannerHidden = true; render(); }
  });
  document.addEventListener('keydown', e => {
    if (!model || $('game').hidden || $('rules-dialog').open) return;
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape' || e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ')) { e.preventDefault(); undo(); }
    else if (e.key === '1') $('mode-chip').click();
    else if (e.key === '2') !$('mode-pair').disabled && setMode('pair');
    else if (e.key === '3') !$('mode-observe').disabled && setMode('observe');
    else if (e.key === ' ') { e.preventDefault(); center(true); }
  });

  // ---------- отрисовка ----------
  let renderInfo = null, bannerHidden = false, toast = '';

  // Соперник сходил: звук, всплывающее сообщение и мигающая вкладка.
  function announce() {
    const myTurn = model.state.winner === null;
    const what = model.lastEntry?.swap ? 'Соперник забрал первый ход себе' : describe(model.previous || model.state, model.lastEntry).replace(/^Прошлый ход \([^)]*\)/, 'Соперник сходил');
    // при предложении обмена уже есть своё окно
    toast = !myTurn || model.canSwap ? '' : `<b>Ваш ход!</b> ${what}.`;
    beep();
    blink(myTurn ? 'Ваш ход' : 'Партия окончена');
  }

  function hint(state, view) {
    if (flashText) return flashText;
    if (!model.connected) return model.status;
    if (state.winner !== null) return 'Партия окончена.';
    if (!turn) return 'Ход соперника…';
    if (first) return 'Поставьте второй диск пары (зелёные рамки).';
    if (mode === 'pair') return 'Квантовая пара: поставьте первый диск на любую доску в зелёной рамке, можно в прошлое.';
    if (mode === 'observe') return 'Наблюдение: щёлкните по своему диску (1 или 2), который станет фишкой.';
    const left = turn.pending().length;
    if (left) return `Ваш ход: сходите на досках в жёлтой рамке (осталось ${left}).`;
    if (turn.observed) return 'Подтвердите наблюдение ✓ или отмените ↺.';
    const extra = view.lines.some((l, i) => turn.canMoveOn(i)) ? ' Можно ещё сходить на досках в пунктирной рамке.' : '';
    return 'Подтвердите ход ✓ (Enter).' + extra;
  }

  function render() {
    if (!model) return;
    const state = model.state, view = turn ? turn.state : state;
    const marks = new Map(), hits = new Map();
    if (turn && !turn.observed) {
      if (mode === 'pair') {
        for (const { line, t } of turn.discTargets()) {
          marks.set(line + ':' + t, 'target');
          hits.set(line + ':' + t, COLORS[view.player]);
        }
      } else {
        const pending = new Set(turn.pending());
        view.lines.forEach((l, i) => {
          if (!turn.canMoveOn(i)) return;
          const key = i + ':' + lineEnd(l);
          marks.set(key, pending.has(i) ? 'must' : 'may');
          if (mode === 'chip') hits.set(key, COLORS[view.player]);
        });
        // прошлое своей чётности: фишку туда нельзя, а квантовый диск можно
        for (const { line, t } of turn.discTargets()) {
          const key = line + ':' + t;
          if (!marks.has(key)) marks.set(key, 'past');
        }
      }
    }
    const fresh = freshPieces(turn && turn.actions.length ? model.state : model.previous, view);
    // пока вы не начали ходить, доски, изменённые соперником, подсвечены
    const changed = new Set(turn && !turn.actions.length ? [...fresh].map(k => k.split(':', 2).join(':')) : []);
    // наблюдение: в своём ещё не отправленном ходе или в прошлом ходе
    let obs = null, obsBase = null;
    const mine = turn?.actions.find(a => a.type === 'observe');
    if (mine) { obsBase = model.state; obs = observation(obsBase, view, mine.keep); }
    else if (!turn?.actions.length && model.previous) {
      const last = model.lastEntry?.actions?.find(a => a.type === 'observe');
      if (last) { obsBase = model.previous; obs = observation(obsBase, view, last.keep); }
    }
    if (!obs) peek = false;
    $('observe-note').hidden = !obs;
    if (obs) {
      const by = obs.who === model.myColor ? 'Вы наблюдали' : `Наблюдают ${NAMES[obs.who]}`;
      $('observe-text').textContent = peek ? 'Так поле выглядело до наблюдения.'
        : `${by}: диск ${obs.keep + 1} стал фишкой, диск ${2 - obs.keep} исчез со всех досок.`;
      $('btn-peek').textContent = peek ? 'Вернуться' : 'Показать как было';
    }
    $('last-move').textContent = describe(model.previous || model.state, model.lastEntry);
    renderInfo = renderWorld(peek ? obsBase : view, peek ? { fours: showFours } : {
      obs, changed,
      marks, hits, fresh, ghost: first, fours: showFours,
      observe: turn && mode === 'observe' ? model.myColor : null,
    });
    world.innerHTML = renderInfo.svg;
    applyPan();

    // панель слева
    const [r, b] = score(view);
    $('room-code').textContent = model.code;
    $('conn').className = 'conn ' + (model.connected ? 'on' : 'off');
    $('conn').title = model.status;
    $('you').innerHTML = `Вы: ${dot(model.myColor)} ${NAMES[model.myColor]}`;
    $('whose').textContent = state.winner !== null ? 'Партия окончена' : state.player === model.myColor ? 'Ваш ход' : 'Ход соперника';
    $('whose').className = !model.state.winner && state.player === model.myColor ? 'mine' : '';
    $('score').innerHTML = `${words('Четвёрки', state.rules)}: ${dot(0)} <b>${r}</b> : <b>${b}</b> ${dot(1)} <small>нужен перевес ${state.rules.margin}</small>`;
    const pips = p => state.rules.charges > 6 ? (view.pairs[p] ? '● на поле' : '∞') : '●'.repeat(view.charges[p]) + '○'.repeat(state.rules.charges - view.charges[p]);
    $('pairs').innerHTML = `Пары: <span style="color:${COLORS[0]}">${pips(0)}</span> <span style="color:${COLORS[1]}">${pips(1)}</span>`;
    $('counter').textContent = `Полуход ${state.turns + (state.winner === null ? 1 : 0)} из ${state.rules.maxTurns}`;
    $('btn-new').hidden = model.role !== 'host';

    // кнопки
    const canAct = !!turn;
    $('mode-chip').disabled = !canAct || turn.observed;
    $('mode-pair').disabled = !canAct || !turn.canPlacePair() || !turn.discTargets().length;
    $('mode-observe').disabled = !canAct || !turn.canObserve();
    for (const m of ['chip', 'pair', 'observe']) $('mode-' + m).classList.toggle('selected', canAct && mode === m);
    $('mode-observe').title = observeTitle();
    $('btn-submit').disabled = !canAct || !!first || !turn.canSubmit() || !model.connected;
    $('btn-submit').classList.toggle('ready', !$('btn-submit').disabled && turn.actions.length > 0);
    $('btn-undo').disabled = !canAct || (!first && mode === 'chip' && !turn.actions.length);
    if (peek) for (const id of ['mode-chip', 'mode-pair', 'mode-observe', 'btn-submit']) $(id).disabled = true;
    $('btn-fours').classList.toggle('selected', showFours);
    $('hint').textContent = hint(state, view);
    // крупная кнопка, чтобы не забывать подтверждать ход
    const ready = canAct && turn.actions.length > 0 && !first && mode === 'chip' && !peek && model.connected && turn.canSubmit();
    $('btn-ready').hidden = !ready;
    if (!canAct && model.state.winner !== null) toast = '';
    $('toast').innerHTML = toast;
    $('toast').hidden = !toast;
    $('btn-sound').textContent = isMuted() ? 'звук: выкл' : 'звук: вкл';
    $('legend').hidden = !canAct;
    banner(state);
  }

  function observeTitle() {
    const base = 'Наблюдение (3)';
    if (!turn) return base;
    const p = model.myColor, pair = model.state.pairs[p];
    if (!pair) return base + ': у вас нет пары на поле';
    if (model.rules.observeDelay && model.state.turns - pair.placedAt <= 2) return base + ': пару можно наблюдать только со следующего хода';
    if (!turn.canObserve()) return base + (model.rules.observe === 'after' ? ': сначала сходите на обязательных досках' : ': отмените уже сделанные ходы');
    return base;
  }

  function banner(state) {
    let html = '';
    if (state.winner !== null && !bannerHidden) {
      const why = { fours: 'по перевесу в четвёрках', limit: 'по лимиту ходов', full: 'все доски заполнены' }[state.reason];
      const [r, b] = score(state);
      const title = state.winner === 'draw' ? 'Ничья' : state.winner === model.myColor ? 'Вы победили!' : 'Победил соперник';
      html = `<h2>${title}</h2><p>${state.winner === 'draw' ? '' : NAMES[state.winner] + ', '}${words(why, state.rules)}. Счёт ${r} : ${b}.</p>` +
        `<button data-what="save">Сохранить партию</button>` +
        (model.role === 'host' ? '<button data-what="new">Новая партия</button>' : '') +
        '<button data-what="close">Посмотреть поле</button>';
    } else if (turn && model.canSwap) {
      html = `<p>Соперник сделал первый ход. Можно забрать его себе: вы станете красными, а он будет отвечать за синих.</p>` +
        `<button data-what="swap">Забрать ход соперника</button><p><small>Или просто сделайте свой ход.</small></p>`;
    }
    $('banner').innerHTML = html;
    $('banner').hidden = !html;
    $('banner').className = state.winner === null ? 'offer' : 'result';
  }

  return {
    update(next) {
      // ход соперника: ходов стало больше, а до этого очередь была не наша
      const news = model && next.moves > model.moves && model.state.player !== model.myColor;
      $('btn-fours').title = words('Показывать засчитанные четвёрки', next.state.rules);
      const newState = !model || model.state !== next.state || model.myColor !== next.myColor;
      const newGame = !model || next.state.turns === 0 && model.state !== next.state;
      model = next;
      if (newState) {
        peek = false;
        mode = 'chip';
        first = null;
        bannerHidden = false;
        turn = model.state.winner === null && model.state.player === model.myColor ? new Turn(model.state) : null;
        if (!turn) { toast = ''; stopBlink(); }
      }
      if (news && (turn || model.state.winner !== null)) announce();
      if (newGame) { pan.k = 1; needCenter = true; }
      render();
      if (newState) { center(needCenter); needCenter = false; }
    },
    reset() { model = null; toast = ''; turn = null; needCenter = true; },
  };
}
