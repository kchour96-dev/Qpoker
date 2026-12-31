import test from 'node:test';
import assert from 'node:assert/strict';
import { sidePots, payouts } from '../server/engine/pots.js';
import { evaluate } from '../server/engine/evaluator.js';
import { Table } from '../server/engine/table.js';

const c = (rank: number, suit: 'S' | 'H' = 'S') => ({ rank, suit });

test('side pots conserve chips', () => {
  const pots = sidePots([{ total: 100, folded: false }, { total: 300, folded: false }, { total: 300, folded: false }, { total: 50, folded: true }]);
  assert.deepEqual(pots.map(p => p.amount), [350, 400]);
  assert.deepEqual(payouts(pots, [9, 5, 1, -1], [0, 1, 2, 3]), [350, 400, 0, 0]);
});

test('one axis only, and locked ranks are dead', () => {
  const board = { left: c(2, 'H'), center: c(7), right: c(9), top: c(14, 'H'), bottom: c(4) };
  assert.equal(evaluate([c(14), c(2)], board, new Set()).name, 'Pair');
  assert.equal(evaluate([c(14), c(2)], board, new Set([14, 2])).name, 'High card');
});

test('random hands finish and keep every chip', () => {
  for (let h = 0; h < 200; h++) {
    const t = new Table('TEST', () => {}, h % 2 === 0);
    for (let i = 0; i < 4 + (h % 3); i++) t.add('p' + i).chips = 1000;
    const total = t.players.length * 1000;
    t.players[0].chips = 35;
    t.start();
    for (let step = 0; t.phase !== 'showdown' && step < 200; step++) {
      if (t.phase === 'discard') {
        t.players.forEach((p, i) => { if (t.phase === 'discard' && !p.folded && !p.discard) t.discard(i, 0); });
      } else if (t.phase === 'locked') {
        assert.fail('no discard stage');
      } else {
        const v = t.players.map((_, i) => t.view(i)).find(v => v.legal)!;
        const a = v.legal!.actions[Math.floor(Math.random() * v.legal!.actions.length)];
        t.act(v.you, a, v.legal!.maxTo);
      }
    }
    t.dispose();
    assert.equal(t.phase, 'showdown');
    assert.equal(t.players.reduce((s, p) => s + p.chips, 0), total - 965);
  }
});

test('two players can start, and bots are optional', () => {
  const t = new Table('T', () => {});
  t.add('a'); t.add('b');
  t.start();
  assert.equal(t.players.length, 2);
  assert.equal(t.view(0).hand.length, 2);
  t.dispose();
});

test('reveal order is 3, then 1, then the Pivot; leaving folds', () => {
  const t = new Table('T', () => {});
  t.add('a'); t.add('b'); t.add('c');
  t.start();
  const seen: number[] = [];
  for (let i = 0; t.phase !== 'showdown' && i < 40; i++) {
    seen.push(Object.keys(t.view(0).board).length);
    const v = t.players.map((_, k) => t.view(k)).find(v => v.legal)!;
    t.act(v.you, v.legal!.actions.includes('check') ? 'check' : 'call');
  }
  assert.deepEqual([...new Set(seen)], [0, 3, 4, 5]);
  t.dispose();
  const u = new Table('U', () => {});
  const a = u.add('a'); u.add('b');
  u.start();
  u.leave(a);
  assert.equal(u.phase, 'showdown');
  u.dispose();
});
