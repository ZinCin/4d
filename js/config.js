// Настройки соединения. Для обычной игры ничего менять не нужно:
// используется бесплатный сервер PeerJS и его встроенные STUN/TURN.

// Свой PeerServer (если бесплатный недоступен), например:
// { host: 'example.com', port: 443, path: '/peer', secure: true }
export const PEER_OPTIONS = {};

// Дополнительные TURN-серверы, если у кого-то из игроков не устанавливается соединение, например:
// { urls: 'turn:global.relay.example:443', username: '...', credential: '...' }
export const EXTRA_ICE_SERVERS = [];
