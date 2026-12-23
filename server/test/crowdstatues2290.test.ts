// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2290: past the display cap (or the radius) a client was still told of everybody's cell change, built the copy,
// and nobody ever moved that copy or took it away. Played on the real server; each client keeps the bodies the way
// global.lua does (MP_PlayerCellChange, MP_MoveBatch, MP_PlayerLeaveView, spawnPuppet's test of the known cell).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { cellsVisible } from '../src/core/movement';
import { TestClient, tmpDataDir } from './helpers';

const CAP = Number(process.env.CAP ?? 5), CROWD = Number(process.env.CROWD ?? 14); // CAP=50 CROWD=100: a full square
type J = { id: number; cellKey: string; x: number; y: number };
type Body = { x: number; y: number };
const IDENTITY = new Set(['PlayerAppearance', 'PlayerEquipment', 'AvatarActiveSpells', 'PlayerStatsDynamic']);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a client's screen holds, from what the server sent it, in the order it was sent. */
class Screen {
  bodies = new Map<number, Body>();
  most = 0;
  gone = 0; // bodies taken away
  blind = 0; // bodies built of somebody whose cell is not known: behind a door that can be the room just left (OT3-1066)
  /** How each player looks, as the client files it: it is told of everybody in the nine cells, shown or not. */
  known = new Map<number, Map<string, unknown>>();
  heard = { events: 0, batches: 0, poses: 0 };
  private cellOf = new Map<number, string>();
  private readonly log: ({ e: { name: string; value: unknown } } | { b: { entries: { id: number; pose: Body }[] } })[] = [];
  constructor(readonly c: TestClient, public cell: string) { // in the order it came, whatever the test takes out of the inbox
    const { events, batches } = c.inbox;
    const pushE = events.push.bind(events), pushB = batches.push.bind(batches);
    events.push = (...m) => { for (const e of m) this.log.push({ e }); return pushE(...m); };
    batches.push = (...m) => { for (const b of m) this.log.push({ b }); return pushB(...m); };
  }
  read(): this {
    const all = this.log.splice(0);
    for (const m of all) {
      if ('b' in m) {
        this.heard.batches++; this.heard.poses += m.b.entries.length;
        for (const { id, pose } of m.b.entries) {
          const known = this.cellOf.get(id);
          if (id === this.c.playerId || (!this.bodies.has(id) && known !== undefined && !cellsVisible(this.cell, known))) continue;
          if (!this.bodies.has(id) && known === undefined) this.blind++;
          this.bodies.set(id, { x: pose.x, y: pose.y });
        }
      } else {
        const v = m.e.value as J;
        this.heard.events++;
        if (IDENTITY.has(m.e.name)) {
          let k = this.known.get(v.id);
          if (!k) this.known.set(v.id, (k = new Map()));
          k.set(m.e.name, v);
        }
        if (m.e.name === 'PlayerLeaveView' && this.bodies.has(v.id)) this.gone++;
        if (m.e.name === 'PlayerLeaveView') { this.bodies.delete(v.id); this.cellOf.delete(v.id); }
        if (m.e.name === 'PlayerCellChange' && v.id !== this.c.playerId) {
          this.cellOf.set(v.id, v.cellKey);
          if (cellsVisible(this.cell, v.cellKey)) this.bodies.set(v.id, { x: v.x, y: v.y }); else this.bodies.delete(v.id);
        }
      }
      this.most = Math.max(this.most, this.bodies.size);
    }
    return this;
  }
}

