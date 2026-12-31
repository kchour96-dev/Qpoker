import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/types.js';
import { record, top } from './leaderboard.js';
import { Table, type Player } from './engine/table.js';

const http = createServer(async (req, res) => {
  const js = req.url?.split('?')[0] === '/main.js';
  try {
    const body = await readFile(js ? 'dist/client/main.js' : 'client/index.html');
    res.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html; charset=utf-8' }).end(body);
  } catch { res.writeHead(404).end(); }
});

interface Room { open: boolean; table: Table; sockets: Map<WebSocket, Player> }
const rooms = new Map<string, Room>();
const send = (ws: WebSocket, m: ServerMsg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));
const newCode = (): string => {
  const c = String(randomInt(10_000)).padStart(4, '0');
  return rooms.has(c) ? newCode() : c;
};

const wss = new WebSocketServer({ server: http, maxPayload: 1024 });
const alive = new WeakSet<WebSocket>();
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) ws.terminate();
    else { alive.delete(ws); ws.ping(); }
  }
}, 25_000);

const online = () => { for (const ws of wss.clients) send(ws, { t: 'online', n: wss.clients.size }); };

const members = new Set<WebSocket>(); // sockets seated at a table
function lobby() {
  const list = [...rooms.values()].filter(r => r.open).slice(0, 8)
    .map(r => ({ code: r.table.code, players: r.table.players.filter(p => !p.gone && !p.bot).length, bots: r.table.players.filter(p => p.bot).length, playing: !r.table.idle }));
  for (const s of wss.clients) if (!members.has(s)) {
    send(s, { t: 'rooms', rooms: list });
    send(s, { t: 'leaders', rows: top() });
  }
}
setInterval(lobby, 2000);

wss.on('connection', ws => {
  online();
  setTimeout(lobby, 100);
  alive.add(ws);
  ws.on('pong', () => alive.add(ws));
  let room: Room | undefined, me: Player | undefined;
  const exit = () => {
    if (!room || !me) return;
    room.sockets.delete(ws);
    members.delete(ws);
    room.table.leave(me);
    if (!room.sockets.size) { room.table.dispose(); rooms.delete(room.table.code); }
    room = me = undefined;
    lobby();
  };
  ws.on('message', raw => {
    try {
      const m = JSON.parse(String(raw)) as ClientMsg;
      if (m.t === 'create' || m.t === 'join' || m.t === 'quick') {
        if (room) throw new Error('Already in a room');
        let r: Room | undefined;
        if (m.t === 'join') {
          r = rooms.get(String(m.code).toUpperCase());
          if (!r) throw new Error('No room with that code');
        } else if (m.t === 'quick') {
          r = [...rooms.values()].find(x => x.open && x.table.idle && [...x.sockets].length < 6);
        }
        if (!r) {
          const sockets = new Map<WebSocket, Player>();
          const table: Table = new Table(newCode(), () => {
            for (const [s, p] of sockets) send(s, { t: 'state', view: table.view(table.players.indexOf(p)) });
          }, m.t === 'create' && m.classic);
          table.onResult = record;
          r = { table, sockets, open: m.t === 'quick' };
          rooms.set(table.code, r);
        }
        me = r.table.add(String(m.name).trim().slice(0, 16) || 'Player');
        room = r;
        r.sockets.set(ws, me);
        members.add(ws);
        for (const [s, p] of r.sockets) send(s, { t: 'state', view: r.table.view(r.table.players.indexOf(p)) });
        if (m.t === 'quick' && r.table.idle && r.sockets.size === 1) r.table.start(true);
        return;
      }
      if (!room || !me) throw new Error('Join a room first');
      if (m.t === 'leave') { exit(); send(ws, { t: 'left' }); return; }
      const seat = room.table.players.indexOf(me);
      if (m.t === 'start') room.table.start(m.bots === true);
      else if (m.t === 'lock') room.table.lock(seat, m.axis);
      else if (m.t === 'action') room.table.act(seat, m.action, m.to);
      else if (m.t === 'discard') room.table.discard(seat, m.index);
    } catch (e) { send(ws, { t: 'error', message: (e as Error).message }); }
  });
  ws.on('close', () => { exit(); online(); });
});

http.listen(Number(process.env.PORT ?? 8080), () => console.log('http://localhost:' + (process.env.PORT ?? 8080)));
