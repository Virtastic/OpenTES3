// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3418: the ways through quests read by hand (tools/quest-handplans.mjs, `quest-plans.mjs --hand`). A way that does not fit
// the data is named and not made; on the retail files every way is made, and the model (bots/questmodel.ts: the retail lines
// against the real server, no engine) plays each alone, beside a stranger and with a friend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';
import { loadLibs, ModelClient, openWorld, playMode, type Plan } from '../bots/questmodel';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => d && existsSync(join(d, 'Morrowind.esm')) && existsSync(join(d, 'Bloodmoon.esm')));
const RUNNER = existsSync(fileURLToPath(new URL('../../wasm-build/mp-scenarios/_qmcrew.mjs', import.meta.url)));
const skip = !MW ? 'no retail data' : !RUNNER ? 'no wasm-build/ beside server/' : false;

type Line = { topic: string; actor?: string; disposition?: number; stages: { quest: string; index: number }[] };
type Find = { info(id: string): Line | undefined; place(npc: string, cell?: string): { cell: string; pos: number[]; refKey?: string } | undefined; script(id: string): boolean };
type Way = { quest: string; stage: number; needs?: string; steps: Record<string, unknown>[] };
const hand = await import('../tools/quest-handplans.mjs' as string) as { HAND_WAYS: Way[]; handSteps(w: Way, f: Find): { steps: Record<string, unknown>[]; missing: string[] } };

test('a way that does not fit the data is named: a line that is gone, under another topic, somebody else\'s, or that does not write the stage; nobody there; no such script', () => {
  const lines: Record<string, Line> = {
    ask: { topic: 'key', actor: 'habasi', disposition: 40, stages: [] }, yes: { topic: 'key', disposition: 70, stages: [{ quest: 'q', index: 10 }] },
    hello: { topic: 'greeting 5', actor: 'habasi', stages: [{ quest: 'q', index: 5 }] } };
  const find: Find = { info: (id) => lines[id], place: (npc, cell) => (npc === 'nobody' || cell === 'nowhere' ? undefined : { cell: cell ?? 'hall', pos: [1, 2, 3], refKey: 'c:1:0' }), script: (id) => id === 'there' };
  const talk = (more: object) => ({ act: 'talk', stage: 10, npc: 'habasi', topic: 'key', line: 'ask', choices: [[1, 'yes']], seams: [], ...more });
  const of = (...steps: object[]) => hand.handSteps({ quest: 'q', stage: 10, steps: steps as Record<string, unknown>[] }, find);

  const good = of(talk({ seams: [{ k: 'dead', npc: 'rat' }], bounty: 1000 }), { act: 'script', stage: 20, script: 'there', npc: 'edras', cast: 'invisibility' });
  assert.deepEqual(good.missing, []);
  assert.deepEqual(good.steps, [
    { act: 'talk', stage: 10, npc: 'habasi', cell: 'hall', pos: [1, 2, 3], topic: 'key', expectInfo: 'ask', choices: [{ n: 1, expectInfo: 'yes' }], seams: [{ k: 'dead', npc: 'rat', cell: 'hall', pos: [1, 2, 3], refKey: 'c:1:0' }], mood: 70, bounty: 1000 },
    { act: 'script', stage: 20, script: 'there', seams: [], reach: { npc: 'edras', cell: 'hall', pos: [1, 2, 3], refKey: 'c:1:0', cast: 'invisibility' } }]);
  assert.deepEqual(of(talk({ topic: null, line: 'hello', choices: [], stage: 5 })).missing, []);

  assert.match(of(talk({ line: 'gone' })).missing.join(), /no line gone/);
  assert.match(of(talk({ topic: 'work' })).missing.join(), /line ask is under "key", not "work"/);
  assert.match(of(talk({ topic: null, line: 'ask', choices: [] })).missing.join(), /not "a greeting"/);
  assert.match(of(talk({ npc: 'stacey' })).missing.join(), /line ask is habasi's, not stacey's/);
  assert.match(of(talk({ choices: [] })).missing.join(), /the last line of 10 does not write it/);
  assert.match(of(talk({ cell: 'nowhere' })).missing.join(), /habasi stands nowhere in nowhere/);
  assert.match(of(talk({ seams: [{ k: 'dead', npc: 'nobody' }] })).missing.join(), /nobody stands nowhere/);
  assert.match(of({ act: 'script', stage: 20, script: 'gone', npc: 'edras' }).missing.join(), /no script gone/);
});

