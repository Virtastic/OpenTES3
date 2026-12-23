// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1956: A LENT DEATH TOOK WITH IT WHAT THE FRIEND'S OWN QUEST HAD DONE. Avis kills somebody in a private fight, Brannoc
// stands by and keeps him (finding 1180): he sees the body for as long as he stays. Brannoc's own quest had moved the person, or given him
// a thing, or taken one from him. When the lent death ended, that was gone as well: he stood where he was at first, with what he had handed over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { setFact, type Fact } from '../src/phase/facts';

const X = 'c:50:1', FAR = '40,40';
const TABLES = {
  'story-kills.json': { boss: [{ quest: 'fg_kill', index: 100, source: 't' }] },
  'story-talk.json': { boss: [['tg_job', 0, 9], ['tg_job', 10, 99]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { fg_kill: { name: 'k', kind: 'faction', stages: [10, 100], branches: [100] }, tg_job: { name: 'j', kind: 'faction', stages: [10, 100], branches: [100] } },
};
const fact = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.[X];
const journal = async (f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await settle(150); };

const PLACE: Fact = { t: 'moved', cell: CELL, pos: [100, 200, 0], rot: [0, 0, 0] };
const DID: Record<string, Fact> = {
  'moved within the room': PLACE,
  'given a thing': { t: 'invDelta', items: { key_boss: 1 } },
  'moved, and taken a thing from,': { ...PLACE, under: { t: 'invDelta', items: { key_boss: -1 } } },
};
for (const [what, had] of Object.entries(DID)) {
  test(`finding 1956: whom the friend's own quest had ${what} is that again when the lent death ends`, async (t) => {
    const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'boss', ops: ['enable', 'disable'], stages: ['tg_job:10'] } } }, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    await journal(a, 'fg_kill', 10);
    await journal(b, 'tg_job', 10);
    for (const f of [a, b]) w.server.phases.change(f.charId, CELL, () => setFact(w.server.playerStore, f.charId, CELL, X, had));
    await settle(300);
    assert.deepEqual([fact(w, a), fact(w, b)], [had, had]);
    w.blow(a, 50, 'boss');
    await until(() => w.server.forks.size === 1, 'the fight started');
    const sim = w.server.roster.inWorld().find((p) => p.system === true)!.id;
    w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: 1, killerPlayerId: sim, killedRecordId: 'boss', hitters: [a.id] });
    await until(() => w.server.forks.size === 0, 'the fight is over');
    await settle(200);
    assert.deepEqual([fact(w, a)?.t, fact(w, b)?.t], ['dead', 'dead'], 'both see the body');
    await w.walk(b, FAR);
    await until(() => fact(w, b)?.t !== 'dead', 'the lent death ends');
    assert.deepEqual(fact(w, b), had, 'as Brannoc\'s own quest had left him');
    assert.equal(fact(w, a)?.t, 'dead', 'and he stays dead for Avis');
  });
}

// Finding 2230: THE SAME, WHERE HE LIVES. Lured over the border and killed there, he is dead at home as well (finding 1468): what the friend's
// quest had done to him is filed at home, and that is where it was lost. Killed at home by Brannoc long ago, he stood there again.
const HOME = '1,0';
for (const [what, had] of Object.entries<Fact>({ 'moved within his home': { ...PLACE, cell: HOME }, 'given a thing': DID['given a thing']!, 'killed at home long ago': { t: 'dead' } })) {
  test(`finding 2230: killed in the next cell: whom the friend's own story had ${what} is that at home again when the lent death ends`, async (t) => {
    const w = await groupWorld(t, {}, { [HOME]: { 'c:50:0': { id: 'boss', ops: ['enable', 'disable'], stages: ['tg_job:10'] } } }, { ...TABLES, 'actor-homes.json': { [HOME]: { 'c:50:0': 1 } } });
    const at = (f: Friend, cell: string) => w.server.world.viewerFacts?.(f.charId, cell)?.[X];
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    await journal(a, 'fg_kill', 10);
    await journal(b, 'tg_job', 10);
    w.server.phases.change(b.charId, HOME, () => setFact(w.server.playerStore, b.charId, HOME, X, had));
    await settle(300);
    w.blow(a, 50, 'boss');
    await until(() => w.server.forks.size === 1, 'the fight started');
    const sim = w.server.roster.inWorld().find((p) => p.system === true)!.id;
    w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: 1, killerPlayerId: sim, killedRecordId: 'boss', hitters: [a.id] });
    await until(() => w.server.forks.size === 0, 'the fight is over');
    await settle(200);
    assert.deepEqual([at(a, CELL)?.t, at(b, CELL)?.t, at(a, HOME)?.t, at(b, HOME)?.t], ['dead', 'dead', 'dead', 'dead'], 'dead for both, there and at home');
    await w.walk(b, FAR);
    await until(() => at(b, CELL)?.t !== 'dead', 'the lent death ends');
    assert.equal(at(b, CELL), undefined);
    assert.deepEqual(at(b, HOME), had, 'at home as Brannoc\'s own story had left him');
    assert.equal(at(a, HOME)?.t, 'dead', 'and he stays dead for Avis');
  });
}
