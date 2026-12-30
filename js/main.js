// Лобби, ход партии и обмен ходами между игроками.
import { createState, applyEntry, canSwap, isSwapped, replay, stateHash, DEFAULT_RULES } from './engine.js';
import { RULE_OPTIONS } from './rulesText.js';
import { hostRoom, joinRoom, newRoomCode, normalizeCode } from './net.js';
import { createGameView } from './ui.js';

const VERSION = 3;
const $ = id => document.getElementById(id);
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* приватный режим */ } },
};

let s = null;          // текущая комната
let link = null;       // соединение
let turnStarted = Date.now();

const view = createGameView({
  onSubmit: (actions, state) => push({ actions }, state),
  onSwap: () => push({ swap: true }, s.states.at(-1)),
  onSave: save,
  onNewGame: newGame,
  onLeave: leave,
});

// ---------- партия ----------
const hostColorNow = () => (isSwapped(s.history) ? 1 - s.hostColor : s.hostColor);
const myColor = () => (s.role === 'host' ? hostColorNow() : 1 - hostColorNow());

function refresh() {
  if (!s?.states) return;
  const state = s.states.at(-1);
  view.update({
    state,
    previous: s.states.length > 1 ? s.states.at(-2) : null,
    lastEntry: s.history.at(-1) || null,
    rules: state.rules,
    myColor: myColor(),
    role: s.role,
    code: s.code,
    connected: s.connected,
    status: s.status,
    canSwap: canSwap(state.rules, s.history),
  });
}

function load(rules, history, hostColor) {
  const states = [createState(rules)];
  const done = [];
  for (const entry of history) {
    states.push(applyEntry(states.at(-1), done, entry));
    done.push(entry);
  }
  Object.assign(s, { rules, history: done, hostColor, states });
  turnStarted = Date.now();
}

function persist() {
  if (s.role === 'host') store.set('q4d-host', { code: s.code, rules: s.rules, history: s.history, hostColor: s.hostColor });
}

function push(entry, state) {
  entry.sec = Math.round((Date.now() - turnStarted) / 1000);
  turnStarted = Date.now();
  // повторно проверяем ход тем же путём, что и соперник
  const next = entry.swap ? state : applyEntry(s.states.at(-1), s.history, entry);
  s.states.push(next);
  s.history.push(entry);
  persist();
  link.send({ type: 'entry', index: s.history.length - 1, entry, hash: stateHash(next) });
  refresh();
}

const syncMessage = () => ({ type: 'sync', version: VERSION, rules: s.rules, history: s.history, hostColor: s.hostColor });

function onMessage(msg) {
  if (msg?.type === 'sync' && s.role === 'guest') {
    if (msg.version !== VERSION) return alert('У вас и у соперника разные версии сайта. Обновите страницу.');
    load(msg.rules, msg.history, msg.hostColor);
    showGame();
  } else if (msg?.type === 'entry' && s.states) {
    if (msg.index !== s.history.length) return resync();
    const state = s.states.at(-1);
    // ход принимается только от того, чья сейчас очередь
    if (state.player === myColor() || state.winner !== null) return resync();
    try {
      const next = applyEntry(state, s.history, msg.entry);
      if (stateHash(next) !== msg.hash) return resync();
      s.states.push(next);
      s.history.push(msg.entry);
      turnStarted = Date.now();
      persist();
      refresh();
      notify();
    } catch (err) {
      console.error(err);
      resync();
    }
  } else if (msg?.type === 'resync' && s.role === 'host') {
    link.send(syncMessage());
  }
}

// Если позиции разошлись, верной считается позиция хозяина комнаты.
function resync() {
  if (s.role === 'host') link.send(syncMessage());
  else link.send({ type: 'resync' });
}

function notify() {
  if (document.hidden) document.title = '● Ваш ход — 4D в ряд';
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = '4D в ряд'; });

function onStatus(status, connected) {
  if (!s) return;
  s.status = status;
  s.connected = connected;
  $('lobby-status').textContent = status;
  refresh();
}

