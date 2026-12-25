// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2200 at the end of Tribunal. Almalexia's script shows her only to a journal below TR_SothaSil 70 (the end of her speech, when she
// attacks), and her death writes 100. Her body has the Mazed Band, the only way out of the Clockwork City. A friend whose page still loads
// the hall for both must have her for themselves; one who comes in during the fight has the end beside the leader.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildEffectTables } from '../src/phase/effectcheck';
import { gatedEnableRefs } from '../src/phase/stageenable';
// @ts-expect-error a plain script without types
import { scan } from '../tools/scan-quests.mjs';
// @ts-expect-error a plain script without types
import { buildDoorLinks } from '../tools/door-links.mjs';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL as CELL, type Body, type Friend } from './partygroup';

const X = 'c:50:1', FAR = '9,9', HER = 'almalexia_warrior', Q = 'tr_sothasil', BAND = 'mazed band', OUT = 'mournhold, high chapel';
async function hall(t: TestContext) {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [CELL]: { 'c:50:0': { id: HER, ops: ['disable', 'enable'], stages: [] }, 'c:51:0': { id: 'sotha alma appear effect', ops: ['disable', 'enable'], stages: [] } } }, {
    'story-kills.json': { [HER]: [{ quest: Q, index: 100, source: 'script:sotha_alma' }] },
    'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
    'actor-homes.json': { [CELL]: { 'c:50:0': 1 } }, 'victim-refs.json': { [CELL]: { 'c:50:0': HER } }, // a person whose death a quest asks for, as in the real tables
    'phase-quests.json': { [Q]: { name: 'X', stages: [50, 70, 100, 110] } },
    'script-classes.json': { sotha_alma: { run: 'client', why: ['reads-player'], attachedTo: [HER], analysis: { onDeath: true, readsPlayer: ['journal'], journalRead: [Q], globalsRead: [], globalsWritten: [], deadCounts: [] } } },
  });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 50; });
  const toggles = async (f: Friend, enabled: boolean) => { f.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: CELL, enabled, script: 'sotha_alma' }); await settle(300); };
  for (const f of [a, b]) await toggles(f, false); // each one's own script, at the start
  w.party(a, b);
  await w.walk(b, FAR);
  b.me.cellChangedAt = Date.now() - 60_000; // not just now out of her hall (finding 2202)
  const at = (f: Friend) => w.server.playerStore.getCached(f.charId)?.journal?.[Q];
  const fact = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
  const shows = (f: Friend) => toggles(f, true); // ...and within 240 units of her
  const says = async (f: Friend, i: number) => { f.c.sendEvent('JournalEntry', { questId: Q, index: i }); await until(() => at(f) === i, `${f.name} at ${i}`); };
  const seeds = async () => {
    for (const e of w.peer.inbox.events.splice(0)) if (e.name === 'ContainerSeedAsk') { const ask = e.value as Body;
      w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [{ id: BAND, n: 1 }], ...(ask['vphase'] ? { vphase: ask['vphase'] as string } : {}), ...(ask['corpse'] !== undefined ? { corpse: ask['corpse'] as never } : {}) }); }
    await settle(300);
  };
  let no = 0;
  const falls = async (by: Friend, ...hitters: Friend[]) => {
    w.blow(by, 50, HER); await settle(500);
    const v = w.server.world.variantRouteFor(by.me, CELL, X);
    w.peer.inbox.events.length = 0;
    w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, ...(v ? { vphase: v } : {}), deathNo: ++no, killedRecordId: HER, killerPlayerId: by.id, hitters: [by, ...hitters].map((f) => ({ id: f.id, dmg: 100 })) });
    await settle(400); await seeds();
  };
  const takes = async (f: Friend) => {
    f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] }); await settle(250); await seeds();
    const opId = 900 + ++no; f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId, op: 'take', itemId: BAND, n: 1 });
    await until(() => eventsOf(f.c, 'ContainerOpResult').some((r) => r['opId'] === opId), 'an answer');
    const r = eventsOf(f.c, 'ContainerOpResult').find((x) => x['opId'] === opId)!;
    return r['ok'] === true ? 'ok' : r['reason'];
  };
  await shows(a);
  b.c.sendEvent('UiBusy', { busy: true, kind: 'loading' }); await settle();
  return { w, a, b, at, fact, toggles, shows, says, falls, takes };
}

