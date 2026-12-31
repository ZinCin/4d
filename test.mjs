// Проверки правил: node test.mjs
import assert from 'assert/strict';
import { Turn, createState, replay, applyEntry, score, lineEnd, IllegalMove } from './js/engine.js';

const chip = (col, line = 0) => ({ type: 'chip', line, col });
const pair = (a, b) => ({ type: 'pair', targets: [a, b].map(([line, t, col]) => ({ line, t, col })) });
const turn = (...actions) => ({ actions });
const tests = {
  'ограничение прыжка в прошлое'() {
    const moves = [0, 1, 2, 3, 4, 5].map(c => turn(chip(c)));
    const all = new Turn(replay({}, moves)).discTargets().map(x => x.t);
    const two = new Turn(replay({ pdepth: 2 }, moves)).discTargets().map(x => x.t);
    assert.deepEqual(all, [0, 2, 4, 6]);
    assert.deepEqual(two, [4, 6]);
  },
  'режим 9×7: четыре в ряд ещё не очко, пять — очко'() {
    const r = { board: 'c5', margin: 1 };
    const four = replay(r, [0, 1, 0, 1, 0, 1, 0].map(c => turn(chip(c))));
    assert.deepEqual(score(four), [0, 0]);
    assert.equal(four.lines[0].boards.at(-1).length, 9);
    const five = replay(r, [8, 1, 8, 1, 8, 1, 8, 2, 8].map(c => turn(chip(c))));
    assert.deepEqual(score(five), [1, 0]);
    assert.equal(five.winner, 0);
  },
  'обычная четвёрка и перевес 1'() {
    const s = replay({ margin: 1 }, [0, 1, 0, 1, 0, 1, 0].map((c, i) => turn(chip(c, 0))));
    assert.equal(s.winner, 0);
    assert.deepEqual(score(s), [1, 0]);
  },
  'нельзя подтвердить ход, не сходив на обязательной доске'() {
    assert.throws(() => new Turn(createState()).submit(), IllegalMove);
  },
  'нельзя дважды сходить на одной доске'() {
    const t = new Turn(createState()).apply(chip(0));
    assert.throws(() => t.apply(chip(1)), IllegalMove);
  },
  'диск в прошлое создаёт ветку и отодвигает настоящее'() {
    const s = replay({}, [turn(chip(3)), turn(chip(3))]);
    const t = new Turn(s).apply(pair([0, 2, 0], [0, 0, 1]));
    const next = t.submit();
    assert.equal(next.lines.length, 2);
    assert.equal(next.lines[1].start, 1);
    assert.equal(next.created[0], 1);
  },
  'диски не образуют четвёрку, наблюдение превращает один в фишку'() {
    let h = [0, 1, 0, 1, 0, 1].map(c => turn(chip(c)));
    h.push(turn(pair([0, 6, 0], [0, 6, 6])));
    let s = replay({ margin: 1 }, h);
    assert.equal(s.winner, null);
    s = applyEntry(s, h, turn(chip(1)));                 // синие тоже могли бы выиграть, поэтому другой столбец
    assert.equal(s.winner, 1);
  },
  'задержка наблюдения и наблюдение вместо хода'() {
    const h = [turn(pair([0, 0, 0], [0, 0, 1])), turn(chip(3))];
    let s = replay({}, h);
    assert.equal(new Turn(s).canObserve(), false);
    assert.equal(new Turn(replay({ observeDelay: false }, h)).canObserve(), true);
    h.push(turn(chip(3)), turn(chip(4)));
    s = replay({}, h);
    const t = new Turn(s);
    assert.equal(t.canObserve(), true);
    t.apply({ type: 'observe', keep: 0 });
    assert.throws(() => t.apply(chip(2)), IllegalMove);
    const n = t.submit();
    assert.equal(lineEnd(n.lines[0]), lineEnd(s.lines[0]) + 1);
    assert.equal(n.pairs[0], null);
  },
  'наблюдение после обязательных ходов'() {
    const h = [turn(pair([0, 0, 0], [0, 0, 1])), turn(chip(3)), turn(chip(3)), turn(chip(4))];
    const t = new Turn(replay({ observe: 'after' }, h));
    assert.equal(t.canObserve(), false);
    t.apply(chip(2));
    assert.equal(t.canObserve(), true);
    t.apply({ type: 'observe', keep: 1 }).submit();
  },
  'прыжок в прошлое освобождает доски только в режиме 5D'() {
    const h = [turn(chip(3)), turn(chip(3))];
    for (const release of [false, true]) {
      // оба диска в прошлое: на текущей доске ещё не ходили
      const t = new Turn(replay({ release }, h)).apply(pair([0, 0, 0], [0, 0, 1]));
      assert.equal(t.canSubmit(), release);
    }
  },
  'обмен возможен только на втором ходу'() {
    const h = [turn(chip(3))];
    assert.doesNotThrow(() => applyEntry(replay({}, h), h, { swap: true }));
    assert.throws(() => applyEntry(replay({ swap: false }, h), h, { swap: true }), IllegalMove);
    assert.throws(() => applyEntry(createState(), [], { swap: true }), IllegalMove);
  },
  'похожие четвёрки: три способа подсчёта'() {
    const s = createState();
    const board = cols => Array.from({ length: 7 }, (_, c) => (cols.includes(c) ? 'X' : ''));
    const line = cols => ({ start: 0, boards: [board(cols)], owner: null, num: 0, from: null });
    const count = (clones, a, b) => score({ ...s, rules: { ...s.rules, clones }, lines: [line(a), line(b)] })[0];
    const same = [[0, 1, 2, 3], [0, 1, 2, 3]], longer = [[0, 1, 2, 3], [0, 1, 2, 3, 4]], shifted = [[0, 1, 2, 3], [1, 2, 3, 4]];
    assert.deepEqual(['distinct', 'nested', 'merge'].map(m => count(m, ...same)), [1, 1, 1]);
    assert.deepEqual(['distinct', 'nested', 'merge'].map(m => count(m, ...longer)), [2, 1, 1]);
    assert.deepEqual(['distinct', 'nested', 'merge'].map(m => count(m, ...shifted)), [2, 2, 1]);
  },
};
let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, e.message); }
}
process.exit(failed ? 1 : 0);
