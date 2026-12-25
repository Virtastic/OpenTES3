// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2587: THE SIX NORDS NOBODY COULD MEET ANY MORE. Toralf and his men (CO_13a) hide below stage 10 and show themselves at
// exactly 10, between eight and ten in the evening. A friend who came into the party after that evening and was credited with 20 has a journal
// at which their scripts never show them again: hidden in that friend's world for good, and stages 25 to 40 need all six.
// The rows are written as the scanner writes them; the last test reads the real files and is skipped without them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { buildEffectTables } from '../src/phase/effectcheck';
import { gatedEnableRefs, missedGatedEnables } from '../src/phase/stageenable';
import type { CellFacts } from '../src/phase/facts';
import { TestClient, tmpDataDir } from './helpers';

const CAMP = '-20,17', PEER_PASS = 'pw-2587';
const MEN = [['toralf', 32969], ['alfbrand', 32971], ['ulf', 1]] as const; // ulf: a man whose script says nothing about when he is done
const row = (who: string, op: string, when: unknown, more: object = {}) => ({ op, cmd: op, args: [], source: `script:colony${who}`, site: `script:colony${who}:3`, when, implicit: true, target: who, ...more });
const HOUR = { also: [{ text: 'gamehour gt 20' }, { text: 'gamehour lt 22' }] };
const REFS = { [CAMP]: Object.fromEntries(MEN.map(([id, n]) => [`c:${n}:0`, { id, ops: ['disable', 'enable'], stages: ['co_13a:10'] }])) };
const EFFECTS = {
  stages: { 'co_13a:10': MEN.map(([who]) => row(who, 'enable', [{ quest: 'co_13a', cmp: 'eq', value: 10 }], HOUR)) },
  unattributed: MEN.map(([who]) => row(who, 'disable', [{ quest: 'co_13a', cmp: 'lt', value: 10 }])),
  writers: { 'co_13a:5': ['script:colonytoralf'], 'co_13a:20': ['info:equipment:1'], 'co_13a:40': ['script:colonytoralf', 'script:colonyalfbrand'] },
};
const refsById = (id: string) => MEN.filter(([who]) => who === id).map(([, n]) => ({ cellKey: CAMP, refKey: `c:${n}:0`, stages: ['co_13a:10'] }));

test('at the stage the hour is the script\'s; past it they are there, until the stage their own script writes', () => {
  const t = buildEffectTables(EFFECTS as never);
  const at = (i: number) => gatedEnableRefs(t, refsById, () => true, 'co_13a', { co_13a: i }).map((r) => r.target).sort();
  assert.deepEqual([0, 5, 10].map(at), [[], [], []], 'nobody has come yet');
  assert.deepEqual([20, 25, 30].map(at), [20, 25, 30].map(() => ['alfbrand', 'toralf', 'ulf']));
  assert.deepEqual([40, 60].map(at), [['ulf'], ['ulf']], 'all dead');
});

test('at the next login too, for whoever has nothing on file about them', () => {
  const t = buildEffectTables(EFFECTS as never);
  const missed = (stage: number, facts: CellFacts = {}) => missedGatedEnables(t, refsById, () => true, { journal: { CO_13a: stage }, facts: { [CAMP]: facts } }).map((r) => r.target).sort();
  assert.deepEqual(missed(10), []);
  assert.deepEqual(missed(20), ['alfbrand', 'toralf', 'ulf']);
  assert.deepEqual(missed(30, { 'c:32969:0': { t: 'dead' }, 'c:32971:0': { t: 'enabled' } }), ['ulf'], 'the dead stay dead, who is there is there');
});