test('2200: her speech and her death both missed at the door: neither is theirs, and when the leader has gone they have the fight and the Mazed Band themselves', async (t) => {
  const { w, a, b, at, fact, shows, says, falls, takes } = await hall(t);
  await says(a, 70); await falls(a); await says(a, 100);
  assert.equal(await takes(a), 'ok');
  await says(a, 110);
  await w.walk(b, CELL); await settle(500);
  assert.deepEqual([at(b), fact(b) === 'dead'], [50, false]);
  await w.walk(a, OUT); await settle(2_500);
  assert.equal(at(b), 50, 'the step after her death does not carry them over it either');
  await shows(b); await says(b, 70);
  await falls(b); await says(b, 100);
  assert.deepEqual([fact(b), await takes(b)], ['dead', 'ok']);
});

test('2200: only her speech missed: they come into the fight, at 70 as the leader, and her death and the band are theirs too', async (t) => {
  const { w, a, b, at, fact, says, falls, takes } = await hall(t);
  await says(a, 70);
  await w.walk(b, CELL);
  await until(() => at(b) === 70, 'in the fight'); await settle(2_500);
  await falls(a, b); await says(a, 100);
  await until(() => at(b) === 100, 'the end');
  assert.deepEqual([fact(b), await takes(b)], ['dead', 'ok']);
});

for (const [what, strikes] of [['strikes her', true], ['only watches', false]] as const) {
  test(`2205: a friend who stood too far off for their own script to show her, and ${what}: she stands in their world from 70 on, and her death and the band are theirs`, async (t) => {
    const { w, a, b, at, fact, says, falls, takes } = await hall(t);
    assert.equal(fact(b), 'disabled', 'their own Sotha_Alma, below 70');
    await w.walk(b, CELL); await settle(2_500);
    await says(a, 70);
    await until(() => at(b) === 70, 'beside the leader');
    await settle(300);
    assert.notEqual(fact(b), 'disabled');
    await falls(a, ...(strikes ? [b] : [])); await says(a, 100);
    await until(() => at(b) === 100, 'the end');
    assert.deepEqual([fact(b), await takes(b)], ['dead', 'ok']);
  });
}

test('2205: the leader falls or leaves in the middle of the fight: the friend at 70 has her alone, and one band', async (t) => {
  const { w, a, b, at, fact, says, falls, takes } = await hall(t);
  const c = await w.join('Cael'); // a stranger
  await w.walk(b, CELL); await settle(2_500);
  await says(a, 70); await until(() => at(b) === 70, 'beside the leader');
  await w.walk(a, OUT); await settle(2_500);
  assert.equal(w.server.partyPhase.worldOf(b.me, CELL), b.charId);
  assert.notEqual(fact(b), 'disabled', 'she stands there for them');
  await falls(b); await says(b, 100);
  assert.deepEqual([fact(b), await takes(b)], ['dead', 'ok']);
  assert.notEqual(await takes(b), 'ok', 'one band');
  assert.deepEqual([at(c), fact(c)], [undefined, undefined], 'nothing of it is the stranger\'s');
});

test('2205: the friend who stood near her, as before: her death is theirs, and one band', async (t) => {
  const { w, a, b, at, fact, shows, says, falls, takes } = await hall(t);
  await w.walk(b, CELL); await settle(2_500);
  await shows(b);
  await says(a, 70); await until(() => at(b) === 70, 'beside the leader');
  await falls(a, b); await says(a, 100); await until(() => at(b) === 100, 'the end');
  assert.deepEqual([fact(b), await takes(b), await takes(a)], ['dead', 'ok', 'ok']);
  assert.deepEqual([await takes(b) === 'ok', await takes(a) === 'ok'], [false, false], 'one band each');
});

