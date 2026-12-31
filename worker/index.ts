import { randomInt } from 'node:crypto';
import type { ClientMsg, Leader, ServerMsg } from '../shared/types.js';
import { Table, type Player } from '../server/engine/table.js';

interface CloudflareSocket extends WebSocket { accept(): void }
interface SocketPair {
  0: WebSocket;
  1: CloudflareSocket;
}
declare const WebSocketPair: new () => SocketPair;

interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

interface DurableObjectState {
  storage: DurableObjectStorage;
  waitUntil(promise: Promise<unknown>): void;
}

interface DurableObjectId {}
interface DurableObjectStub { fetch(request: Request): Promise<Response> }
interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  GAME: DurableObjectNamespace;
}

interface CloudflareResponseInit extends ResponseInit { webSocket: WebSocket }
interface Room { open: boolean; table: Table; sockets: Map<WebSocket, Player> }

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const id = env.GAME.idFromName('main');
      return env.GAME.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

export class Game {
  private readonly clients = new Set<WebSocket>();
  private readonly members = new Set<WebSocket>();
  private readonly rooms = new Map<string, Room>();
  private readonly leaders = new Map<string, Leader>();
  private readonly ready: Promise<void>;

  constructor(private readonly state: DurableObjectState) {
    this.ready = state.storage.get<Leader[]>('leaders').then(rows => {
      for (const row of rows ?? []) this.leaders.set(row.name, row);
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket upgrade required', { status: 426 });
    }
    await this.ready;

    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    server.accept();
    this.clients.add(server);
    this.online();
    setTimeout(() => this.lobby(), 100);
    server.addEventListener('message', event => this.message(server, event.data));
    server.addEventListener('close', () => {
      this.exit(server);
      this.clients.delete(server);
      this.online();
    });
    server.addEventListener('error', () => {
      this.exit(server);
      this.clients.delete(server);
      this.online();
    });

    return new Response(null, { status: 101, webSocket: client } as CloudflareResponseInit);
  }

  private send(socket: WebSocket, message: ServerMsg) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  private newCode(): string {
    const code = String(randomInt(10_000)).padStart(4, '0');
    return this.rooms.has(code) ? this.newCode() : code;
  }

  private online() {
    for (const socket of this.clients) this.send(socket, { t: 'online', n: this.clients.size });
  }

  private lobby() {
    const rooms = [...this.rooms.values()].filter(room => room.open).slice(0, 8)
      .map(room => ({
        code: room.table.code,
        players: room.table.players.filter(player => !player.gone && !player.bot).length,
        bots: room.table.players.filter(player => player.bot).length,
        playing: !room.table.idle,
      }));
    const rows = this.top();
    for (const socket of this.clients) if (!this.members.has(socket)) {
      this.send(socket, { t: 'rooms', rooms });
      this.send(socket, { t: 'leaders', rows });
    }
  }

  private top(): Leader[] {
    return [...this.leaders.values()].sort((a, b) => b.best - a.best || b.wins - a.wins).slice(0, 50);
  }

  private record(results: { name: string; chips: number; won: boolean }[]) {
    for (const result of results) {
      const row = this.leaders.get(result.name) ?? { name: result.name, best: 0, wins: 0 };
      row.best = Math.max(row.best, result.chips);
      if (result.won) row.wins++;
      this.leaders.set(result.name, row);
    }
    this.state.waitUntil(this.state.storage.put('leaders', [...this.leaders.values()]));
  }

  private exit(socket: WebSocket) {
    const room = [...this.rooms.values()].find(candidate => candidate.sockets.has(socket));
    const player = room?.sockets.get(socket);
    if (!room || !player) return;
    room.sockets.delete(socket);
    this.members.delete(socket);
    room.table.leave(player);
    if (!room.sockets.size) {
      room.table.dispose();
      this.rooms.delete(room.table.code);
    }
    this.lobby();
  }

  private message(socket: WebSocket, raw: string | ArrayBuffer | Blob) {
    try {
      const message = JSON.parse(String(raw)) as ClientMsg;
      let room = [...this.rooms.values()].find(candidate => candidate.sockets.has(socket));
      let player = room?.sockets.get(socket);

      if (message.t === 'create' || message.t === 'join' || message.t === 'quick') {
        if (room) throw new Error('Already in a room');
        if (message.t === 'join') {
          room = this.rooms.get(String(message.code).toUpperCase());
          if (!room) throw new Error('No room with that code');
        } else if (message.t === 'quick') {
          room = [...this.rooms.values()].find(candidate =>
            candidate.open && candidate.table.idle && candidate.sockets.size < 6);
        }
        if (!room) {
          const sockets = new Map<WebSocket, Player>();
          let table: Table;
          table = new Table(this.newCode(), () => {
            for (const [member, seat] of sockets) {
              this.send(member, { t: 'state', view: table.view(table.players.indexOf(seat)) });
            }
            this.lobby();
          }, message.t === 'create' && message.classic);
          table.onResult = results => this.record(results);
          room = { table, sockets, open: message.t === 'quick' };
          this.rooms.set(table.code, room);
        }

        player = room.table.add(String(message.name).trim().slice(0, 16) || 'Player');
        room.sockets.set(socket, player);
        this.members.add(socket);
        for (const [member, seat] of room.sockets) {
          this.send(member, { t: 'state', view: room.table.view(room.table.players.indexOf(seat)) });
        }
        if (message.t === 'quick' && room.table.idle && room.sockets.size === 1) room.table.start(true);
        this.lobby();
        return;
      }

      if (!room || !player) throw new Error('Join a room first');
      if (message.t === 'leave') {
        this.exit(socket);
        this.send(socket, { t: 'left' });
        return;
      }
      const seat = room.table.players.indexOf(player);
      if (message.t === 'start') room.table.start(message.bots === true);
      else if (message.t === 'lock') room.table.lock(seat, message.axis);
      else if (message.t === 'action') room.table.act(seat, message.action, message.to);
      else if (message.t === 'discard') room.table.discard(seat, message.index);
      this.lobby();
    } catch (error) {
      this.send(socket, {
        t: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