test('the rule asks for the whole pattern', () => {
  const only = (enable: object, disable: object) => [...buildEffectTables({ stages: { 'co_13a:10': [enable] }, unattributed: [disable] } as never).gatedEnables.values()].flat().filter((g) => g.script === 'colonytoralf').length;
  const eq = [{ quest: 'co_13a', cmp: 'eq', value: 10 }], hides = row('toralf', 'disable', [{ quest: 'co_13a', cmp: 'lt', value: 10 }]);
  assert.equal(only(row('toralf', 'enable', eq, HOUR), hides), 1);
  assert.equal(only(row('toralf', 'enable', [{ quest: 'co_13a', cmp: 'ge', value: 10 }], HOUR), hides), 0, 'at 10 and later: his own script still shows him');
  assert.equal(only(row('toralf', 'enable', eq, HOUR), row('toralf', 'disable', [{ quest: 'co_13a', cmp: 'ge', value: 50 }])), 0, 'nothing hides him before');
  assert.equal(only(row('toralf', 'enable', eq, HOUR), row('toralf', 'disable', [{ quest: 'co_12', cmp: 'lt', value: 10 }])), 0, 'another quest hides him');
});

test('wired: who joins the party after that evening has them too, in their own world, and the dead do not come back', async (t) => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(REFS));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(EFFECTS));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify({ co_13a: { stages: [10, 20, 25, 30, 40, 60] } }));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify(Object.fromEntries(MEN.map(([who]) => [`colony${who}`, { run: 'client', attachedTo: [who] }]))));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, rules: { partyCredit: 'adjacent' } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const ref = (n: number) => ({ __refnum: { index: n, contentFile: 1 } }), key = (n: number) => `c:${n}:1`;
  for (const [who, n] of MEN) peer.sendEvent('ObjectEnabled', { ref: ref(n), cellKey: CAMP, enabled: false, script: `colony${who}` });
  const arrive = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CAMP, -20 * 8192 + 4096, 17 * 8192 + 4096, 0); // somebody who is nowhere is credited with nothing (creditParty)
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CAMP), `${name} arrived`);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    me.lastInputAt = Date.now();
    return { c, me, stage: () => server.playerStore.getCached(me.charId)?.journal?.['CO_13a'],
      men: () => MEN.map(([, n]) => server.world.viewerFacts?.(me.charId, CAMP)?.[key(n)]?.t),
      write: (i: number) => c.sendEvent('JournalEntry', { questId: 'CO_13a', index: i }) };
  };
  const a = await arrive('Leader'), b = await arrive('Friend');
  for (const w of [a, b]) { w.write(10); await w.c.waitUntil(() => w.stage() === 10, '10'); }
  // The evening: the leader's own page shows them. The friend is not in the party yet.
  for (const [who, n] of MEN) a.c.sendEvent('ObjectEnabled', { ref: ref(n), cellKey: CAMP, enabled: true, script: `colony${who}` });
  await a.c.waitUntil(() => a.men().every((x) => x === 'enabled'), 'the leader has met them');
  assert.deepEqual(b.men(), [undefined, undefined, undefined], 'at 10 the friend waits for an evening of their own');
  assert.equal(server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  a.write(20); // Toralf's word about the equipment
  await b.c.waitUntil(() => b.stage() === 20, 'the friend is credited with 20');
  for (let i = 0; i < 300 && !b.men().every((x) => x === 'enabled'); i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(b.men(), ['enabled', 'enabled', 'enabled'], 'and has the six');
  server.world.writeFact!(b.me.charId, CAMP, key(32971), { t: 'dead' });
  a.write(25);
  await b.c.waitUntil(() => b.stage() === 25, '25');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(b.men(), ['enabled', 'dead', 'enabled'], 'who fell stays dead');
});

const D = process.env.OMW_MWDATA ?? join(fileURLToPath(new URL('../../', import.meta.url)), 'play', 'mwdata');
const ESM = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(D, f));
test('retail: these six and nobody else, from past 10 to 40', { skip: !ESM.every((f) => existsSync(f)) && 'retail masters absent' }, async () => {
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: never; quests: never } };
  const s = scan(ESM), rows = [...buildEffectTables(s.refEffects, s.quests).gatedEnables.values()].flat();
  assert.deepEqual(rows.filter((g) => g.selfBase && g.when[0]!.cmp === 'gt').map((g) => [g.target, ...g.when.map((c) => `${c.quest} ${c.cmp} ${c.value}`)].join(', ')).sort(),
    ['alfbrand', 'audmund', 'bryngrim', 'ormvard', 'toralf', 'valgeir'].map((x) => `${x}, co_13a gt 10, co_13a lt 40`));
});