test('2205: a friend who was elsewhere all the while is not credited, and has all of it when they come', async (t) => {
  const { w, a, b, at, fact, shows, says, falls, takes } = await hall(t);
  b.c.sendEvent('UiBusy', { busy: false }); await settle();
  await says(a, 70); await falls(a); await says(a, 100);
  assert.equal(await takes(a), 'ok');
  assert.deepEqual([at(b), fact(b)], [50, 'disabled']);
  await w.walk(a, OUT); await w.walk(b, CELL); await settle(2_500);
  await shows(b); await says(b, 70); await falls(b); await says(b, 100);
  assert.deepEqual([fact(b), await takes(b)], ['dead', 'ok']);
});

test('2205: who stands at 70 without her from an older build has her at the next login', async (t) => {
  const { w, b, at, fact, says, falls, takes } = await hall(t);
  w.server.playerStore.update(b.charId, (d) => { (d.journal ??= {})[Q] = 70; });
  assert.equal(fact(b), 'disabled');
  b.c.close(); await until(() => !w.server.roster.inWorld().some((p) => p.id === b.id), 'gone');
  const back = await w.join('Brannoc', true);
  await until(() => fact(back) !== 'disabled', 'she stands there for them');
  await settle(2_500);
  await falls(back); await says(back, 100);
  assert.deepEqual([at(back), fact(back), await takes(back)], [100, 'dead', 'ok']);
});

test('2205: the friend\'s page says "hidden" once more just after 70 (it drew her as they came in, below 70): she stays, and their page shows her again', async (t) => {
  const { w, a, b, at, fact, toggles, says, falls, takes } = await hall(t);
  await w.walk(b, CELL); await settle(2_500);
  await says(a, 70); await until(() => at(b) === 70, 'beside the leader'); await settle(300);
  const seen = b.c.inbox.events.length;
  await toggles(b, false);
  assert.notEqual(fact(b), 'disabled');
  assert.equal(b.c.inbox.events.slice(seen).filter((e) => e.name === 'ObjectEnabled').map((e) => (e.value as Body)['enabled']).at(-1), true);
  await falls(a, b); await says(a, 100); await until(() => at(b) === 100, 'the end');
  assert.deepEqual([fact(b), await takes(b)], ['dead', 'ok']);
});

test('2206: the leader has killed her and waits one room further, the light she came with switched in their world only: the friend who comes now has her alive', async (t) => {
  const { w, a, b, at, fact, shows, says, falls, takes } = await hall(t);
  b.c.sendEvent('UiBusy', { busy: false }); await settle();
  a.c.sendEvent('ObjectEnabled', { ref: contentRef(51), cellKey: CELL, enabled: false, script: 'sotha_alma' }); await settle();
  await says(a, 70); await falls(a); await says(a, 100);
  await w.walk(a, OUT); await w.walk(b, CELL); await settle(2_500);
  assert.equal(w.server.partyPhase.worldOf(b.me, CELL), b.charId, 'their own world: in the leader\'s she is dead');
  await shows(b); await says(b, 70); await falls(b); await says(b, 100);
  await settle(6_000); // a look round: nothing asks for her any more, and the body is still theirs
  assert.equal(w.server.partyPhase.worldOf(b.me, CELL), b.charId);
  b.c.close(); await until(() => !w.server.roster.inWorld().some((p) => p.id === b.id), 'gone'); // ...over a reload of the page too
  const back = await w.join('Brannoc', true); await settle(5_000);
  assert.equal(w.server.partyPhase.worldOf(back.me, CELL), b.charId);
  assert.deepEqual([at(back), fact(back), await takes(back)], [100, 'dead', 'ok']);
  assert.notEqual(await takes(back), 'ok', 'one band');
  await w.walk(a, CELL); await until(() => w.server.partyPhase.worldOf(back.me, CELL) === a.charId, 'the leader comes out: together again');
});

