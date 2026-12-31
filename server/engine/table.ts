import type { Action, Board, Card, Phase, View } from '../../shared/types.js';
import { apply, legal, nextToAct, put, type BetSeat, type Round } from './betting.js';
import { shuffledDeck } from './deck.js';
import { doubleHit, evaluate, evaluateClassic, pivotOuts } from './evaluator.js';
import { payouts, sidePots } from './pots.js';

export interface Player extends BetSeat { name: string; hand: Card[]; discard?: Card; gone: boolean; bot: boolean; tag?: string; lock?: 'row' | 'column' }
const TURN_MS = 15_000, BIG = 20, START = 1000;
const STYLES: Record<string, 'careful' | 'bold' | 'bluffer'> = { Alex: 'careful', Emma: 'bold', Jack: 'bluffer', Lucy: 'careful', Ryan: 'bold', Grace: 'bluffer' };

export class Table {
  players: Player[] = [];
  phase: Phase = 'lobby';
  private deck: Card[] = [];
  private board: Board = {};
  private hidden!: Required<Board>;
  private locked: Card[] = [];
  private round: Round = { currentBet: 0, minRaise: BIG };
  private dealer = -1;
  private turn = -1;
  private deadline = 0;
  private message = 'Waiting for 4 to 6 players';
  private shown = false;
  private lastPot = 0;
  private lastPots: number[] = [];
  private winAxis?: 'row' | 'column';
  private doneAt = 0;
  onResult?: (results: { name: string; chips: number; won: boolean }[]) => void;
  private timer?: ReturnType<typeof setTimeout>;
  private botTimer?: ReturnType<typeof setTimeout>;

  constructor(readonly code: string, private changed: () => void, readonly classic = false) {}
  get idle() { return this.phase === 'lobby' || this.phase === 'showdown'; }

  add(name: string, bot = false): Player {
    if (!this.idle) throw new Error('Hand in progress. Try again shortly.');
    // A real person takes a bot's seat when the table has 5 or more.
    const spare = !bot && this.players.length >= 4 ? this.players.find(p => p.bot) : undefined;
    if (spare) spare.gone = true;
    this.prune();
    if (this.players.length >= 6) throw new Error('Room is full');
    const p: Player = { name, chips: START, bet: 0, total: 0, folded: true, actedAt: null, hand: [], gone: false, bot };
    this.players.push(p);
    return p;
  }

  leave(p: Player) {
    p.gone = true;
    const seat = this.players.indexOf(p);
    if (this.idle) this.prune();
    else if (seat === this.turn) return this.act(seat, 'fold');
    else if (p.chips > 0 && !p.folded) { // an all-in player stays in the pot
      p.folded = true;
      if (this.players.filter(q => !q.folded).length === 1) return this.finish();
    }
    this.update();
  }
  private prune() {
    if (this.players.some(p => p.gone)) { this.players = this.players.filter(p => !p.gone); this.shown = false; this.phase = 'lobby'; }
  }
  dispose() { clearTimeout(this.timer); clearTimeout(this.botTimer); }

  private update() {
    this.changed();
    clearTimeout(this.botTimer);
    const p = this.players[this.turn];
    let ms = 900 + Math.random() * 1500;
    if (p?.bot && !this.classic && this.phase === 'turn' && pivotOuts(p.hand, this.board as Required<Board>)) ms = 600;
    if (p?.bot && !this.classic && this.phase === 'final' && evaluate(p.hand, this.hidden, new Set()).score >= 2 * 15 ** 5) ms = 3500;
    this.botTimer = setTimeout(() => this.playBot(), ms);
  }

  /** Bots act on the same information as a person in that seat. */
  private playBot() {
    for (const [i, p] of this.players.entries()) {
      if (!p.bot) continue;
      if (this.phase === 'discard' && !p.folded && !p.discard) {
        const pairs = (c: Card) => p.hand.filter(d => d.rank === c.rank).length;
        const cut = [...p.hand].sort((a, b) => pairs(a) - pairs(b) || a.rank - b.rank)[0];
        return this.discard(i, p.hand.indexOf(cut));
      }
      const l = this.view(i).legal;
      if (!l) continue;
      // Careful folds more, bold raises more, bluffer raises with weak cards.
      const style = STYLES[p.name] ?? 'careful';
      const dead = new Set(this.locked.map(c => c.rank));
      const mine = p.hand.filter(c => !dead.has(c.rank));
      const seen = Object.values(this.board).filter(c => !dead.has(c.rank));
      const matches = mine.filter(c => seen.some(d => d.rank === c.rank)).length;
      const paired = new Set(mine.map(c => c.rank)).size < mine.length;
      const strength = Math.min(1, matches * 0.35 + (paired ? 0.4 : 0) + Math.max(0, ...mine.map(c => c.rank - 6)) / 20);
      const x = Math.random();
      const raise = style === 'bold' ? strength > 0.45 && x < 0.6 : style === 'bluffer' ? x < (strength < 0.3 ? 0.22 : 0.15) : strength > 0.7 && x < 0.5;
      if (raise && l.actions.includes('raise')) return this.act(i, 'raise', l.minTo);
      const price = l.call / (l.call + 100);
      if (l.call && strength + (style === 'careful' ? 0 : 0.2) < price && x < 0.8) return this.act(i, 'fold');
      return this.act(i, l.call ? 'call' : 'check');
    }
  }