const look = (i: number) => ({ name: nameOf(i), race: 'dark elf', isMale: true, head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', class: 'warrior', birthsign: '' });
const nameOf = (i: number) => `P${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + i % 26)}`;

async function square(t: { after(fn: () => unknown): void }, n: number, cap: number) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { login: { allowHarnessAuth: true }, server: { password: 'peer-secret-1' }, limits: { maxConnsPerIp: 300, loginPerMinPerIp: 100_000, maxVisiblePlayers: cap } as never },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, 'peer-secret-1');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const all: Screen[] = [], tokens: string[] = [];
  const at = (i: number) => ({ x: 1000 + i * 40, y: 1000 });
  for (let i = 0; i < n; i++) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const screen = new Screen(c, '0,0');
    const { playerId, welcome } = await c.joinAsNew(nameOf(i), 'hunter22');
    c.playerId = playerId;
    tokens.push(welcome['sessionToken'] as string);
    c.sendEvent('PlayerAppearance', look(i));
    c.sendCellChange('0,0', at(i).x, at(i).y, 0);
    all.push(screen);
  }
  await wait(500);
  return { server, peer, all, at, tokens, id: (i: number) => all[i]!.c.playerId! };
}

test('2290: a full square: nobody is left standing whom the server does not show', async (t) => {
  const { all, at, peer } = await square(t, CROWD, CAP);
  for (const s of all) s.read();
  const sum = (k: 'events' | 'batches' | 'poses') => Math.round(all.reduce((n, s) => n + s.heard[k], 0) / all.length);
  t.diagnostic(`while ${CROWD} came in, each heard: ${sum('events')} events, ${sum('batches')} batches with ${sum('poses')} poses; most bodies on a screen ${Math.max(...all.map((s) => s.most))}`);
  const toldPeer = new Set(peer.inbox.events.filter((e) => e.name === 'PlayerCellChange').map((e) => (e.value as J).id));
  for (const s of all) assert.ok(toldPeer.has(s.c.playerId!), 'the simulator has everybody');
  for (const s of all) assert.ok(s.read().bodies.size <= CAP, `${s.bodies.size} bodies on one screen, the cap is ${CAP}`);
  // Everybody takes a step: a body that did not follow is a statue.
  all.forEach((s, i) => s.c.sendMove({ x: at(i).x, y: 1100, z: 0 }));
  await wait(400);
  let statues = 0;
  const before = sum('events'), batchesBefore = sum('batches');
  for (const s of all) for (const b of s.read().bodies.values()) if (b.y !== 1100) statues++;
  t.diagnostic(`everybody took one step, each heard: ${sum('events') - before} events, ${sum('batches') - batchesBefore} batches; ${statues} bodies did not follow`);
  assert.equal(statues, 0);
  // The last of the row crosses into the next cell, still in everybody's sight: the first few do not see them, now or later.
  const last = all[CROWD - 1]!;
  last.cell = '1,0';
  last.c.sendCellChange('1,0', 8200, 1100, 0);
  await wait(400);
  const first = all[0]!.read();
  assert.ok(!first.bodies.has(last.c.playerId!), 'no body left at the border');
  assert.equal(first.bodies.size, CAP);
  // ...and once places are free, whoever was held back is shown: nobody stays unseen.
  for (let i = 1; i < CROWD - 2; i++) all[i]!.c.sendCellChange('40,40', 0, 0, 0);
  for (const t0 = Date.now(); Date.now() - t0 < 10_000 && !(first.read().bodies.has(last.c.playerId!) && first.bodies.has(all[CROWD - 2]!.c.playerId!));) await wait(50);
  assert.ok(first.bodies.has(last.c.playerId!) && first.bodies.has(all[CROWD - 2]!.c.playerId!), 'shown when there is room');
});

test('2290: somebody held back who comes back from another cell is shown when there is room', async (t) => {
  const { all } = await square(t, 6, 3);
  const [me] = all as [Screen], far = all[5]!;
  const id = far.c.playerId!;
  for (const s of all) s.read();
  far.c.sendCellChange('9,9', 80000, 80000, 0); // gone: my client knows them in 9,9
  await wait(300); me.read();
  far.c.sendCellChange('0,0', 7000, 7000, 0); // back, the farthest: held back
  await wait(300);
  assert.ok(!me.read().bodies.has(id));
  for (const s of all.slice(1, 4)) s.c.sendCellChange('40,40', 0, 0, 0);
  await wait(400);
  assert.ok(me.read().bodies.has(id), 'there is room now');
});

