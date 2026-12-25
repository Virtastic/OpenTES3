// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The planner (tools/quest-plans.mjs) says beside a stage what the same script sets (`also`). A name the
// script declares is its own variable, also when a global has the same one: ColonyTimer's `short dayspassed`
// is not the clock's DaysPassed, and the full replay (hostilereplay, OMW_HOSTILE=all) lost it at a reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => d && existsSync(join(d, 'Morrowind.esm')) && existsSync(join(d, 'Bloodmoon.esm')));
type Step = { stage: number; also?: { npc?: string; name: string; value: number }[] };

test('a plan does not take a variable of the script for the global of the same name', { skip: MW ? false : 'no retail data', timeout: 300_000 }, async () => {
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: Step[] }[] } };
  const steps = buildPlans(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f)), { quests: /^colony_update$/i }).plans.find((p) => p.id.toLowerCase() === 'colony_update')!.steps;
  const also = steps.find((s) => s.stage === 30)!.also ?? [];
  assert.deepEqual(also.filter((x) => !x.npc).map((x) => x.name), ['colonystate'], 'its own day counter is not the clock');
  assert.equal(also[0]!.value, 5, 'the story global it does set stays');
});
