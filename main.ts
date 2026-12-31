import type { Card, ClientMsg, Pos, ServerMsg, View } from '../shared/types.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tg = (window as any).Telegram?.WebApp;
tg?.ready(); tg?.expand();

const canvas = $<HTMLCanvasElement>('table'), g = canvas.getContext('2d')!;
const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
const send = (m: ClientMsg) => { $('error').textContent = ''; ws.send(JSON.stringify(m)); };
let view: View | undefined, skew = 0;
$<HTMLInputElement>('name').value = tg?.initDataUnsafe?.user?.first_name ?? '';

const value = (id: string) => $<HTMLInputElement>(id).value;
const name = () => value('name');
for (const [id, isClassic] of [['botcross', false], ['botclassic', true]] as const)
  if ($(id)) $(id).onclick = () => { send({ t: 'create', name: name(), classic: isClassic }); send({ t: 'start', bots: true }); };
let shownTables = '', shownLeaders = '';
$('leave').onclick = () => send({ t: 'leave' });
const classic = () => $<HTMLInputElement>('classic').checked;
$('quick').onclick = () => send({ t: 'quick', name: name() });
$('create').onclick = () => send({ t: 'create', name: name(), classic: classic() });
$('code').oninput = () => { if (/^\d{4}$/.test(value('code'))) send({ t: 'join', name: name(), code: value('code') }); };
let flipAt = 0;
ws.onclose = () => { $('error').textContent = 'Disconnected. Reload and join a table again.'; };
ws.onmessage = e => {
  const m = JSON.parse(e.data) as ServerMsg;
  if (m.t === 'error') { $('error').textContent = m.message; return; }
  if (m.t === 'left') { view = undefined; $('lobby').hidden = false; $('game').classList.remove('active'); $('controls').replaceChildren(); return; }
  if (m.t === 'leaders') {
    const next = JSON.stringify(m.rows);
    if (next === shownLeaders || !m.rows.length) return; // keeps the scroll position
    shownLeaders = next;
    $('leaders').replaceChildren(...m.rows.map((r, i) => {
      const line = Object.assign(document.createElement('div'), { className: 'leader-row' });
      line.append(...[`${i + 1}. ${r.name}`, `${r.best} chips · ${r.wins} wins`].map((t, k) =>
        Object.assign(document.createElement('span'), { textContent: t, className: k ? 'score' : '' })));
      return line;
    }));
    return;
  }
  if (m.t === 'rooms') {
    if (JSON.stringify(m.rooms) === shownTables) return;
    shownTables = JSON.stringify(m.rooms);
    $('tables').replaceChildren(...(m.rooms.length ? m.rooms.map(r => {
      const b = Object.assign(document.createElement('button'), { disabled: r.playing || r.players >= 6, onclick: () => send({ t: 'join', name: name(), code: r.code }) });
      b.append(...[`Table ${r.code}`, `${r.players} player(s) + ${r.bots} bot(s) · ${r.playing ? 'Playing' : 'Join'}`].map(t => Object.assign(document.createElement('span'), { textContent: t })));
      return b;
    }) : ['No open tables yet']));
    return;
  }
  if (m.t === 'online') { $('online').textContent = `● ${m.n} online`; return; }
  if (m.view.board.center && !view?.board.center) flipAt = Date.now() + 150; // hit-stop before the Pivot
  view = m.view; skew = view.now - Date.now();
  $('lobby').hidden = true; $('game').classList.add('active');
  $('room-code').textContent = `ROOM ${view.code}`;
  controls(view); draw();
};

function row(cls: string) {
  const d = Object.assign(document.createElement('div'), { className: `ctrl-row ${cls}` });
  $('controls').append(d);
  return d;
}