// ---------- комнаты ----------
function showGame() {
  $('lobby').hidden = true;
  $('game').hidden = false;
  refresh();
}

function openHost(code, rules, history, hostColor) {
  s = { role: 'host', code, connected: false, status: 'Создаю комнату…' };
  load(rules, history, hostColor);
  persist();
  location.hash = code;
  link = hostRoom(code, { onStatus, onMessage, onHello: () => { link.send(syncMessage()); turnStarted = Date.now(); } });
  showGame();
}

function openGuest(code) {
  s = { role: 'guest', code, connected: false, status: 'Подключаюсь…' };
  let token;
  try {
    token = sessionStorage.getItem('q4d-token') || crypto.randomUUID();
    sessionStorage.setItem('q4d-token', token);
  } catch { token = crypto.randomUUID(); }
  location.hash = code;
  $('lobby-status').textContent = s.status;
  link = joinRoom(code, token, { onStatus, onMessage });
}

function newGame() {
  if (s.role !== 'host') return;
  load(s.rules, [], 1 - hostColorNow());      // цвета меняются по очереди
  persist();
  link.send(syncMessage());
  view.reset();
  refresh();
}

function leave() {
  link?.close();
  link = null;
  s = null;
  view.reset();
  history.replaceState(null, '', location.pathname + location.search);
  $('game').hidden = true;
  $('lobby').hidden = false;
  $('lobby-status').textContent = '';
  showResume();
}

function save() {
  const state = s.states.at(-1);
  const data = {
    format: 'q4d-game', version: VERSION, saved: new Date().toISOString(), room: s.code,
    rules: s.rules, firstColorOfHost: s.hostColor, history: s.history,
    result: { winner: state.winner, reason: state.reason },
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `partiya-${s.code}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- лобби ----------
function buildRuleForm() {
  const field = o => `<label>${o.title}<select data-key="${o.key}">` +
    o.options.map(([, label], i) => `<option value="${i}">${label}${i === 0 ? ' (по умолчанию)' : ''}</option>`).join('') +
    `</select></label><p>${o.help}</p>`;
  $('mode-form').innerHTML = RULE_OPTIONS.filter(o => o.main).map(field).join('');
  $('rule-form').innerHTML = RULE_OPTIONS.filter(o => !o.main).map(field).join('');
}

function readRules() {
  const rules = { ...DEFAULT_RULES };
  for (const select of document.querySelectorAll('#mode-form select, #rule-form select')) {
    const option = RULE_OPTIONS.find(o => o.key === select.dataset.key);
    rules[option.key] = option.options[Number(select.value)][0];
  }
  return rules;
}

function showResume() {
  const saved = store.get('q4d-host');
  $('resume').hidden = !saved;
  if (!saved) return;
  $('resume').textContent = `Продолжить свою комнату ${saved.code} (ходов: ${saved.history.length})`;
  $('resume').onclick = () => {
    try {
      replay(saved.rules, saved.history);
      openHost(saved.code, saved.rules, saved.history, saved.hostColor);
    } catch {
      $('lobby-status').textContent = 'Сохранённая партия не читается, создайте новую комнату.';
    }
  };
}

$('create').onclick = () => {
  const who = $('who-first').value;
  const hostColor = who === 'me' ? 0 : who === 'friend' ? 1 : Math.random() < 0.5 ? 0 : 1;
  openHost(newRoomCode(), readRules(), [], hostColor);
};
$('join').onclick = () => {
  const code = normalizeCode($('join-code').value);
  if (code.length !== 6) { $('lobby-status').textContent = 'ID комнаты — 6 символов.'; return; }
  link?.close();
  openGuest(code);
};
$('join-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
window.addEventListener('pagehide', () => link?.close());

buildRuleForm();
showResume();

// Ссылка вида …/#ABC123: хозяин возвращается в свою комнату, гость подключается.
const fromLink = normalizeCode(location.hash.slice(1));
if (fromLink.length === 6) {
  $('join-code').value = fromLink;
  if (store.get('q4d-host')?.code !== fromLink) $('join').click();
}
