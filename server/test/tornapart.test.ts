// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (rooms lane): FRIENDS TORN APART. Every script of the three games that carries the player somewhere, once for a party of two in both
// orders: the leader is taken and the friend stays, and the other way round. Each time against a real server: whoever goes arrives and is not sent
// back, whoever stays is left where they are and is offered no ride, each of them sees their own world while they are apart, both are still one
// party, and a friend who comes after sees the leader's world again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, type Friend, type GroupWorld } from './partygroup';

const BY_HAND = process.env.OMW_TORN_APART !== '1' && 'by hand: OMW_TORN_APART=1 (minutes, and it leans on the clock)';
type At = readonly [string, number, number, number];
/** from, to, the quests of whoever goes. */
const TRIPS: readonly [string, string, At, Record<string, number>][] = [
  ['Almalexia sends them to the Clockwork City', 'mournhold temple: high chapel', ['Sotha Sil, Outer Flooded Halls', -50, -124, -37], { tr_sothasil: 20 }],
  ['the Mazed Band, out of the Dome of Sotha Sil', 'sotha sil, dome of sotha sil', ['Mournhold Temple: High Chapel', 0, -478, -645], { tr_sothasil: 100 }],
  ['the Mazed Band to Vivec', '3,3', ['Vivec, High Fane', 12, 219, -501], { tr_sothasil: 100, tr_blade: 10 }],
  ['Hircine\'s wolves at night', "skaal village, shaman's hut", ['Solstheim, Mortrag Glacier: Entry', -11, -135, -107], { bm_wildhunt: 20 }],
  ['the last gate of the maze', "solstheim, mortrag glacier: huntsman's hall", ['-25,26', -201650, 215543, 119], { bm_wildhunt: 100 }],
  ['the ring of the Glenmoril witch', '-20,20', ['Solstheim, Gloomy Cave', 100, 100, 0], { bm_wolfgiver: 30 }],
  ['Asciele Rane to Mournhold', 'ebonheart, grand council chambers', ['Mournhold, Royal Palace: Reception Area', 3, 959, -106], { tr_dbattack: 60 }],
  ['Effe-Tei to Ebonheart', 'mournhold, royal palace: reception area', ['Ebonheart, Grand Council Chambers', 1173, 613, -121], { tr_dbattack: 60 }],
  ['Volar\'s amulet', '3,3', ['Magas Volar', 4003, 4510, 13299], {}],
  ['Volar falls', 'magas volar', ['Tower of Tel Fyr, Hall of Fyr', 3996, 3920, 14408], {}],
  ['the amulet of Tel Fyr', '3,3', ['Tower of Tel Fyr, Hall of Fyr', 3996, 3920, 14408], {}],
  ['the amulet of the Aundae', '3,3', ['Ashmelech', 1000, 1000, 0], {}],
  ['the amulet of the Berne', '3,3', ['Galom Daeus, Entry', 1000, 1000, 0], {}],
  ['the amulet of the Quarra', '3,3', ['Druscashti, Upper Level', 1000, 1000, 0], {}],
  ...(['Andasreth', 'Berandas', 'Falasmaryon', 'Falensarano', 'Hlormaren', 'Indoranyon', 'Marandus', 'Rotheran', 'Telasero', 'Valenvaryon'] as const)
    .map((n, i, all) => [`the propylon to ${n}`, `${all[(i + 1) % all.length]!.toLowerCase()}, propylon chamber`, [`${n}, Propylon Chamber`, 64, 0, 0], {}] as [string, string, At, Record<string, number>]),
  ['Recall', 'addamasartus', ['-2,-9', -11000, -71000, 100], {}],
  ['Almsivi Intervention', 'addamasartus', ['-3,-2', -23000, -15000, 300], {}],
  ['jail', '-2,-9', ['3,-10', 28000, -78000, 100], {}],
];

const go = async (f: Friend, at: At, lone = true): Promise<void> => {
  f.c.sendEvent('PlayerCellChange', { cellKey: at[0], x: at[1], y: at[2], z: at[3], ...(lone ? { alone: true } : {}) });
  await f.c.waitUntil(() => f.me.cellKey?.toLowerCase() === at[0].toLowerCase(), `${f.name} at ${at[0]}`);
};
const heard = (f: Friend, ...names: string[]): string[] => f.c.inbox.events.filter((e) => names.includes(e.name)).map((e) => `${e.name} ${JSON.stringify(e.value)}`);

/** A ride nobody asked for, a way back, a respawn. */
const NOT_ASKED = ['AdminTeleport', 'PartyFollowPrompt', 'PartyFollowGo', 'PlayerResurrect'];

/** Every fourth trip of the list, in both orders, by one party. */
async function party(w: GroupWorld, k: number, bad: string[]): Promise<number> {
  const a = await w.join(['Avis', 'Cyra', 'Edwin', 'Galar'][k]!), b = await w.join(['Brannoc', 'Dralas', 'Falena', 'Hrisskar'][k]!);
  w.party(a, b);
  const world = (f: Friend): string | undefined => w.server.world['viewerOf'](f.me, f.me.cellKey!);
  let trips = 0;
  for (const [what, from, to, quests] of TRIPS.filter((_, i) => i % 4 === k)) for (const [goes, stays] of [[a, b], [b, a]] as const) {
    trips++;
    for (const f of [a, b]) { w.server.playerStore.getCached(f.charId)!.journal = f === goes ? { ...quests } : {}; w.awake(f); }
    for (const f of [a, b]) await go(f, [from, 200, 200, 0], false);
    const say = (s: string): void => { bad.push(`${what}, ${goes === a ? 'the leader' : 'the friend'} goes: ${s}`); };
    await until(() => world(b) === a.charId, '', 30_000).catch(() => say(`together the friend sees ${world(b)}`));
    for (const f of [a, b]) f.c.inbox.events.length = 0;
    await go(goes, to);
    await until(() => world(b) === b.charId && world(a) === a.charId, '', 30_000).catch(() => say(`apart they see ${world(a)} and ${world(b)}`));
    if (stays.me.cellKey !== from) say(`who stays is in ${stays.me.cellKey}`);
    for (const f of [goes, stays]) for (const h of heard(f, ...NOT_ASKED)) say(`${f === goes ? 'who goes' : 'who stays'} was told ${h.slice(0, 120)}`);
    if (goes.me.cellKey?.toLowerCase() !== to[0].toLowerCase()) say(`who goes is in ${goes.me.cellKey}`);
    // The other one comes after, by the same way or on foot.
    await go(stays, to);
    await until(() => world(b) === a.charId, '', 30_000).catch(() => say(`together again the friend sees ${world(b)}`));
  }
  return trips;
}

test('every scripted trip of the three games, for a party of two, the leader or the friend taken', { skip: BY_HAND }, async (t) => {
  const w: GroupWorld = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 32, loginPerMinPerIp: 60, cellLoadsPer10s: 0 } });
  const bad: string[] = [];
  const trips = await Promise.all([0, 1, 2, 3].map((k) => party(w, k, bad)));
  await settle(200);
  assert.deepEqual(bad.slice(0, 12), []);
  assert.equal(trips.reduce((x, y) => x + y, 0), 2 * TRIPS.length);
});