function controls(v: View) {
  $('controls').replaceChildren();
  const add = (parent: HTMLElement, label: string, cls: string, fn: () => void) => {
    const b = Object.assign(document.createElement('button'), { textContent: label, className: cls, onclick: fn });
    parent.append(b);
    return b;
  };
  if (v.phase === 'lobby' || v.phase === 'showdown') { const d = row('main');
    add(d, v.players[v.you].chips === 0 ? 'Refill 1,000 & deal' : 'Deal hand', 'btn-go', () => send({ t: 'start' }));
    if (v.players.length < 4) add(d, 'Deal with bots', 'btn-secondary', () => send({ t: 'start', bots: true }));
    return; }
  if (!v.classic && (v.phase === 'flop' || v.phase === 'turn') && !v.lock && !v.players[v.you].folded) {
    const pick = row('quick quick-btns');
    for (const axis of ['row', 'column'] as const) add(pick, `Lock ${axis === 'row' ? 'ROW' : 'COL'} (+25%)`, '', () => send({ t: 'lock', axis }));
  }
  const l = v.legal;
  if (!l) return;
  let to = l.minTo;
  let raise: HTMLButtonElement | undefined;
  if (l.actions.includes('raise')) {
    const quick = row('quick quick-btns'), bar = row('raise-bar');
    const slider = Object.assign(document.createElement('input'), { type: 'range', min: String(l.minTo), max: String(l.maxTo), value: String(to) });
    slider.setAttribute('aria-label', 'Raise amount');
    const box2 = Object.assign(document.createElement('input'), { type: 'number', min: String(l.minTo), max: String(l.maxTo), value: String(to) });
    box2.setAttribute('aria-label', 'Raise amount');
    const set = (n: number) => {
      to = Math.round(Math.max(l.minTo, Math.min(l.maxTo, n)));
      slider.value = box2.value = String(to);
      if (raise) raise.textContent = `▲ Raise ${to}`;
    };
    slider.oninput = () => set(Number(slider.value));
    box2.onchange = () => set(Number(box2.value) || l.minTo);
    bar.append(box2, slider);
    const base = v.players[v.you].bet + l.call;
    add(quick, 'Min', '', () => set(l.minTo));
    add(quick, 'Pot', '', () => set(base + v.pot + l.call));
    add(quick, '¾ Pot', '', () => set(base + (v.pot + l.call) * 0.75));
    add(quick, 'Max', '', () => set(l.maxTo));
  }
  const main = row('main');
  add(main, '✕ Fold', 'btn-fold', () => send({ t: 'action', action: 'fold' }));
  const stay = l.call ? 'call' : 'check';
  add(main, l.call ? `✓ Call ${l.call}` : '✓ Check', 'btn-call', () => send({ t: 'action', action: stay }));
  if (l.actions.includes('raise')) raise = add(main, `▲ Raise ${to}`, 'btn-raise', () => send({ t: 'action', action: 'raise', to }));
}

