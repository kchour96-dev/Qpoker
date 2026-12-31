export interface Contribution { total: number; folded: boolean }
export interface Pot { amount: number; eligible: number[] }

export function sidePots(players: Contribution[]): Pot[] {
  const levels = [...new Set(players.map(p => p.total).filter(t => t > 0))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const level of levels) {
    const amount = players.reduce((sum, p) => sum + Math.max(0, Math.min(p.total, level) - prev), 0);
    const eligible = players.flatMap((p, i) => (!p.folded && p.total >= level ? [i] : []));
    const last = pots[pots.length - 1];
    // Merge dead layers and layers contested by the same players.
    if (last && (!eligible.length || eligible.join() === last.eligible.join())) last.amount += amount;
    else pots.push({ amount, eligible });
    prev = level;
  }
  return pots;
}

/** `order` lists seats starting left of the dealer; odd chips go in that order. */
export function payouts(pots: Pot[], scores: number[], order: number[]): number[] {
  const won = scores.map(() => 0);
  for (const pot of pots) {
    const best = Math.max(...pot.eligible.map(i => scores[i]));
    const winners = order.filter(i => pot.eligible.includes(i) && scores[i] === best);
    winners.forEach((i, k) => { won[i] += Math.floor(pot.amount / winners.length) + (k < pot.amount % winners.length ? 1 : 0); });
  }
  return won;
}
