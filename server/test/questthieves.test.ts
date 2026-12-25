// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Strangers cannot steal a quest (bots/questthieves.ts): one quest of each kind from the retail plans, against the real server. What
// it asks for lies in a chest, on the ground, in a living pocket, with a merchant, or on somebody it has killed. Four strangers take,
// buy, lift, kill and loot everything there before the player comes, at the same moment, and after. The player gets the thing and the
// quest ends, every time. How long they waited is printed; the bot plays every such quest of the game.
//   OMW_MWDATA=<Data Files> OMW_TEST_TABLES=<build-tables.sh output> npx tsx --test test/questthieves.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpDataDir } from './helpers';
import { count, open, ORDERS, steals, tagOf, type How, type Source } from '../bots/questthieves';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => d && existsSync(join(d, 'Morrowind.esm')) && existsSync(join(d, 'Bloodmoon.esm')));
const skip = !MW ? 'no retail data' : !existsSync(fileURLToPath(new URL('../../wasm-build/mp-scenarios/_qmcrew.mjs', import.meta.url))) ? 'no wasm-build/ beside server/' : false;
const PLAY: [How, string][] = [['chest', 'a1_11_zainsubaniinformant'], ['ground', 'ms_fargothring'], ['pocket', 'mg_flowers'], ['buy', 'mg_flowers'], ['body', 'mg_flowers'], ['victim', 'ms_warlords']];

test('no stranger can take from a player what their quest needs', { skip, timeout: 900_000 }, async () => {
  let tables = process.env.OMW_TEST_TABLES;
  if (!tables) {
    tables = tmpDataDir();
    const made = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW!, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(made.status, 0, made.stderr.slice(0, 400));
  }
  const k = await open(MW!, tables), foot = k.libs.foot.footprints(k.plans, k.files), faults: string[] = [];
  try {
    for (const [how, id] of PLAY) {
      const plans = k.plans.filter((p) => p.id.toLowerCase() === id), good = new Map<string, Source>();
      assert.equal(plans.length, 1, `${id} is a plan`);
      const run = (order: typeof ORDERS[number]) => steals({ w: k.w, libs: k.libs, things: k.things, plans, cells: k.cells, foot, how, order, dir: tmpDataDir(), strangers: 4, limitHours: 100, good, tag: tagOf(how, order) });
      const alone = await run('alone');
      if (!alone.cases.some((c) => c.got) || alone.ended.get(plans[0]!.id) !== 'ended') { faults.push(`${how} ${id} does not end alone: ${alone.ended.get(plans[0]!.id)}`); continue; }
      for (const order of ORDERS.slice(1)) {
        const r = await run(order), n = count(alone, r);
        console.log(`# ${how} ${id} ${order}: ${n.atOnce.length} at once, ${n.later.map((c) => `${c.item} after ${c.hours} game hours, ${c.seconds.toFixed(1)} s`).join('; ') || 'none later'}, ${n.blocked.length} blocked`);
        if (!r.cases.some((c) => c.strangers.includes('ok') || c.strangers.some((x) => / ok$|^killed, took [1-9]/.test(x)))) faults.push(`${how} ${id} ${order}: no stranger got anything, nothing was tested`);
        faults.push(...n.blocked.map((c) => `${how} ${id} ${order}: ${c.item} ${c.got ? 'gone from the pack' : c.why}`), ...n.stopped.map((x) => `${how} ${order}: ${x}`));
      }
    }
  } finally { await k.w.close(); }
  assert.deepEqual(faults, []);
});
