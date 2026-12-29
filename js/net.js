// Комнаты на PeerJS: хозяин ждёт под ID комнаты, гость подключается.
import { PEER_OPTIONS, EXTRA_ICE_SERVERS } from './config.js';

const PREFIX = 'q4dconnect-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // без похожих символов

export const newRoomCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), x => ALPHABET[x % ALPHABET.length]).join('');

export const normalizeCode = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

function peerOptions() {
  const options = { ...PEER_OPTIONS };
  if (EXTRA_ICE_SERVERS.length) {
    const base = window.peerjs.util.defaultConfig;
    options.config = { ...base, iceServers: [...base.iceServers, ...EXTRA_ICE_SERVERS] };
  }
  return options;
}

const ERRORS = {
  'peer-unavailable': 'Комната не найдена. Проверьте ID и что у хозяина открыта игра.',
  'network': 'Нет связи с сервером комнат. Проверьте интернет.',
  'server-error': 'Сервер комнат не отвечает.',
  'socket-error': 'Сервер комнат не отвечает.',
  'socket-closed': 'Связь с сервером комнат прервалась.',
  'unavailable-id': 'ID комнаты ещё занят, пробую снова…',
  'webrtc': 'Не удалось установить прямое соединение.',
  'browser-incompatible': 'Этот браузер не поддерживает WebRTC.',
};

// Общая обёртка над соединением: пинг и отслеживание обрыва.
function watch(conn, onMessage, onLost) {
  let waiting = 0, lost = false;
  const drop = () => {
    if (lost) return;
    lost = true;
    clearInterval(timer);
    conn.close();
    onLost();
  };
  const timer = setInterval(() => {
    if (!conn.open) return;
    if (waiting && Date.now() - waiting > 15000) return drop();
    if (!waiting) { waiting = Date.now(); conn.send({ type: 'ping' }); }
  }, 4000);
  const pongWaiters = [];
  conn.on('data', msg => {
    if (msg?.type === 'ping') conn.send({ type: 'pong' });
    else if (msg?.type === 'pong') { waiting = 0; pongWaiters.splice(0).forEach(f => f(true)); }
    else onMessage(msg);
  });
  conn.on('close', drop);
  conn.on('error', drop);
  return {
    send: msg => { if (!lost && conn.open) conn.send(msg); },
    close: drop,
    alive: () => new Promise(resolve => {
      if (lost || !conn.open) return resolve(false);
      pongWaiters.push(resolve);
      conn.send({ type: 'ping' });
      setTimeout(() => resolve(false), 3000);
    }),
  };
}

// handlers: onStatus(text, connected), onHello(), onMessage(msg)
export function hostRoom(code, handlers) {
  let peer, link = null, token = null, closed = false, retry = 0;

  function start() {
    peer = new window.Peer(PREFIX + code, peerOptions());
    peer.on('open', () => { if (!link) handlers.onStatus('Ждём соперника', false); });
    peer.on('connection', conn => {
      let mine = null;
      conn.on('data', async msg => {
        if (msg?.type !== 'hello' || mine) return;
        if (link && token !== msg.token && await link.alive()) {
          conn.send({ type: 'busy' });
          setTimeout(() => conn.close(), 500);
          return;
        }
        const old = link;
        link = null;
        old?.close();
        token = msg.token;
        mine = watch(conn, m => handlers.onMessage(m), () => {
          if (link === mine) { link = null; handlers.onStatus('Соперник отключился. Ждём…', false); }
        });
        link = mine;
        handlers.onStatus('Соперник подключён', true);
        handlers.onHello(msg);
      });
    });
    peer.on('disconnected', () => { if (!closed && !peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 2000); });
    peer.on('error', err => {
      if (closed) return;
      if (!link) handlers.onStatus(ERRORS[err.type] || 'Ошибка соединения: ' + err.type, false);
      if (peer.destroyed) { clearTimeout(retry); retry = setTimeout(start, 3000); }
    });
  }
  start();

  return {
    send: msg => link?.send(msg),
    close() { closed = true; clearTimeout(retry); link?.close(); peer.destroy(); },
  };
}

export function joinRoom(code, token, handlers) {
  let peer, link = null, closed = false, retry = 0;

  function again(delay = 3000) {
    if (closed) return;
    clearTimeout(retry);
    retry = setTimeout(connect, delay);
  }

  function connect() {
    if (closed || link) return;
    if (!peer || peer.destroyed) return start();
    if (peer.disconnected) { peer.reconnect(); return again(); }
    const conn = peer.connect(PREFIX + code, { reliable: true });
    const giveUp = setTimeout(() => {
      if (!link) {
        conn.close();
        handlers.onStatus('Не получается соединиться. Пробую снова…', false);
        again(500);
      }
    }, 15000);
    conn.on('open', () => {
      clearTimeout(giveUp);
      link = watch(conn, msg => {
        if (msg?.type === 'busy') {
          handlers.onStatus('В этой комнате уже есть два игрока.', false);
          api.close();
        } else handlers.onMessage(msg);
      }, () => {
        link = null;
        if (!closed) { handlers.onStatus('Связь потеряна. Переподключаюсь…', false); again(1000); }
      });
      link.send({ type: 'hello', token });
      handlers.onStatus('Подключено', true);
    });
  }

  function start() {
    peer = new window.Peer(peerOptions());
    peer.on('open', () => { handlers.onStatus('Ищу комнату…', false); connect(); });
    peer.on('error', err => {
      if (closed) return;
      if (!link) handlers.onStatus(ERRORS[err.type] || 'Ошибка соединения: ' + err.type, false);
      again();
    });
  }
  start();

  const api = {
    send: msg => link?.send(msg),
    close() { closed = true; clearTimeout(retry); link?.close(); peer.destroy(); },
  };
  return api;
}