  lock(seat: number, axis: 'row' | 'column') {
    const p = this.players[seat];
    if (this.classic || (this.phase !== 'flop' && this.phase !== 'turn') || p.folded || p.lock) throw new Error('Lock-In is closed');
    if (axis !== 'row' && axis !== 'column') throw new Error('Pick row or column');
    p.lock = axis;
    this.changed();
  }

  start(bots = false) {
    if (this.phase === 'showdown' && Date.now() - this.doneAt < 2000) throw new Error('One moment: others are still looking');
    if (!this.idle) throw new Error('Hand already running');
    this.prune();
    for (const name of ['Alex', 'Emma', 'Jack', 'Lucy', 'Ryan', 'Grace']) {
      if (!bots || this.players.length >= 4) break;
      if (!this.players.some(p => p.name === name)) this.add(name, true);
    }
    const n = this.players.length;
    if (n < 2) throw new Error('Need 2 players, or deal with bots');
    this.winAxis = undefined;
    this.deck = shuffledDeck();
    this.dealer = (this.dealer + 1) % n;
    this.board = {}; this.locked = []; this.shown = false; this.message = '';
    for (const p of this.players) {
      if (p.chips === 0) p.chips = START; // free play-money refill
      Object.assign(p, { bet: 0, total: 0, folded: false, actedAt: null, discard: undefined, lock: undefined, hand: this.deck.splice(0, 2) });
    }
    const [top, bottom, left, right, center] = this.deck.splice(0, 5);
    this.hidden = { top, bottom, left, right, center };
    const sb = n === 2 ? this.dealer : (this.dealer + 1) % n, bb = (sb + 1) % n; // heads-up: dealer is small blind
    put(this.players[sb], BIG / 2); put(this.players[bb], BIG);
    for (const p of this.players) p.tag = undefined;
    this.players[sb].tag = 'SMALL BLIND'; this.players[bb].tag = 'BIG BLIND';
    this.phase = 'preflop';
    this.round = { currentBet: BIG, minRaise: BIG };
    this.advance(bb);
  }

  act(seat: number, action: Action, to?: number) {
    if (!['preflop', 'flop', 'turn', 'final'].includes(this.phase) || seat !== this.turn) throw new Error('Not your turn');
    apply(this.players[seat], this.round, action, to);
    const p = this.players[seat];
    p.tag = action !== 'fold' && p.chips === 0 ? 'ALL-IN' : action.toUpperCase();
    this.advance(seat);
  }

  discard(seat: number, index: number) {
    const p = this.players[seat];
    if (this.phase !== 'discard' || p.folded || p.discard) throw new Error('Cannot discard now');
    if (![0, 1, 2].includes(index)) throw new Error('Bad card');
    p.discard = p.hand.splice(index, 1)[0];
    if (this.players.every(q => q.folded || q.discard)) this.reveal();
    else this.update();
  }

  private wait(ms: number, fn: () => void) {
    clearTimeout(this.timer);
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(fn, ms);
  }

  private advance(from: number) {
    if (this.players.filter(p => !p.folded).length === 1) return this.finish();
    this.turn = nextToAct(this.players, this.round, from);
    if (this.turn < 0) return this.nextPhase();
    const seat = this.turn, p = this.players[seat];
    this.wait(p.gone ? 500 : TURN_MS, () => this.act(seat, legal(p, this.round).actions.includes('check') ? 'check' : 'fold'));
    this.update();
  }

  private newRound(phase: Phase) {
    this.phase = phase;
    this.round = { currentBet: 0, minRaise: BIG };
    for (const p of this.players) { p.bet = 0; p.actedAt = null; if (p.tag !== 'ALL-IN') p.tag = undefined; }
    this.advance(this.dealer);
  }

