// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// bots/questmodel.ts, the quest matrix without an engine: a few plans of the retail game against the
// real server, alone and in pairs, and the proof that its two checks can fail (a stage that did not
// come back at a new login; a line the retail rules do not give). OMW_TEST_TABLES=<build-tables.sh
// output> plays them with the phase tables; without it the server runs without phases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';
import { Character, loadLibs, ModelClient, openWorld, playMode, relogDiff, selfShownOf, type Plan } from '../bots/questmodel';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => d && existsSync(join(d, 'Morrowind.esm')) && existsSync(join(d, 'Bloodmoon.esm')));
const RUNNER = existsSync(fileURLToPath(new URL('../../wasm-build/mp-scenarios/_qmcrew.mjs', import.meta.url)));
const skip = !MW ? 'no retail data' : !RUNNER ? 'no wasm-build/ beside server/' : false;
// The last two leave a menu open and come back to it (finding 436): at a topic, and at a greeting.
const PLAY = ['a1_1_findspymaster', 'a1_2_antabolisinformant', 'mg_flowers', 'ic1_marshmerrow', 'mv_paralyzedbarbarian', 'bm_brodirgrove'];

test('questmodel plays retail plans against the real server, and its checks can fail', { skip, timeout: 600_000 }, async () => {
  const libs = await loadLibs();
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f));
  const built = libs.plans.buildPlans(files, {});
  const plans = (built.plans as Plan[]).filter((p) => PLAY.includes(p.id.toLowerCase()));
  assert.ok(plans.length >= 3, `the plans are there: ${plans.map((p) => p.id).join()}`);
  const foot = libs.foot.footprints(built.plans, files);
  const w = await openWorld(built.plans, MW!, process.env.OMW_TEST_TABLES ?? join(tmpDataDir(), 'no-tables'), { libs });
  try {
    for (const mode of ['solo', 'pair']) {
      const dir = tmpDataDir();
      const r = await playMode(w, libs, { plans, cells: built.cells, foot, mode, dir, seats: 4, size: 5, minutes: 3, log: () => {}, label: mode });
      assert.deepEqual(r.crew.leaks, [], `${mode}: nobody moved another's state`);
      assert.deepEqual(r.relogs, [], `${mode}: a new login gives everything back`);
      for (const p of plans) {
        const f = join(dir, mode, libs.fast.fileOf(p.id));
        assert.ok(existsSync(f), `${mode}: ${p.id} has a result`);
        const row = JSON.parse(readFileSync(f, 'utf8')).attempts.at(-1).row;
        assert.equal(row.blocked ?? null, null, `${mode} ${p.id}@${row.blockedAt}: ${String(row.why ?? '').slice(0, 300)}`);
      }
    }
    // Reputation with a House is not membership (fg_debtstoine 50 after three Hlaalu orders: 39, the line wants 40).
    const pc = new Character(), n = w.data.speaker('lirielle stoine'), was = w.data.baseDisposition(n, pc);
    pc.factions.set('hlaalu', { rank: 0, reputation: 25, expelled: false });
    assert.equal(w.data.baseDisposition(n, pc), was);
    pc.factions.set('hlaalu', { rank: 1, reputation: 25, expelled: false });
    assert.notEqual(w.data.baseDisposition(n, pc), was);
    // A plan that asks for a line the retail rules do not give must block, with the line that answered.
    const good = plans.find((p) => p.id === 'mg_flowers')!, dir = tmpDataDir();
    const bad = { ...good, steps: [{ ...good.steps[0]!, expectInfo: '1' }, ...good.steps.slice(1)] } as Plan;
    await playMode(w, libs, { plans: [bad], cells: built.cells, foot, mode: 'solo', dir, seats: 1, size: 5, minutes: 1, log: () => {}, label: 'bad' });
    const row = JSON.parse(readFileSync(join(dir, 'solo', libs.fast.fileOf(bad.id)), 'utf8')).attempts.at(-1).row;
    assert.match(String(row.why), /answered by INFO \d+, the plan wants 1\b/);
    // A stage the character believes it has and the server never heard of must be named.
    const c = await ModelClient.join(w, 'forgets');
    await c.cmd('quest:mg_flowers:10');
    c.me.journal['ms_umbra'] = 10;
    c.close();
    const lost = await relogDiff(w, c);
    assert.equal(lost.length, 1, lost.join('; '));
    assert.match(lost[0]!, /ms_umbra: played to 10, back at nothing/);
  } finally { await w.close(); }
});

test('whom their own script hides and shows again: the script and the journal it asks for, read from the phase tables (finding 1570)', () => {
  const dir = tmpDataDir(), when = [{ quest: 'tr_shrinedead', cmp: 'ge', value: 10 }], row = { op: 'enable', implicit: true, source: 'script:lichscript', target: 'lich', when };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify({ stages: { 'tr_shrinedead:10': [row, { ...row, op: 'disable' }, { ...row, target: 'bones', implicit: undefined }, { ...row, target: 'guard', source: 'info:1' }] } }));
  assert.deepEqual([...selfShownOf(dir)], [['lich', [{ script: 'lichscript', when }]]]);
  assert.equal(selfShownOf(join(dir, 'none')).size, 0, 'no tables: nobody');
});
