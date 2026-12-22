// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (rooms lane): NOBODY IS SHUT IN BY WHAT HAPPENS TO THEM. Every room whose way out is no plain door, and
// the rooms of the great quests (closedrooms.ts), against a real server: a character dies there, relogs there, is
// there when the sim peer restarts, or is brought there by a friend's invitation without the quest. Each time either
// the server's own word puts them outside, or they may ask for it (/stuck). The two places a quest sends a character
// into once (questplace.ts) keep whoever was sent, at the arrival spot, and nobody else.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { BY_SCRIPT, LOCKED, SCRIPTED, STORY } from './closedrooms';
import { TestClient } from './helpers';
import { groupWorld, settle, until, type Friend, type GroupWorld } from './partygroup';
import { QUEST_PLACES } from '../src/core/questplace';

type At = { cellKey: string; x: number; y: number; z: number };
const ROOMS = [...Object.keys(BY_SCRIPT), ...Object.keys(SCRIPTED).filter((c) => c !== 'imperial prison ship'), ...LOCKED, ...STORY];
const HOME: At = { cellKey: '-2,-9', x: -11000, y: -71000, z: 100 };
const DOORSTEP = '3,3';
const outside = (c: string): boolean => /^-?\d+,-?\d+$/.test(c);
type Row = { room: string; who: string; journal: Record<string, number>; held: boolean };
const placeOf = (room: string) => QUEST_PLACES.find((q) => room.startsWith(q.prefix));
/** Who stands there: somebody the quest never sent, somebody it did, somebody who is done with it. */
const stages = (room: string): [string, Record<string, number>, boolean][] => {
  const q = placeOf(room);
  return q ? [['not sent', {}, false], ['sent', { [q.quest]: q.from }, true], ['done', { [q.quest]: q.done }, false]] : [['anybody', {}, false]];
};

/** Plays `rows` with four characters at once, each through its own part of them. */
async function byFour(w: GroupWorld, rows: Row[], play: (f: Friend, row: Row) => Promise<void>): Promise<void> {
  const four = [];
  for (const n of ['Avis', 'Brannoc', 'Cyra', 'Dralas']) four.push(await w.join(n));
  await Promise.all(four.map(async (f, i) => { for (let k = i; k < rows.length; k += four.length) await play(f, rows[k]!); }));
}
async function world(t: TestContext): Promise<GroupWorld> {
  return await groupWorld(t, { rules: { respawnCellKey: HOME.cellKey, respawnX: HOME.x, respawnY: HOME.y, respawnZ: HOME.z, respawnDelaySeconds: 0,
    downed: false, stuckChannelSec: 0, stuckCooldownMin: 0 }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 1000, cellLoadsPer10s: 0 } });
}
/** `f` with this journal comes in from outside and stands deep in the room. */
async function enter(w: GroupWorld, f: Friend, room: string, journal: Record<string, number>): Promise<void> {
  const doc = w.server.playerStore.getCached(f.charId)!;
  doc.journal = { ...journal };
  if (!doc.appearance) { // through character creation
    doc.appearance = { name: f.name, race: 'dark elf' } as never;
    f.c.sendEvent('ChargenComplete', {});
    await settle(200);
  }
  if (f.me.cellKey !== DOORSTEP) await w.walk(f, DOORSTEP);
  f.c.sendCellChange(room, 10, 10, 50);
  await f.c.waitUntil(() => f.me.cellKey === room, `${f.name} in ${room}`);
  f.c.sendCellChange(room, 900, 900, 50);
  await f.c.waitUntil(() => f.me.pose?.x === 900, `${f.name} deep in ${room}`);
}
/** Where /stuck, asked until it leads no further, takes them. */
async function stuckLeads(w: GroupWorld, f: Friend): Promise<string> {
  for (let i = 0; i < 3 && !outside(f.me.cellKey!); i++) {
    f.c.inbox.events.length = 0;
    f.c.sendEvent('StuckRequest', {});
    const answer = (): { name: string; value: unknown } | undefined => f.c.inbox.events.find((e) => e.name === 'AdminTeleport'
      || (e.name === 'ChatMessage' && /No safe place|cannot|can't|again in|creat/i.test(String((e.value as { text?: string }).text))));
    await until(() => answer() !== undefined, `an answer to /stuck in ${f.me.cellKey}`);
    if (answer()!.name !== 'AdminTeleport') break;
    const to = answer()!.value as At;
    f.c.sendCellChange(to.cellKey, to.x, to.y, to.z);
    await f.c.waitUntil(() => f.me.cellKey === to.cellKey && f.me.pose?.x === to.x, `${f.name} at ${to.cellKey}`);
  }
  return f.me.cellKey!;
}
const ROWS: Row[] = ROOMS.flatMap((room) => stages(room).map(([who, journal, held]) => ({ room, who, journal, held })));
const right = (room: string, held: boolean, got: string): boolean =>
  held ? got.toLowerCase() === placeOf(room)!.entry.cellKey.toLowerCase() : outside(got);
const table = (rows: string[]): void => assert.equal(rows.join('\n'), '', 'shut in');

test('a death: outside, or at the arrival spot of the place the quest sent them to', async (t) => {
  const w = await world(t), bad: string[] = [];
  await byFour(w, ROWS, async (a, { room, who, journal, held }) => {
    await enter(w, a, room, journal);
    a.c.inbox.events.length = 0;
    a.c.sendEvent('PlayerDeath', {});
    const to = (await a.c.waitEvent('PlayerResurrect')).value as At;
    if (!right(room, held, to.cellKey)) bad.push(`${room} (${who}): back at ${to.cellKey}`);
    a.c.sendCellChange(to.cellKey, to.x, to.y, to.z);
    await a.c.waitUntil(() => a.me.cellKey === to.cellKey, 'the respawn');
  });
  table(bad);
});

test('a relog: back where they stood, and /stuck leads out', async (t) => {
  const w = await world(t), bad: string[] = [];
  await byFour(w, ROWS, async (a, { room, who, journal, held }) => {
    await enter(w, a, room, journal);
    a.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
    const c = await TestClient.connect(w.server.port);
    t.after(() => c.close());
    const welcome = await c.joinExisting(a.name) as { playerRecord?: { position?: At } };
    const at = welcome.playerRecord?.position;
    if (at?.cellKey !== room) bad.push(`${room} (${who}): logged in at ${at?.cellKey}`);
    c.sendCellChange(room, 900, 900, 50);
    await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === a.charId && p.cellKey === room), 'back');
    a.c = c; a.me = w.server.roster.inWorld().find((p) => p.charId === a.charId)!; a.id = a.me.id;
    const got = await stuckLeads(w, a);
    if (!right(room, held, got)) bad.push(`${room} (${who}): /stuck leads to ${got}`);
  });
  table(bad);
});

