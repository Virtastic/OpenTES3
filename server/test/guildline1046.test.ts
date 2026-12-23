// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1046: s1430-s1435 play the guild lines s1120-s1124 left out (the Mages' escorts, necromancers and vampire cure,
// the Thieves' Bal Molagmer chain and the bitter-cup bribe) on _guildline.mjs, and s1439 is the guilds matrix slice for
// mg_ and tg_. A harness run costs a bake and an hour of two browsers, so this pins without a browser: the scenarios'
// shape (unique ids in the OT3-1046 range, the skeleton, a JOURNEY.md row each) and, on the retail masters (skipped
// without them), that every talk step in each scenario's STEPS is still the plan the generator writes from the ESMs:
// the same speaker, topic, INFO id, choices, stage and seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(DIR, '_guildline.mjs')) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const FILES = [
  's1430-mages-escort-scholars.mjs', 's1431-mages-necromancers-vampire-cure.mjs', 's1432-thieves-bal-molagmer-locket-ledger.mjs',
  's1433-thieves-bal-molagmer-deed-enamor.mjs', 's1434-thieves-bal-molagmer-books-goblet.mjs', 's1435-thieves-bitter-bribe-fighters.mjs',
];

type Step = { act: string; quest: string; stage?: number; npc?: string; topic?: string | null; expectInfo?: string; choices?: unknown[]; seams?: unknown[]; script?: string; cell?: string };

test('OT3-1046: the scenarios have unique ids in s1430-s1439, the _guildline skeleton and a JOURNEY.md row each', { skip }, () => {
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  const all = readdirSync(DIR).filter((f) => /^s\d+-/.test(f));
  for (const f of [...FILES, 's1439-guilds-matrix-mages-thieves.mjs']) {
    const id = f.split('-')[0]!;
    assert.deepEqual(all.filter((x) => x.startsWith(`${id}-`)), [f], `${id} is unique`);
    assert.ok(Number(id.slice(1)) >= 1430 && Number(id.slice(1)) <= 1439, `${id} is in the OT3-1046 range`);
    assert.match(journey, new RegExp(`^\\| ${id} \\| ${f.replace(/\./g, '\\.')} \\|`, 'm'), `JOURNEY.md has the ${id} row`);
    const src = readFileSync(join(DIR, f), 'utf8');
    if (id !== 's1439') {
      assert.match(src, /from '\.\/_guildline\.mjs'/, `${id} is on the skeleton`);
      assert.match(src, /export const managedPeer = true/);
    } else {
      assert.match(src, /QUEST_FILTER: '\^\(mg\|tg\)_'/);
      assert.match(src, /import\('\.\/s710-quest-matrix\.mjs\?s1439'\)/, 'an instance of s710 of its own');
    }
  }
});

test('OT3-1046: every scenario\'s STEPS imports and every step has a cell the line can reach', { skip }, async () => {
  for (const f of FILES) {
    const m = await import(join(DIR, f)) as { STEPS: Step[]; CELLS: Record<string, { name: string; interior: boolean; via?: string }>; WATCH: string[]; default: unknown };
    assert.equal(typeof m.default, 'function', f);
    assert.ok(m.STEPS.length >= 5, `${f}: steps`);
    for (const s of m.STEPS) {
      if (!s.cell) continue;
      assert.ok(m.CELLS[s.cell], `${f}: no CELLS entry for "${s.cell}" (step ${s.quest} ${s.stage ?? s.act})`);
      assert.ok(m.CELLS[s.cell]!.name, `${f}: ${s.cell} has a name`);
    }
    for (const s of m.STEPS) assert.ok(m.WATCH.includes(s.quest), `${f}: ${s.quest} is watched`);
  }
});

test('OT3-1046 on the retail masters: each scenario\'s talk steps are the generated quest plans', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; quest?: string; steps: Step[] }[] } };
  const t = buildPlans(defaultContentList(MW!), { quests: /^(tg_ss_|tg_bitter|mg_escort|mg_killnecro|mg_vampire|fg_killcronies)/i, endings: true });
  const keys = ['act', 'stage', 'npc', 'topic', 'expectInfo', 'script'] as const;
  for (const f of FILES) {
    const m = await import(join(DIR, f)) as { STEPS: Step[] };
    const quests = [...new Set(m.STEPS.map((s) => s.quest))];
    for (const q of quests) {
      const plan = t.plans.find((p) => p.id === q), ways = t.plans.filter((p) => p.quest === q); // s1434 ends the goblet errand the other way
      assert.ok(plan, `${f}: no plan ${q}`);
      const mine = m.STEPS.filter((s) => s.quest === q && s.act !== 'move');
      // a scenario may play only part of a plan (s1435 plays the first two and the last of FG_KillCronies)
      for (const s of mine) {
        const p: Record<string, unknown> | undefined = [plan!, ...ways].flatMap((w) => w.steps).find((x) => x.stage === s.stage && x.act === s.act);
        assert.ok(p, `${f}: ${q} has no plan step at stage ${s.stage}`);
        for (const k of keys) assert.equal(String(s[k]), String(p![k]), `${f}: ${q} ${s.stage} ${k}`);
        // `sameInfo` names lines that say the same to somebody else: the scenario asks for the one its own player gets.
        const choices = (l: unknown): string => JSON.stringify(((l ?? []) as { n: number; expectInfo: string }[]).map((x) => [x.n, x.expectInfo]));
        assert.equal(choices(s.choices), choices(p!.choices), `${f}: ${q} ${s.stage} choices`);
        // TGGlove aside: the plan puts Stacey's gloves on, as s1432 does; s1433 has none, so nothing takes back what it writes.
        // The plan plants the dagger and the note in the chest; s1433 writes what Stacey's script notes of that, which stays.
        const seams = (l: unknown): string => JSON.stringify(((l ?? []) as { k: string; name?: string; npc?: string }[]).filter((x) => x.name !== 'tgglove')
          .map((x) => (x.k === 'put' ? { k: 'local', npc: x.npc, name: x.name, value: 1 } : x)));
        assert.equal(seams(s.seams), seams(p!.seams), `${f}: ${q} ${s.stage} seams`);
      }
    }
  }
});
