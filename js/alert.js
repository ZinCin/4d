// Сигнал о ходе соперника: короткий звук и мигающее название вкладки.
const TITLE = '4D в ряд';
let audio = null, timer = 0;

let muted = false;
try { muted = localStorage.getItem('q4d-mute') === '1'; } catch { /* приватный режим */ }
export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem('q4d-mute', muted ? '1' : '0'); } catch { /* приватный режим */ }
  if (!muted) beep();
}

// Браузер разрешает звук только после действия пользователя на странице.
function unlock() {
  try {
    audio ||= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
  } catch { /* без звука */ }
}
document.addEventListener('pointerdown', unlock);
document.addEventListener('keydown', unlock);

export function beep() {
  if (muted || !audio || audio.state !== 'running') return;
  [[660, 0], [880, 0.14]].forEach(([freq, delay]) => {
    const osc = audio.createOscillator(), gain = audio.createGain();
    const t = audio.currentTime + delay;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.32);
  });
}

export function stopBlink() {
  clearInterval(timer);
  timer = 0;
  document.title = TITLE;
}

// Название вкладки мигает, пока на неё не посмотрят.
export function blink(text) {
  stopBlink();
  if (!document.hidden && document.hasFocus()) return;
  let on = false;
  const tick = () => { on = !on; document.title = on ? '● ' + text : TITLE; };
  tick();
  timer = setInterval(tick, 900);
}
window.addEventListener('focus', stopBlink);
document.addEventListener('visibilitychange', () => { if (!document.hidden) stopBlink(); });