test('2290: with room for all, who comes in is on every screen at once and moves there', async (t) => {
  const { all, at } = await square(t, 4, 50);
  for (const s of all) assert.equal(s.read().bodies.size, 3);
  all[3]!.c.sendMove({ x: at(3).x, y: 1200, z: 0 });
  await wait(300);
  assert.equal(all[0]!.read().bodies.get(all[3]!.c.playerId!)?.y, 1200);
});

test('2290: the next nearest gets a body at once and complete when somebody shown walks away', async (t) => {
  const { all, id, peer } = await square(t, 7, 3); // I am 0; 1, 2, 3 are shown, 4 is next
  const me = all[0]!, next = all[4]!;
  assert.deepEqual([...me.read().bodies.keys()].sort(), [id(1), id(2), id(3)].sort());
  // While nobody shows them to me they change: a helmet, a weapon out, a spell, a death.
  next.c.sendEvent('PlayerInventory', { items: [{ id: 'chitin helm', n: 1 }, { id: 'chitin dagger', n: 1 }] });
  next.c.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[0, 'chitin helm'], [16, 'chitin dagger']]) });
  next.c.sendEvent('PlayerSpellbook', { add: ['invisibility'] });
  next.c.sendEvent('PlayerActiveSpells', { add: [{ key: '9', id: 'invisibility', effects: [0] }], remove: [] });
  next.c.sendMove({ x: 1160, y: 1000, z: 0, flags: 16 }); // bit 4: the weapon is out
  const dead = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: id(4), hp: { c: 0, b: 40 }, mp: { c: 5, b: 5 }, ft: { c: 5, b: 5 } }] }), 100);
  await wait(500);
  clearInterval(dead);
  me.read();
  assert.ok(!me.bodies.has(id(4)));
  const known = me.known.get(id(4))!;
  assert.equal((known.get('PlayerAppearance') as { race?: string })?.race, 'dark elf');
  assert.match(JSON.stringify(known.get('PlayerEquipment')), /chitin helm.*chitin dagger/);
  assert.match(JSON.stringify(known.get('AvatarActiveSpells')), /invisibility/);
  assert.equal((known.get('PlayerStatsDynamic') as { hp?: { c: number } })?.hp?.c, 0, 'known to lie dead');
  const t0 = Date.now();
  all[1]!.c.sendCellChange('40,40', 0, 0, 0);
  while (!me.read().bodies.has(id(4)) && Date.now() - t0 < 2_000) await wait(5);
  const took = Date.now() - t0;
  t.diagnostic(`a body for the next one after ${took} ms`);
  assert.ok(took < 400, `${took} ms`); // two ticks and the way there and back
  assert.equal(me.bodies.size, 3);
  assert.equal(all.reduce((n, s) => n + s.read().blind, 0), 0, 'their cell is told before their first pose');
});

test('2290: party, trade, duel, a whisper and a fight: always shown, however many stand nearer', async (t) => {
  const { all, id, server, peer } = await square(t, 12, 4);
  const me = all[0]!;
  const shown = (i: number) => me.read().bodies.has(id(i));
  const say = async (i: number, name: string, body: object) => { all[i]!.c.sendEvent(name, body as never); await wait(250); };
  const acct = (i: number) => server.roster.get(id(i))!.accountKey;
  for (const i of [7, 8, 9, 10, 11]) assert.ok(!shown(i), `P${i} is too far to be shown`);
  // Somebody who has no body here is written to, traded with, challenged and invited as before.
  await say(0, 'ChatSend', { channel: 'whisper', to: nameOf(11), text: 'over here' });
  assert.ok(all[11]!.c.inbox.events.some((e) => e.name === 'ChatMessage' && (e.value as { text?: string }).text === 'over here'), 'the whisper arrives');
  assert.ok(shown(11), 'whom I write to');
  assert.ok(!all[11]!.read().bodies.has(id(0)), 'but nobody writes themselves onto my screen');
  await say(0, 'TradeRequest', { name: nameOf(10) });
  await say(10, 'TradeAccept', { name: nameOf(0) });
  assert.ok(shown(10) && shown(11), 'the partner of a trade');
  assert.ok(all[10]!.read().bodies.has(id(0)), 'and I for them');
  await say(0, 'DuelRequest', { name: nameOf(9) });
  await say(9, 'DuelRequest', { name: nameOf(0) });
  assert.ok(shown(9) && shown(10) && shown(11), 'who duels with me');
  await say(0, 'PartyInvite', { acct: acct(8) });
  await say(8, 'PartyAccept', { acct: acct(0) });
  assert.ok(shown(8) && shown(9) && shown(10) && shown(11), 'the party');
  assert.equal(me.bodies.size, 4);
  await say(0, 'TradeCancel', {});
  await wait(200);
  assert.ok(!shown(6));
  peer.sendEvent('AvatarBlow', { id: id(6), ok: true, pid: id(0) }); // P6 struck me
  await wait(250);
  assert.ok(shown(6) && all[6]!.read().bodies.has(id(0)), 'who fights me, and I for them');
  assert.ok(!shown(10) && shown(8) && shown(9) && shown(11), 'the trade is over: the place goes to somebody else');
});

