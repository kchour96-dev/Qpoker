import type { Action } from '../../shared/types.js';
export interface BetSeat { chips: number; bet: number; total: number; folded: boolean; actedAt: number | null }
export interface Round { currentBet: number; minRaise: number }

export function put(s: BetSeat, amount: number) {
  const a = Math.min(amount, s.chips);
  s.chips -= a; s.bet += a; s.total += a;
}

/** Next seat that owes an action after `from`, or -1 when the round is over. */
export function nextToAct(seats: BetSeat[], r: Round, from: number): number {
  const able = seats.filter(s => !s.folded && s.chips > 0);
  if (able.length === 1 && able[0].bet >= r.currentBet) return -1;
  for (let k = 1; k <= seats.length; k++) {
    const i = (from + k) % seats.length, s = seats[i];
    if (!s.folded && s.chips > 0 && (s.actedAt === null || s.bet < r.currentBet)) return i;
  }
  return -1;
}

export function legal(s: BetSeat, r: Round) {
  const owed = Math.max(0, r.currentBet - s.bet);
  const maxTo = s.bet + s.chips;
  // A short all-in does not reopen raising for players who already acted.
  const reopened = s.actedAt === null || r.currentBet - s.actedAt >= r.minRaise;
  const actions: Action[] = ['fold', owed ? 'call' : 'check'];
  if (reopened && maxTo > r.currentBet) actions.push('raise');
  return { actions, call: Math.min(owed, s.chips), minTo: Math.min(r.currentBet + r.minRaise, maxTo), maxTo };
}

export function apply(s: BetSeat, r: Round, action: Action, to?: number) {
  const l = legal(s, r);
  if (!l.actions.includes(action)) throw new Error('Illegal action');
  if (action === 'fold') s.folded = true;
  if (action === 'call') put(s, l.call);
  if (action === 'raise') {
    if (!Number.isInteger(to) || to! < l.minTo || to! > l.maxTo) throw new Error(`Raise to ${l.minTo}-${l.maxTo}`);
    put(s, to! - s.bet);
    if (to! - r.currentBet >= r.minRaise) r.minRaise = to! - r.currentBet;
    r.currentBet = to!;
  }
  s.actedAt = r.currentBet;
}