  private nextPhase() {
    if (this.classic) { // flop 3, turn 1, river 1
      const order = ['left', 'top', 'center', 'bottom', 'right'] as const;
      const shown = Object.keys(this.board).length;
      if (shown === 5) return this.finish();
      const next: Board = {};
      for (const k of order.slice(0, shown ? shown + 1 : 3)) next[k] = this.hidden[k];
      this.board = next;
      this.newRound('flop');
    } else if (this.phase === 'preflop') {
      const { top, left, right } = this.hidden;
      this.board = { top, left, right };
      this.newRound('flop');
    } else if (this.phase === 'flop') {
      this.board = { ...this.board, bottom: this.hidden.bottom };
      this.newRound('turn');
    } else if (this.phase === 'turn') {
      this.board = { ...this.hidden };
      this.newRound('final');
    } else this.finish();
  }

  private reveal() {
    this.locked = this.players.flatMap(p => (!p.folded && p.discard ? [p.discard] : []));
    this.phase = 'locked';
    this.wait(3000, () => { this.board = { ...this.hidden }; this.newRound('final'); });
    this.update();
  }

  private finish() {
    clearTimeout(this.timer);
    const live = this.players.filter(p => !p.folded);
    this.shown = live.length > 1;
    if (this.shown) this.board = { ...this.hidden };
    const locked = new Set(this.locked.map(c => c.rank));
    const results = this.players.map(p => (p.folded || !this.shown ? null : (this.classic ? evaluateClassic(p.hand, this.hidden) : evaluate(p.hand, this.hidden, locked, p.lock))));
    const scores = results.map((r, i) => (this.players[i].folded ? -1 : r?.score ?? 0));
    const n = this.players.length;
    const order = Array.from({ length: n }, (_, k) => (this.dealer + 1 + k) % n);
    const pots = sidePots(this.players);
    this.lastPots = pots.map(q => q.amount);
    const won = payouts(pots, scores, order);
    const top = won.indexOf(Math.max(...won)), line = results[top];
    this.winAxis = (line as { axis?: 'row' | 'column' } | null)?.axis;
    // Lock-In bonus: 25% extra play chips on what a locked winner collects.
    won.forEach((w, i) => { if (w && this.shown && this.players[i].lock) won[i] += Math.floor(w / 4); });
    this.message = won.flatMap((w, i) => {
      if (!w) return [];
      this.players[i].chips += w;
      const r = results[i];
      return [`${this.players[i].name} +${w}${r ? ` (${r.name}${'axis' in r ? `, ${r.axis}` : ''})` : ''}`];
    }).join('; ');
    const talker = this.players.find((p, i) => p.bot && !won[i]);
    if (talker && this.shown) this.message += `; ${talker.name} (BOT): nice hand!`;
    this.lastPot = this.players.reduce((s, p) => s + p.total, 0);
    // Ranked only when at least 2 real people were dealt in, so bots cannot be farmed.
    const people = this.players.map((p, i) => ({ p, won: won[i] > 0 })).filter(x => !x.p.bot && x.p.hand.length);
    if (people.length >= 2) this.onResult?.(people.map(x => ({ name: x.p.name, chips: x.p.chips, won: x.won })));
    for (const p of this.players) { p.bet = 0; p.total = 0; }
    this.doneAt = Date.now();
    this.phase = 'showdown'; this.turn = -1; this.deadline = 0;
    this.update();
  }

  /** Only what this seat is allowed to see. */
  view(seat: number): View {
    const me = this.players[seat];
    return {
      code: this.code, classic: this.classic, phase: this.phase, you: seat, turn: this.turn, dealer: this.dealer,
      pot: this.phase === 'showdown' ? this.lastPot : this.players.reduce((s, p) => s + p.total, 0),
      deadline: this.idle ? 0 : this.deadline, now: Date.now(),
      board: this.board, locked: this.locked, message: this.message,
      players: this.players.map(p => ({
        name: p.name, tag: p.tag, bot: p.bot, chips: p.chips, bet: p.bet, folded: p.folded, discarded: !!p.discard,
        cards: this.shown && !p.folded ? p.hand : undefined,
      })),
      hand: me.hand,
      pots: this.phase === 'showdown' ? this.lastPots : this.players.some(p => !p.folded && p.chips === 0) && !this.idle ? sidePots(this.players).map(q => q.amount) : [],
      lock: me.lock, winAxis: this.winAxis,
      outs: !this.classic && this.phase === 'turn' && !me.folded ? pivotOuts(me.hand, this.board as Required<Board>) : 0,
      doubles: this.players.map(p => !this.classic && this.phase === 'showdown' && !!p.hand.length && this.shown && !p.folded && doubleHit(p.hand, this.hidden)),
      legal: seat === this.turn ? legal(me, this.round) : null,
    };
  }
}