test('a friend\'s invitation: a guest without the quest gets out, whatever stage the host is at', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc'), bad: string[] = [];
  const store = (w.server.social as unknown as { d: { store: { addInvite(f: string, to: string, k: string, now: number, ttl: number): void } } }).d.store;
  for (const room of ROOMS) {
    const q = placeOf(room);
    await enter(w, a, room, q ? { [q.quest]: q.from } : {});
    w.server.playerStore.getCached(b.charId)!.journal = {};
    if (b.me.cellKey !== DOORSTEP) await w.walk(b, DOORSTEP);
    store.addInvite(a.me.accountKey, b.me.accountKey, 'world', Date.now(), 60_000);
    b.c.inbox.events.length = 0;
    b.c.sendEvent('InviteAccept', { acct: a.me.accountKey });
    await until(() => b.c.inbox.events.some((e) => e.name === 'InviteAccepted' || e.name === 'SocialResult'), `an answer in ${room}`);
    const ok = b.c.inbox.events.find((e) => e.name === 'InviteAccepted')?.value as At | undefined;
    const closed = /^(dagoth ur|akulakhan)/.test(room); // [social] summonDenyCells: nobody is brought into Red Mountain
    if (closed !== (ok === undefined)) bad.push(`${room}: the invitation was ${ok ? 'taken' : 'refused'}`);
    if (!ok) continue;
    b.c.sendCellChange(ok.cellKey, ok.x, ok.y, ok.z);
    await b.c.waitUntil(() => b.me.cellKey === room, 'the guest is in');
    const got = await stuckLeads(w, b);
    if (!outside(got)) bad.push(`${room}: the guest's /stuck leads to ${got}`);
  }
  table(bad);
});

test('the sim peer restarts: nobody is moved, the new one gets the room and the player in it', async (t) => {
  const w = await world(t), a = await w.join('Avis'), bad: string[] = [];
  let peer = w.peer, n = 1;
  for (const room of ['magas volar', 'sotha sil, dome of udok', 'solstheim, mortrag glacier: inner ring', 'raven rock, bar', "akulakhan's chamber",
    'dagoth ur, facility cavern', 'skaal village, the greathall', 'solstheim, kolbjorn barrow', "dren plantation, dren's villa"]) {
    const q = placeOf(room);
    await enter(w, a, room, q ? { [q.quest]: q.from } : {});
    a.c.inbox.events.length = 0;
    peer.ws.terminate();
    await settle(400);
    peer = await TestClient.simPeer(w.server.port, 'peer-secret-1', `simpeer-world-${++n}`);
    const now = peer;
    t.after(() => now.close());
    const told = await peer.waitEvent('PlayerCellChange', (v) => (v as { id: number }).id === a.id, 8000).catch(() => undefined);
    if ((told?.value as { cellKey?: string } | undefined)?.cellKey !== room) bad.push(`${room}: the new sim peer was told ${JSON.stringify(told?.value)}`);
    const moved = a.c.inbox.events.filter((e) => ['AdminTeleport', 'PlayerResurrect'].includes(e.name)).map((e) => e.name);
    if (moved.length || a.me.cellKey !== room) bad.push(`${room}: the player was moved (${moved.join()}), stands in ${a.me.cellKey}`);
    const got = await stuckLeads(w, a);
    if (!right(room, q !== undefined, got)) bad.push(`${room}: /stuck leads to ${got}`);
  }
  table(bad);
});
