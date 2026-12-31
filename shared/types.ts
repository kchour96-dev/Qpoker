export type Suit = 'S' | 'H' | 'D' | 'C';
export interface Card { rank: number; suit: Suit } // 2..14 (14 = ace)
export type Pos = 'top' | 'bottom' | 'left' | 'right' | 'center';
export type Board = Partial<Record<Pos, Card>>;
export type Phase = 'lobby' | 'preflop' | 'flop' | 'turn' | 'discard' | 'locked' | 'final' | 'showdown';
export type Axis = 'row' | 'column';
export type Action = 'fold' | 'check' | 'call' | 'raise';

export type ClientMsg =
  | { t: 'create'; name: string; classic: boolean }
  | { t: 'join'; name: string; code: string }
  | { t: 'quick'; name: string }
  | { t: 'leave' }
  | { t: 'start'; bots?: boolean }
  | { t: 'lock'; axis: Axis }
  | { t: 'action'; action: Action; to?: number }
  | { t: 'discard'; index: number };

export interface PublicPlayer { name: string; tag?: string; bot: boolean; chips: number; bet: number; folded: boolean; discarded: boolean; cards?: Card[] }
export interface View {
  code: string; classic: boolean; phase: Phase; you: number; turn: number; dealer: number; pot: number;
  deadline: number; now: number; board: Board; locked: Card[]; players: PublicPlayer[];
  pots: number[]; outs: number; lock?: Axis; winAxis?: Axis; doubles: boolean[]; hand: Card[]; legal: { actions: Action[]; call: number; minTo: number; maxTo: number } | null; message: string;
}
export interface TableInfo { code: string; players: number; bots: number; playing: boolean }
export interface Leader { name: string; best: number; wins: number }
export type ServerMsg = { t: 'leaders'; rows: Leader[] } | { t: 'left' } | { t: 'rooms'; rooms: TableInfo[] } | { t: 'online'; n: number } | { t: 'state'; view: View } | { t: 'error'; message: string };
