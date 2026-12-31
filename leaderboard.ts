import { readFileSync, writeFile } from 'node:fs';
import type { Leader } from '../shared/types.js';

const FILE = process.env.LEADERBOARD_FILE ?? 'leaderboard.json';
const scores = new Map<string, Leader>();
try { for (const row of JSON.parse(readFileSync(FILE, 'utf8')) as Leader[]) scores.set(row.name, row); } catch { /* first run */ }

export const top = (): Leader[] => [...scores.values()].sort((a, b) => b.best - a.best || b.wins - a.wins).slice(0, 50);

export function record(results: { name: string; chips: number; won: boolean }[]) {
  for (const r of results) {
    const row = scores.get(r.name) ?? { name: r.name, best: 0, wins: 0 };
    row.best = Math.max(row.best, r.chips);
    if (r.won) row.wins++;
    scores.set(r.name, row);
  }
  writeFile(FILE, JSON.stringify([...scores.values()]), err => { if (err) console.error(err); });
}
