// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 989: A NEW VAMPIRE WHO LEFT WITHIN A MINUTE LOST SKILL POINTS FOR GOOD. The clan's abilities land on the
// base in one step (+20 on three attributes, +30 to +50 on eight skills) and are in the record's book at once; the
// record's numbers followed 15 points at a time and half a point a second. The next login takes the abilities' whole
// points off the stored numbers and lets the abilities bring them again (identity.abilityRestoreShift).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestClient, tmpDataDir } from './helpers';
import { startServer } from '../src/server';
import { handleStateEvent, settlePendingStats, type StateCtx } from '../src/core/playerstate';
import { cureCheck } from '../src/core/curecheck';
import type { Player } from '../src/core/players';

const EFFECTS: Record<string, [number, number][]> = {
  'vampire attributes': [[79, 0], [79, 2], [79, 4]], // Fortify Strength, Willpower, Speed
  'vampire skills': [[83, -1], [83, -1]],
  'vampire aundae specials': [[79, 2], [83, -1]],
  'vampire touch': [[86, -1]],
};
const SPELLS: Record<string, { t: number; mag: number }> = { 'vampire attributes': { t: 1, mag: 20 }, 'vampire skills': { t: 1, mag: 30 },
  'vampire aundae specials': { t: 1, mag: 20 }, 'vampire touch': { t: 0, mag: 30 } };
const CLAN = Object.keys(SPELLS);
interface Doc { stats: { level: number; attributes: Record<string, number>; skills: Record<string, number> }; spells: string[] }

function rig(t: { after(f: () => void): void }) {
  const prev = cureCheck.effectsOf;
  cureCheck.effectsOf = (id) => EFFECTS[id.toLowerCase()] as never;
  t.after(() => { cureCheck.effectsOf = prev; });
  const doc: Doc = { stats: { level: 5, attributes: { strength: 40, willpower: 40, speed: 40, luck: 40 }, skills: { longblade: 30, mysticism: 20, sneak: 15 } }, spells: [] };
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Doc) => void) => f(doc) },
    roster: { viewersAndPeers: () => {} },
    spellType: (id: string) => SPELLS[id.toLowerCase()]?.t,
    spellMag: (id: string) => SPELLS[id.toLowerCase()]?.mag,
    peerFor: () => undefined,
    noteAnomaly: () => {},
  } as unknown as StateCtx;
  const player = { id: 9, name: 'v', accountKey: 'acct-989', charId: 'c989', cellKey: '0,0', inWorld: true, peer: { sendEvent: () => {} } } as unknown as Player;
  const send = (name: string, o: Record<string, number>) => handleStateEvent(ctx, player, name, new Map(Object.entries(o)) as never);
  const book = (add: string[]) => handleStateEvent(ctx, player, 'PlayerSpellbook',
    new Map<string, unknown>([['add', new Map(add.map((id, i) => [i + 1, id]))], ['remove', new Map()]]) as never);
  return { ctx, player, doc, send, book, leave: () => { settlePendingStats(ctx, player); } };
}
const TURNED = { attributes: { strength: 60, willpower: 80, speed: 60, luck: 40 }, skills: { longblade: 60, mysticism: 70, sneak: 45 } };

for (const order of ['numbers first, as the engine sends them', 'spells first'] as const) {
  test(`finding 989: a vampire who leaves at once has the clan's whole points on record (${order})`, (t) => {
    const r = rig(t);
    if (order === 'spells first') r.book(CLAN);
    r.send('PlayerAttributes', TURNED.attributes);
    r.send('PlayerSkills', TURNED.skills);
    if (order !== 'spells first') r.book(CLAN);
    r.leave();
    assert.deepEqual([...r.doc.spells].sort(), [...CLAN].sort());
    for (const f of ['attributes', 'skills'] as const) for (const [k, v] of Object.entries(TURNED[f])) assert.equal(r.doc.stats[f][k], v, `${f} ${k}`);
  });
}

test('finding 989: an ability brings its own points once and no more; the rest is paced as before', (t) => {
  const r = rig(t);
  r.book(['vampire attributes']);
  r.send('PlayerAttributes', { strength: 100, willpower: 40, speed: 40, luck: 100 });
  assert.equal(r.doc.stats.attributes['strength'], 75, '20 of the ability and the 15 of the bucket');
  assert.equal(r.doc.stats.attributes['luck'], 55, 'not an attribute the ability raises');
  r.send('PlayerSkills', { longblade: 80, mysticism: 20, sneak: 15 });
  assert.equal(r.doc.stats.skills['longblade'], 45, 'no skill either');
  // Taken out of the book and learned again: nothing new comes with it.
  r.doc.spells = [];
  r.book(['vampire attributes']);
  r.send('PlayerAttributes', { strength: 100, willpower: 60, speed: 40, luck: 100 });
  assert.ok(r.doc.stats.attributes['strength']! < 80, `strength ${r.doc.stats.attributes['strength']}`);
});

test('finding 989 wire: the page is closed right after the change, and the record keeps the whole points', async (t) => {
  const dataDir = tmpDataDir(), settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ effects: EFFECTS,
    spells: Object.fromEntries(Object.entries(SPELLS).map(([id, x]) => [id, { ...x, dur: 0 }])) }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { server: { password: 'pw' } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Lamia');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Lamia'), 'in the world');
  const charId = server.roster.inWorld().find((p) => p.name === 'Lamia')!.charId;
  a.sendEvent('PlayerAttributes', { strength: 40, willpower: 40, speed: 40, luck: 40 });
  a.sendEvent('PlayerSkills', { longblade: 30, mysticism: 20, sneak: 15 });
  await settle();
  a.sendEvent('PlayerAttributes', TURNED.attributes);
  a.sendEvent('PlayerSkills', TURNED.skills);
  a.sendEvent('PlayerSpellbook', { add: CLAN, remove: [] });
  await settle();
  a.close();
  await settle(400);
  const doc = server.playerStore.getCached(charId) ?? await server.playerStore.get(charId);
  for (const f of ['attributes', 'skills'] as const) for (const [k, v] of Object.entries(TURNED[f])) assert.equal(doc?.stats?.[f]?.[k], v, `${f} ${k}`);
});
