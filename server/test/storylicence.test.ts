// OT3-164: who may hurt a story actor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContentTable } from '../src/core/content-table';

test('defaults: Fargoth and Caius are story actors nobody may hurt', async () => {
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')));
  const lic = t.storyLicence([{ id: 7, journal: { a1_1_findspymaster: 10 } }]);
  assert.ok(lic.actors.includes('fargoth') && lic.actors.includes('caius cosades'));
  assert.deepEqual(lic.players, { 7: [] }, 'every human listed, licensed for nothing');
});

test('an operator-listed kill quest licenses its actor for the character on it, not their party', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ct-'));
  writeFileSync(join(dir, 'content-table.json'), JSON.stringify({ storyActors: { 'Dagoth_Ur_1': ['C3_DestroyDagoth'], fargoth: [] } }));
  const t = await ContentTable.load(dir);
  const lic = t.storyLicence([
    { id: 1, journal: { c3_destroydagoth: 5 } },
    { id: 2, journal: {} }, // in a party with 1: no licence of their own
    { id: 3, journal: { a1_1_findspymaster: 1 } },
  ]);
  assert.deepEqual(lic.actors.sort(), ['dagoth_ur_1', 'fargoth']);
  assert.deepEqual(lic.players, { 1: ['dagoth_ur_1'], 2: [], 3: [] });
});

test("game-data kill stages license a character on the quest and below the stage only", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ct-'));
  const phase = mkdtempSync(join(tmpdir(), 'pt-'));
  writeFileSync(join(phase, 'story-kills.json'), JSON.stringify({
    'Crassius Curio': [{ quest: 'B6_BeroHort', index: 5, source: 'info:x:1' }],
    'someone else': [{ quest: 'b6_berohort', index: 5 }], // not a story actor: irrelevant
  }));
  const t = await ContentTable.load(dir, phase);
  const lic = t.storyLicence([
    { id: 1, journal: { b6_berohort: 1 } },  // on the quest, before the death's stage
    { id: 2, journal: { b6_berohort: 5 } },  // already past it
    { id: 3, journal: {} },                   // never on it
    { id: 4, journal: { B6_BeroHort: 0 } },  // started at 0, case-insensitive
  ]);
  assert.ok(lic.actors.includes('crassius curio'));
  assert.ok(!lic.actors.includes('someone else'), 'only the protected set is protected');
  assert.deepEqual(lic.players[1], ['crassius curio']);
  assert.deepEqual(lic.players[2], [], 'past the stage: protected again');
  assert.deepEqual(lic.players[3], [], 'not on the quest: protected');
  assert.deepEqual(lic.players[4], ['crassius curio']);
});

test('no phase dir / no story-kills.json: the defaults still load', async () => {
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), mkdtempSync(join(tmpdir(), 'pt-')));
  assert.deepEqual(t.storyLicence([{ id: 1, journal: { b6_berohort: 1 } }]).players, { 1: [] });
});
