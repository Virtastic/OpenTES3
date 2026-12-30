// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3653: A FRIEND WHO HAS HAD THE SAME COMPANION SEES HIM FALL, AND THEN THE SERVER IS TAKEN BACK. Run by
// test/beforerollback2559.test.ts in a process of its own, under this tree (`play`) and under an older one (`back`), where
// that test puts this file and partygroup.ts at the same places. SYNTHETIC DATA ONLY.
//
//   node --import tsx test/fixtures/packback.mjs play <spec.json> <out.json>   Brannoc's companion is given things and sent home; Avis hires him, he dies beside both; clean stop
//   node --import tsx test/fixtures/packback.mjs back <spec.json> <out.json>   Brannoc is back, leaves the body, hires him again, and takes his things out
import { cpSync, readFileSync, writeFileSync } from 'node:fs';

const [cmd, specPath, outPath] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
process.env.OMW_NO_PROBATION = '1';
const { groupWorld, settle, until, contentRef, GROUP_CELL: CELL } = await import('../partygroup.ts');

const X = 'c:60:1', FAR = '6,6', ref = contentRef(60), GEAR = [{ id: 'iron_cuirass', n: 1 }];
const ends = [], t = { after: (fn) => ends.push(fn) };
const w = await groupWorld(t, {}, { [CELL]: { 'c:60:0': { id: 'hired sword' } } }, {}, cmd === 'back' ? spec.dataDir : undefined);
w.peer.ws.on('message', () => {
  for (const e of w.peer.inbox.events.splice(0)) {
    if (e.name === 'ActorAuthorityGrant' && e.value.cellKey === CELL) w.epoch = e.value.epoch;
    if (e.name === 'ContainerSeedAsk') w.peer.sendEvent('ContainerOpen', { cellKey: e.value.cellKey, ref, ...(e.value.vphase !== undefined ? { vphase: e.value.vphase } : {}), contents: GEAR, gold: 0 });
  }
});
const doc = (f) => w.server.playerStore.getCached(f.charId);
const fact = (f) => doc(f)?.facts?.[CELL]?.[X]?.t;
const look = async (f) => {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: CELL, ref, contents: GEAR, gold: 0 });
  return Object.fromEntries((await f.c.waitEvent('ContainerState', undefined, 6000)).value.items.map((i) => [i.id, i.n]));
};
let op = 0;
const move = async (f, kind, itemId, n) => {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { cellKey: CELL, ref, opId, op: kind, itemId, n });
  return (await f.c.waitEvent('ContainerOpResult', (v) => v.opId === opId, 6000)).value.ok === true;
};
const must = (ok, what) => { if (!ok) throw new Error(`the set-up: ${what}`); };
const hire = async (f) => { await until(() => ['forked', 'already'].includes(w.server.world.onEscortOrder?.(f.me, CELL, CELL, X)), `${f.name} hires him`); await settle(300); };
const gets = (f, items, states) => w.server.playerStore.update(f.charId, (d) => { d.inventory = structuredClone(items); d.itemStates = structuredClone(states); });

async function play() {
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  gets(b, spec.gives, spec.states);
  await hire(b);
  await look(b);
  for (const i of spec.gives) must(await move(b, 'put', i.id, i.n), `${i.id} into his own companion`);
  must(w.server.world.onEscortOrderEnd?.(b.me, X, true) === true, 'sent home');
  await settle(300);
  w.party(a, b);
  await settle(300);
  gets(b, [{ id: spec.lends, n: 1 }], {});
  await hire(a);
  await look(a);
  await look(b);
  must(await move(b, 'put', spec.lends, 1), `${spec.lends} into the friend's`);
  const copy = w.server.world.variants.inCell(CELL).find((v) => v.refKey === X && v.state === 'live' && v.phase === w.server.world.avatarPhaseKey(a.me, CELL));
  must(copy, 'the copy that walks');
  w.peer.sendEvent('ActorDeath', { ref, cellKey: CELL, epoch: w.epoch, vphase: copy.phase, deathNo: 1, killedRecordId: 'hired sword', x: 4100, y: 4100, z: 0, rotZ: 0 });
  await until(() => fact(a) === 'dead' && fact(b) === 'dead', 'he lies dead for both');
  await settle(500);
  w.server.social.partyLeave(b.me.accountKey); // back in a world of his own: nobody leads him when the older server runs
  await settle(300);
  await w.stop();
  cpSync(w.dataDir, spec.dataDir, { recursive: true }); // its own goes with this process (tmpdirs.ts)
  return { a: a.charId, b: b.charId };
}
async function back() {
  const b = await w.join('Brannoc', true);
  await settle(300);
  const before = fact(b);
  await w.walk(b, FAR);
  await until(() => fact(b) === undefined, 'he lives for them again', 25_000);
  await w.walk(b, CELL);
  await hire(b);
  const seen = await look(b);
  const took = {};
  for (const i of spec.gives) took[i.id] = seen[i.id] ? await move(b, 'take', i.id, i.n) : false;
  const left = await look(b);
  const { inventory, itemStates } = doc(b);
  const out = structuredClone({ before, seen, took, left, inventory: inventory ?? [], itemStates: itemStates ?? {} });
  await w.stop();
  return out;
}
let out;
try { out = { ok: true, ...(await (cmd === 'play' ? play() : back())) }; } catch (err) { out = { ok: false, error: String(err?.stack ?? err) }; }
for (const fn of ends.reverse()) try { await fn(); } catch { /* it is over */ }
writeFileSync(outPath, JSON.stringify(out));
process.exit(0);