const D = process.env.OMW_MWDATA ?? join(import.meta.dirname, '..', '..', 'play', 'mwdata'), FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(D, f));
test('2205: in the retail files she is one placed person with her own script, and 70 finds her', { skip: !FILES.every((f) => existsSync(f)) && 'retail masters absent' }, () => {
  const s = scan(FILES) as { refs: Record<string, Record<string, { id: string; stages?: string[]; home?: string }>>; refEffects: object; quests: object; scriptClasses: Record<string, { run: string; attachedTo?: string[] }> };
  assert.deepEqual([s.scriptClasses['sotha_alma']?.run, s.scriptClasses['sotha_alma']?.attachedTo], ['client', [HER]]);
  const refs = (id: string) => Object.entries(s.refs).flatMap(([cellKey, row]) => Object.entries(row).filter(([, r]) => r.id === id).map(([refKey, r]) => ({ cellKey, refKey, stages: r.stages ?? [], ...(r.home ? { home: r.home } : {}) })));
  const at = (i: number) => gatedEnableRefs(buildEffectTables(s.refEffects as never, s.quests as never), refs, (x) => x === 'sotha_alma', Q, { [Q]: i }).filter((r) => r.target === HER);
  assert.deepEqual([50, 70, 100].map((i) => at(i).length), [0, 1, 0]);
  assert.match(at(70)[0]!.cellKey, /^sotha sil, /);
});

test('2206: the same in her real hall, with the tables and doors of the retail files', { skip: !FILES.every((f) => existsSync(f)) && 'retail masters absent' }, async (t) => {
  type Row = Record<string, { id: string; ops?: string[]; stages?: string[] }>;
  const s = scan(FILES) as { refs: Record<string, Row>; actors: Record<string, Record<string, number>>; victims: Record<string, Record<string, string>>; storyKills: object; refEffects: object; quests: object };
  const links = buildDoorLinks(FILES) as { links: Record<string, string[]> };
  const hall = Object.keys(s.refs).find((c) => Object.values(s.refs[c]!).some((x) => x.id === HER))!, next = links.links[hall]!.find((c) => !/^-?\d+,-?\d+$/.test(c))!;
  const here = <V>(row: Record<string, V>): Record<string, V> => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/:1$/, ':0'), v])); // the test's list has one content file
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [hall]: here(s.refs[hall]!) } as never, { 'story-kills.json': s.storyKills, 'phase-ref-effects.json': s.refEffects, 'phase-quests.json': s.quests,
    'actor-homes.json': { [hall]: here(s.actors[hall]!) }, 'victim-refs.json': { [hall]: here(s.victims[hall]!) }, 'door-links.json': links });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), key = (id: string): string => Object.keys(s.refs[hall]!).find((k) => s.refs[hall]![k]!.id === id)!;
  const light = Object.keys(s.refs[hall]!).filter((k) => s.actors[hall]![k] === undefined);
  assert.ok(light.length > 0 && s.actors[hall]![key(HER)] === 1, 'she is known as a person, the light she comes with is not one');
  for (const [f, i] of [[a, 100], [b, 50]] as const) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = i; });
  w.party(a, b);
  await w.walk(b, FAR); await w.walk(a, hall);
  w.server.phaseFacts.set(a.charId, hall, key(HER), { t: 'dead' });
  for (const k of light) w.server.phaseFacts.set(a.charId, hall, k, { t: 'disabled' });
  await w.walk(a, next); await w.walk(b, hall); await settle(3_000);
  assert.equal(w.server.partyPhase.worldOf(b.me, hall), b.charId);
  assert.equal(w.server.world.refPresentFor(b.me, hall, key(HER)), true, 'she lives there for them');
});
