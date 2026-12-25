// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1414: TWO DOORS IN ONE PLACE. BM_SkaalAttack 100 gives the player a house in the Skaal village: rigmorDoorScript
// shows its door and hides the old door of the hut, which stands in exactly the same place and leads to the old room. It does
// both only when it finds its own door hidden. After a relogin the server had shown that door already, and the old one stayed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { groupWorld, settle, GROUP_CELL } from './partygroup';
import { buildEffectTables } from '../src/phase/effectcheck';
import { MW, ROOT } from './esmfacts';
import { TestClient } from './helpers';

const NEW = 'c:30:1', OLD = 'c:31:1', FAR = '30,30', Q = 'bm_skaalattack', AT = `${Q}:100`;
const row = (op: string, target: string, line: number, cmp: string, implicit = false) =>
  ({ op, cmd: op, args: [], source: 'script:rigmordoorscript', site: `script:rigmordoorscript:${line}`, when: [{ quest: Q, cmp, value: 100 }], ...(implicit ? { implicit: true } : {}), target });
// The scanner's rows of the retail masters (pinned below).
const EFFECTS = {
  stages: { [AT]: [row('enable', 'ex_s_door_rigmor2', 10, 'ge', true), row('disable', 'ex_s_door_rigmor', 11, 'ge')] },
  unattributed: [row('disable', 'ex_s_door_rigmor2', 5, 'lt', true), row('enable', 'ex_s_door_rigmor', 6, 'lt')],
};
const analysis = { readsPlayer: ['journal'], globalsRead: [], globalsWritten: [], refWrites: ['disable', 'enable'], onActivate: false, onDeath: false };
const TABLES = {
  'script-classes.json': { rigmordoorscript: { run: 'client', why: ['reads-player'], attachedTo: ['ex_s_door_rigmor2'], analysis } },
  'client-local-refs.json': { [FAR]: { 'c:30:0': 'rigmordoorscript' } },
  'phase-quests.json': { [Q]: { stages: [10, 100] } },
  'phase-ref-effects.json': EFFECTS,
};
const REFS = { [FAR]: { 'c:30:0': { id: 'ex_s_door_rigmor2', ops: ['disable', 'enable'], stages: [AT] }, 'c:31:0': { id: 'ex_s_door_rigmor', ops: ['disable', 'enable'], stages: [AT] } } };
type Cell = { cellKey: string; disabled: string[] };

for (const on of [true, false]) test(`finding 1414: the old door is gone when the new one is shown (script classes ${on ? 'on' : 'off'})`, async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: on } }, REFS, TABLES);
  const village = async (c: TestClient): Promise<boolean[]> => { // [the new door stands, the old one stands]
    c.inbox.events.length = 0;
    c.sendCellChange(FAR, 30 * 8192 + 4096, 30 * 8192 + 4096, 0);
    const s = (await c.waitEvent('WorldCellState', (v) => (v as Cell).cellKey === FAR)).value as Cell;
    return [!s.disabled.includes(NEW), !s.disabled.includes(OLD)];
  };
  const relog = async (name: string, c: TestClient): Promise<TestClient> => {
    c.close();
    await settle(400);
    const again = await TestClient.connect(w.server.port);
    t.after(() => again.close());
    await again.joinExisting(name);
    await settle(400);
    return again;
  };
  // Through the village before the end, as every player: the script hides the new door.
  const [a, b, c] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cato')];
  for (const f of [a, b, c]) {
    await village(f.c);
    f.c.sendEvent('ObjectEnabled', { ref: { __refnum: { index: 30, contentFile: 1 } }, cellKey: FAR, enabled: false, script: 'rigmordoorscript' });
    await settle();
    f.c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    await settle();
  }
  // The end of the quest in the Great Hall, and a relogin before the way out.
  a.c.sendEvent('JournalEntry', { questId: Q, index: 100 });
  await settle(400);
  assert.deepEqual(await village(await relog('Avis', a.c)), [true, false], 'after the update');
  // One who has been there before the update: the new door is filed as shown, the old one is not filed.
  w.server.playerStore.update(b.charId, (d) => { d.journal = { ...d.journal, [Q]: 100 }; d.facts = { ...d.facts, [FAR]: { [NEW]: { t: 'enabled' } } } as typeof d.facts; });
  assert.deepEqual(await village(await relog('Brannoc', b.c)), [true, false], 'healed at the next login');
  assert.equal((await village(await relog('Cato', c.c)))[1], true, 'whoever has not finished the quest has the old door');
});

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
test('finding 1414 on the retail masters: what a script that shows its own object hides beside it', { skip }, async () => {
  const sq = await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs')) as { scan(f: string[]): { refEffects: typeof EFFECTS; quests: object } };
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const s = sq.scan(defaultContentList(MW!));
  const rows = (list: { target: string; op: string; when?: unknown }[]) => list.filter((r) => /^ex_s_door_rigmor/.test(r.target)).map((r) => [r.op, r.target, r.when]);
  assert.deepEqual([rows(s.refEffects.stages[AT]!), rows(s.refEffects.unattributed)], [rows(EFFECTS.stages[AT]!), rows(EFFECTS.unattributed)]);
  const hides = [...buildEffectTables(s.refEffects as never, s.quests as never).gatedEnables.values()].flat().filter((g) => g.hides).map((g) => [g.script, g.target, g.hides]);
  // lairDoor does both in every frame: the same thing said twice. GlenmorilRaven is not here: the witch at the altar has a script of her own.
  assert.deepEqual(hides.sort(), [['lairdoor', 'bm_ka_door_dark_udyr', ['terrain_bm_ice_unique']], ['rigmordoorscript', 'ex_s_door_rigmor2', ['ex_s_door_rigmor']]]);
});