test('the retail game: every way read by hand is made, and the model plays each alone, beside a stranger and with a friend; the browser runner blocks what it cannot do', { skip, timeout: 900_000 }, async () => {
  const libs = await loadLibs(), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f));
  const built = libs.plans.buildPlans(files, { hand: true }), plans = built.plans as Plan[];
  assert.deepEqual(built.missing, []);
  assert.deepEqual(plans.map((p) => p.id), hand.HAND_WAYS.map((w) => `${w.quest}+${w.stage}`));
  for (const p of plans) for (const s of p.steps) assert.ok(built.cells[s.cell ?? s.reach!.cell]?.via, `${p.id}: a way out of ${s.cell ?? s.reach!.cell}`);

  let tables = process.env.OMW_TEST_TABLES;
  if (!tables) {
    tables = tmpDataDir();
    const done = spawnSync('sh', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW!, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const foot = libs.foot.footprints(plans, files), w = await openWorld(plans, MW!, tables, { libs }), wrong: string[] = [], friends = new Map<string, boolean>();
  try {
    for (const mode of ['solo', 'pair', 'party']) {
      const dir = tmpDataDir();
      const r = await playMode(w, libs, { plans, cells: built.cells, foot, mode, dir, seats: 4, size: 5, minutes: 4, log: () => {}, label: mode });
      wrong.push(...r.crew.leaks.map((x: string) => `${mode} leak: ${x}`), ...r.relogs.map((x) => `${mode} new login: ${x}`));
      for (const p of plans) {
        const f = join(dir, mode, libs.fast.fileOf(p.id));
        if (!existsSync(f)) { wrong.push(`${mode} ${p.id}: no result`); continue; }
        const row = JSON.parse(readFileSync(f, 'utf8')).attempts.at(-1).row, said = JSON.stringify(row);
        if (mode === 'party') friends.set(p.id, row.b !== undefined && !row.b.blocked);
        for (const one of [row, row.b]) if (one?.blocked) wrong.push(`${mode} ${p.id}@${one.blockedAt}: ${String(one.why ?? '').slice(0, 300)}`);
        if (/set by quest:/.test(said)) wrong.push(`${mode} ${p.id}: a script's stage was set by the hook`);
      }
    }
    wrong.push(...[...w.notes.keys()].filter((x) => x.startsWith('an item a line gave the leader never came')));
    // By design: the death that ends the quest is spared the friend, and in the leader's world the man lies dead (quest-handplans.mjs).
    const his = wrong.findIndex((x) => x.startsWith("party il_protectentius+200@200: ") && x.includes("saprius entius lies dead here, not this character's kill"));
    // Unless the pass every 2 s that ends a spared death (respawndead.ts) came while the friend was out of that room: he stands there again for them,
    // and they end the quest themselves.
    if (his >= 0) wrong.splice(his, 1);
    else assert.equal(friends.get('il_protectentius+200'), true, 'the friend finds him dead, or ends the quest themselves');
    assert.deepEqual(wrong, []);

    const c = await ModelClient.join(w, 'browser');
    try {
      Object.defineProperty(c, 'can', { value: undefined }); // the page has no such field
      for (const p of plans.filter((x) => x.needs)) await assert.rejects(libs.s710.playStep({ log: () => {}, sleep: async () => {}, serverLogSince: () => ({ text: '', mark: 0 }) }, c, built.cells, p, p.steps[0], 0), new RegExp(`the plan needs a ${p.needs}`));
    } finally { c.close(); }
  } finally { await w.close(); }
});
