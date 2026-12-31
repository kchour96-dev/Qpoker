import type { Board, Card } from '../../shared/types.js';
const NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

/** Scores up to 5 live cards. Straights and flushes need all 5. */
export function score(cards: Card[]): number {
  const n = new Map<number, number>();
  for (const c of cards) n.set(c.rank, (n.get(c.rank) ?? 0) + 1);
  const g = [...n.keys()].sort((a, b) => n.get(b)! - n.get(a)! || b - a);
  const a = n.get(g[0]) ?? 0, b = n.get(g[1]) ?? 0;
  const flush = cards.length === 5 && cards.every(c => c.suit === cards[0].suit);
  let straight = 0;
  if (cards.length === 5 && g.length === 5) {
    if (g[0] - g[4] === 4) straight = g[0];
    else if (g[0] === 14 && g[1] === 5) straight = 5;
  }
  const cat = straight && flush ? 8 : a === 4 ? 7 : a === 3 && b === 2 ? 6 : flush ? 5 : straight ? 4 : a === 3 ? 3 : a === 2 && b === 2 ? 2 : a === 2 ? 1 : 0;
  const ties = straight ? [straight] : g;
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 15 + (ties[i] ?? 0);
  return v;
}

/** 2 hole cards + the row OR the column. Cards of a locked rank are dead. */
export function evaluate(hole: Card[], board: Required<Board>, locked: ReadonlySet<number>, only?: 'row' | 'column') {
  const lines = { row: [board.left, board.center, board.right], column: [board.top, board.center, board.bottom] };
  const [best] = (Object.entries(lines) as ['row' | 'column', Card[]][])
    .filter(([axis]) => !only || axis === only)
    .map(([axis, line]) => ({ axis, score: score([...hole, ...line].filter(c => !locked.has(c.rank))) }))
    .sort((x, y) => y.score - x.score);
  return { ...best, name: NAMES[Math.floor(best.score / 15 ** 5)] };
}

/** Texas Hold'em: best 5 of the 2 hole cards and 5 board cards. */
export function evaluateClassic(hole: Card[], board: Required<Board>) {
  const all = [...hole, ...Object.values(board)];
  let best = 0;
  for (let a = 0; a < all.length; a++)
    for (let b = a + 1; b < all.length; b++)
      best = Math.max(best, score(all.filter((_, i) => i !== a && i !== b)));
  return { score: best, name: NAMES[Math.floor(best / 15 ** 5)] };
}

/** Both lines make at least a pair of the same category. */
export function doubleHit(hole: Card[], b: Required<Board>): boolean {
  const cat = (line: Card[]) => Math.floor(score([...hole, ...line]) / 15 ** 5);
  const row = cat([b.left, b.center, b.right]);
  return row > 0 && row === cat([b.top, b.center, b.bottom]);
}

/** Unseen Pivot cards that complete a straight or flush. Uses only what this player can see. */
export function pivotOuts(hole: Card[], b: Required<Board>): number {
  const seen = [...hole, b.left, b.right, b.top, b.bottom];
  let outs = 0;
  for (const suit of ['S', 'H', 'D', 'C'] as const)
    for (let rank = 2; rank <= 14; rank++) {
      if (seen.some(c => c.rank === rank && c.suit === suit)) continue;
      const hit = [[b.left, b.right], [b.top, b.bottom]].some(pair => {
        const cat = Math.floor(score([...hole, ...pair, { rank, suit }]) / 15 ** 5);
        return cat === 4 || cat === 5 || cat === 8;
      });
      if (hit) outs++;
    }
  return outs;
}
