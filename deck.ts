import { randomInt } from 'node:crypto';
import type { Card, Suit } from '../../shared/types.js';
export function shuffledDeck(): Card[] {
  const d: Card[] = [];
  for (const suit of ['S', 'H', 'D', 'C'] as Suit[])
    for (let rank = 2; rank <= 14; rank++) d.push({ rank, suit });
  for (let i = d.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