test('2290: a party friend far off in the open keeps their body, however many strangers stand nearer', async (t) => {
  const { all, id, server } = await square(t, 16, 50); // 0 and 15 are friends; 1 to 14 stand beside 0, more than the 12 who are shown at any distance
  const me = all[0]!, friend = all[15]!;
  const walk = async (i: number) => { all[i]!.c.sendCellChange('1,0', 16_300, 1000, 0); await wait(400); }; // the next cell, 15,300 away: past the radius, also for whoever was in view
  await walk(14);
  assert.ok(!me.read().bodies.has(id(14)), 'a stranger at that distance is not shown');
  me.c.sendEvent('PartyInvite', { acct: server.roster.get(id(15))!.accountKey });
  await wait(250);
  friend.c.sendEvent('PartyAccept', { acct: server.roster.get(id(0))!.accountKey });
  await wait(250);
  await walk(15);
  assert.ok(me.read().bodies.has(id(15)), 'the friend is');
  assert.ok(friend.read().bodies.has(id(0)), 'and I for them');
  assert.ok(!me.bodies.has(id(14)));
});

test('2290: who steps to and fro at the edge of the shown does not come and go', async (t) => {
  const { all, at, id } = await square(t, 8, 4); // 4 is the last shown, 5 the first who is not, 40 units farther
  const me = all[0]!;
  me.read(); me.gone = 0;
  for (let k = 0; k < 10; k++) {
    all[5]!.c.sendMove({ x: at(5).x - (k % 2 === 0 ? 60 : 0), y: 1000, z: 0 }); // 20 nearer than 4, and back
    await wait(100);
  }
  me.read();
  assert.equal(me.gone, 0);
  assert.ok(me.bodies.has(id(4)) && !me.bodies.has(id(5)));
});

test('2290: who comes back after a dropped line gets no body for a moment on a full screen, and one when there is room', async (t) => {
  const { server, all, id, tokens } = await square(t, 6, 3); // on my screen 1, 2, 3; 5 is the farthest
  const me = all[0]!, far = all[5]!;
  assert.ok(!me.read().bodies.has(id(5)));
  far.c.close();
  await far.c.closed;
  await wait(200);
  const from = me.c.inbox.events.length;
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  back.hello();
  await back.waitJson('SessionHelloOk');
  back.sendJson({ t: 'SessionResume', token: tokens[5]! });
  const nid = (await back.waitJson('SessionWelcome'))['playerId'] as number;
  back.sendJson({ t: 'SessionReady' });
  await wait(400);
  const told = me.c.inbox.events.slice(from).filter((e) => e.name === 'PlayerCellChange' && (e.value as J).id === nid);
  assert.ok(server.roster.get(nid)?.inWorld && server.roster.get(nid)?.cellKey === '0,0', 'back in the square');
  assert.equal(told.length, 0, 'no body ordered that the next tick takes away');
  assert.ok(!me.read().bodies.has(nid));
  for (const s of all.slice(1, 4)) s.c.sendCellChange('40,40', 0, 0, 0);
  await wait(400);
  assert.ok(me.read().bodies.has(nid), 'there is room now');
});