function text(s: string, x: number, y: number, size = 14, color = '#fdf3dc', max = 400) {
  g.fillStyle = color; g.font = `600 ${size}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(s, x, y, max);
}

function box(x: number, y: number, w: number, h: number, fill: string, edge?: string) {
  g.beginPath(); g.roundRect(x, y, w, h, 7); g.fillStyle = fill; g.fill();
  if (edge) { g.strokeStyle = edge; g.lineWidth = 2; g.stroke(); }
}

function card(x: number, y: number, c?: Card, locked = false, w = 46, h = 62) {
  if (!c) return box(x, y, w, h, '#7d2b35', '#e9ac3e');
  box(x, y, w, h, locked ? '#8d918c' : '#fffaf0');
  const label = ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' } as Record<number, string>)[c.rank] ?? String(c.rank);
  const color = locked ? '#3d403c' : c.suit === 'H' || c.suit === 'D' ? '#b3261e' : '#17202a';
  const suit = { S: '♠', H: '♥', D: '♦', C: '♣' }[c.suit];
  if (h >= 56) { // large face: rank above suit
    text(label, x + w / 2, y + h * 0.3, w * 0.48, color, w - 4);
    text(suit, x + w / 2, y + h * 0.71, w * 0.6, color, w - 4);
  } else text(label + suit, x + w / 2, y + h / 2, w * 0.42, color, w - 4);
  if (locked) { g.strokeStyle = '#5a1f27'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 5, y + h - 5); g.lineTo(x + w - 5, y + 5); g.stroke(); }
}

const CROSS: Record<Pos, [number, number]> = { top: [187, 142], left: [134, 209], center: [187, 209], right: [240, 209], bottom: [187, 276] };
const HAND_X = (i: number, n: number) => 210 - n * 29 + i * 58;
// Seat spots clockwise from you, chosen by player count.
const SPOTS: [number, number][] = [[210, 448], [52, 338], [52, 150], [210, 62], [368, 150], [368, 338]];
const LAYOUT: Record<number, number[]> = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 5], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };
const COLORS = ['#e8a33d', '#d9689a', '#5cbfa8', '#7c8cf0', '#e0705a', '#9fbf4d'];

function chip(x: number, y: number, color: string) {
  for (const dy of [4, 0]) { disc(x, y + dy, 7, '#f4f1e8'); disc(x, y + dy, 5, color); }
}

function disc(x: number, y: number, r: number, fill: string) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
}

function draw() {
  const v = view;
  if (!v) return;
  const dead = new Set(v.locked.map(c => c.rank));
  const playing = v.phase !== 'lobby';
  g.clearRect(0, 0, 420, 660);
  // All-computer table: one clear header replaces the tag on every name.
  const solo = v.players.every((p, i) => i === v.you || p.bot);
  text(`${v.classic ? "Texas Hold'em" : 'Cross-Cut'}  ·  ${solo ? 'Practice vs computer players' : `Room ${v.code}`}`, 210, 13, 13, '#9aa6c8');
  g.beginPath(); g.roundRect(40, 66, 340, 384, 160);
  const felt = g.createRadialGradient(210, 250, 30, 210, 260, 230);
  felt.addColorStop(0, '#1a6fd1'); felt.addColorStop(1, '#0a3672');
  g.fillStyle = felt; g.fill(); g.lineWidth = 20; g.strokeStyle = '#0b0b0d'; g.stroke();
  g.lineWidth = 2; g.strokeStyle = '#4b4f57'; g.stroke();
  v.players.forEach((p, i) => {
    const [x, y] = SPOTS[LAYOUT[v.players.length][(i - v.you + v.players.length) % v.players.length]];
    const out = p.folded && playing;
    if (v.doubles[i]) disc(x, y - 16, 29, '#f2c14e');
    if (i === v.turn) disc(x, y - 16, 27, '#8fce55');
    disc(x, y - 16, 23, out ? '#59627e' : COLORS[i % 6]);
    text(p.name[0].toUpperCase(), x, y - 15, 22, '#14182a');
    box(x - 46, y + 8, 92, 34, '#1b1e1d', i === v.turn ? '#8fce55' : undefined);
    text(`${i === v.you ? 'You' : p.name}${p.bot && !solo ? ' 🤖' : ''}`, x, y + 18, 12, out ? '#7d86a3' : '#eef1fb', 86);
    text(p.chips === 0 && v.phase === 'showdown' ? 'OUT' : out ? 'Folded' : `${p.chips}`, x, y + 33, 12, '#f2c66d', 86);
    if (playing && (p.tag || p.bet) && !(v.phase === 'showdown')) {
      const tint: Record<string, string> = { CALL: '#2e9e4f', CHECK: '#4a5563', RAISE: '#e07b1f', FOLD: '#6b7280', 'ALL-IN': '#d3303c' };
      box(x - 46, y + 44, 92, 16, tint[p.tag ?? ''] ?? '#4a5563');
      text(`${p.tag ?? 'BET'}${p.bet ? ` ${p.bet}` : ''}`, x, y + 52, 11, '#fff', 88);
    }
    if (i !== v.you && playing && !out) {
      if (p.cards) p.cards.forEach((c, k) => card(x - 30 + k * 31, y - 40, c, dead.has(c.rank), 29, 40));
      else for (let k = 0; k < 2; k++) box(x + 17 + k * 8, y - 36, 17, 25, '#e0862f', '#fff1d6');
    }
  });
  // Dealer button is drawn last so cards never hide it.
  if (playing && v.players[v.dealer]) {
    const [dx, dy] = SPOTS[LAYOUT[v.players.length][(v.dealer - v.you + v.players.length) % v.players.length]];
    disc(dx - 38, dy - 4, 9, '#fdf3dc'); text('D', dx - 38, dy - 3, 11, '#14182a');
  }
  const spots: [Pos, number, number][] = v.classic
    ? (['left', 'top', 'center', 'bottom', 'right'] as Pos[]).map((pos, i) => [pos, 89 + i * 50, 225])
    : (Object.keys(CROSS) as Pos[]).map(pos => [pos, ...CROSS[pos]]);
  for (const [pos, x, y] of spots) {
    const pivot = !v.classic && pos === 'center';
    const c = pivot && Date.now() < flipAt ? undefined : v.board[pos];
    const unpicked = v.winAxis === 'row' ? pos === 'top' || pos === 'bottom' : v.winAxis === 'column' && (pos === 'left' || pos === 'right');
    g.globalAlpha = unpicked ? 0.4 : 1;
    if (c) card(x, y, c);
    else box(x, y, 46, 62, '#0e4b93');
    if (pivot) { g.strokeStyle = '#f2c14e'; g.lineWidth = 3; g.strokeRect(x - 3, y - 3, 52, 68); if (!c) text('★', x + 23, y + 31, 26, '#f2c14e'); }
    g.globalAlpha = 1;
  }
  if (v.pots.length > 1) v.pots.slice(0, 4).forEach((amount, i) => { box(150, 340 + i * 20, 120, 18, '#082a55', '#f2c14e'); text(`${i ? 'SIDE' : 'MAIN'} ${amount}`, 210, 349 + i * 20, 12); });
  else { ['#c0392b', '#2e9e4f', '#7b4fc9'].forEach((color, k) => { for (let n = 0; n <= k; n++) chip(128 + k * 16, 350 - n * 5, color); }); text(`Pot ${v.pot}`, 214, 350, 17, '#fdf3dc'); }
  if (v.locked.length) text('Locked ranks', 210, 367, 11, '#9aa6c8');
  v.locked.forEach((c, i) => card(210 - v.locked.length * 17 + i * 34, 376, c, true, 30, 28));
  v.hand.forEach((c, i) => card(HAND_X(i, v.hand.length), 516, c, dead.has(c.rank), 52, 70));
  if (v.outs) { text(`${v.outs} Pivot outs`, 210, 592, 11, '#f2c14e'); for (let i = 0; i < Math.min(v.outs, 20); i++) disc(210 - Math.min(v.outs, 20) * 4 + i * 8, 506, 3, '#f2c14e'); }
  if (v.lock) text(`Locked: ${v.lock === 'row' ? 'ROW' : 'COL'}`, 210, 506 - (v.outs ? 12 : 0), 12, '#f2c14e');
  const cutting = v.phase === 'discard' && v.hand.length === 3 && !v.players[v.you].folded;
  const hint = cutting ? 'Tap a card to cut it' : v.legal ? 'Your turn' : v.turn >= 0 ? `${v.players[v.turn].name} is thinking…` : '';
  text(hint, 210, v.outs ? 606 : 598, 15, '#8fce55');
  (solo ? v.message.replace(' (BOT)', '') : v.message).split('; ').slice(0, 3).forEach((line, i) => text(line, 210, 614 + i * 14, 12));
  if (v.deadline) {
    const left = Math.max(0, v.deadline - (Date.now() + skew));
    box(60, 652, 300, 6, '#1b1e1d');
    box(60, 652, Math.max(1, 300 * Math.min(1, left / 15000)), 6, left < 5000 ? '#f0646c' : '#8fce55');
    text(`${Math.ceil(left / 1000)}s`, 385, 653, 11);
  }
}
setInterval(draw, 200);

canvas.onclick = e => {
  if (view?.phase === 'showdown') { send({ t: 'start' }); return; }
  if (view?.phase !== 'discard' || view.hand.length !== 3) return;
  const box = canvas.getBoundingClientRect();
  const x = (e.clientX - box.left) * 420 / box.width, y = (e.clientY - box.top) * 660 / box.height;
  const index = [0, 1, 2].find(i => x >= HAND_X(i, 3) && x <= HAND_X(i, 3) + 52 && y >= 516 && y <= 586);
  if (index !== undefined) send({ t: 'discard', index });
};
