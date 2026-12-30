// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2282: A CHEST THAT ASKS WHETHER IT IS EMPTY, AT THE FIRST STEP INTO THE HOUSE AFTER A LOGIN. ColonyChestMaryn puts five raw
// ebony into itself (CO_6a 10) and writes CO_6a 20, "I've taken all the ore", once they are gone. A new page knows from the login that the ore
// was put in (finding 1390) and hears what lies in the chest with the state of the room, some frames after the script has asked. The script
// itself is played here on the page's side, against the real server.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { contentRef, eventsOf, groupWorld, settle, GROUP_CELL as CELL, type Body } from './partygroup';
import { TestClient } from './helpers';
import { frame, newWorld, parse } from './scriptplay';
// @ts-ignore -- plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const MW = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm'))), skip = MW ? false : 'no retail masters';
const CHEST = 'com_chest_02_maryn', ORE = 'ingred_raw_ebony_01', SCRIPT = 'colonychestmaryn', IN_CHEST = `${CHEST} ${ORE}`;
interface Tables { scripts: Map<string, string>; placed: Map<string, { id: string; cell: string }>; attached: Map<string, string[]>; kinds: Map<string, string> }
type Reads = Record<string, Record<string, string[]>>;
let kept: { text: string; reads: Reads } | undefined;
function masters() {
  if (kept) return kept;
  const has = readdirSync(MW!), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => join(MW!, has.find((h) => h.toLowerCase() === n.toLowerCase())!));
  const db = (sq.load as unknown as (f: string[]) => Tables)(files);
  const classes = Object.fromEntries([...db.scripts.keys()].map((id) => [id, { run: 'client', classes: db.attached.has(id) ? ['local'] : ['global'], attachedTo: db.attached.get(id) ?? [] }]));
  return kept = { text: db.scripts.get(SCRIPT)!, reads: (sq.containerReads as unknown as (...a: unknown[]) => Reads)(db.placed, db.scripts, classes, db.kinds) };
}

test('finding 2282 on the retail masters: the chests a script counts, and the one that asks whether it is empty', { skip }, () => {
  assert.deepEqual(Object.entries(masters().reads).flatMap(([cell, r]) => Object.entries(r).map(([, items]) => `${cell}: ${items.join(', ')}`)).sort(), [
    'ghostgate, tower of dusk lower level: bk_enamor, glass_dagger_enamor', `raven rock, uryn maren's house: ${ORE}`, 'vivec, jeanne: trader: misc_dwarfbone_unique',
  ]);
});

/** `opened`: somebody has opened the chest, so the server has a row of its contents. */
async function play(t: TestContext, classes: boolean, opened: boolean): Promise<void> {
  const { text, reads } = masters(), script = parse(SCRIPT, text), counted = Object.values(reads).some((r) => Object.values(r).some((items) => items.includes(ORE)));
  const w = await groupWorld(t, { sharing: { scriptClasses: classes } }, { [CELL]: { 'c:50:0': { id: CHEST, ops: ['additem', 'disable', 'enable'], stages: ['co_6:10', 'co_6a:10'] } } }, {
    'script-classes.json': { [SCRIPT]: { run: 'client', why: ['reads-player'], attachedTo: [CHEST], analysis: { onActivate: true, journalRead: ['co_6', 'co_6a'], refWrites: ['additem', 'disable', 'enable'],
      actsFromZero: ['doonce', 'enabled'], givesAgain: [ORE] } } },
    'client-local-refs.json': { [CELL]: { 'c:50:0': SCRIPT } }, 'container-reads.json': counted ? { [CELL]: { 'c:50:0': [ORE] } } : {} });
  const seeds = async (): Promise<void> => {
    for (const e of w.peer.inbox.events.splice(0)) if (e.name === 'ContainerSeedAsk') {
      const v = (e.value as Body)['vphase'];
      w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [], ...(v ? { vphase: v as string } : {}) });
    }
    await settle(300);
  };
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  /** One page: `early` frames in the room before the server's word about it. */
  const page = async (c: TestClient, stage: number, early: number) => {
    const world = newWorld(), own = new Map<string, number>();
    world.journal.set('co_6a', stage);
    const ore = (items: { id: string; n: number }[]): void => { world.items.set(IN_CHEST, items.filter((i) => i.id.toLowerCase() === ORE).reduce((n, i) => n + i.n, 0)); };
    for (const e of c.inbox.events) {
      const v = e.value as Body;
      if (e.name === 'PhaseView') for (const vars of Object.values((v['members'] ?? {}) as Record<string, Record<string, Record<string, number>>>)) for (const [k, n] of Object.entries(vars['c:50:1'] ?? {})) own.set(k, n);
      if (e.name === 'FarContainers') for (const r of v['c'] as { ref: string; items: { id: string; n: number }[] }[]) if (r.ref === 'c:50:1') ore(r.items);
      if (e.name === 'FarContainers') for (const r of (v['laid'] ?? []) as { ref: string; items: Record<string, number> }[]) if (r.ref === 'c:50:1') ore(Object.entries(r.items).map(([id, n]) => ({ id, n }))); // the chest has none of its own
    }
    for (let i = 0; i < early; i++) frame(script, own, world, CHEST);
    const written = world.journal.get('co_6a')!;
    return { world, own, ore, written };
  };
  const say = async (c: TestClient, p: Awaited<ReturnType<typeof page>>): Promise<void> => {
    if ((p.world.items.get(IN_CHEST) ?? 0) > 0) {
      c.sendEvent('ScriptEffect', { kind: 'additem', ref: contentRef(50), cellKey: CELL, script: SCRIPT, args: { item: ORE, count: 5 } });
      if (opened) {
        c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
        c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId: 1, op: 'put', itemId: ORE, n: 5 });
      }
    }
    for (const [name, value] of p.own) c.sendEvent('MemberVarUpdate', { ref: contentRef(50), cellKey: CELL, name, value });
    await settle(250);
    await seeds();
  };
  const back = async (f: { c: TestClient; name: string }): Promise<TestClient> => {
    f.c.close();
    await settle(400);
    const c = await TestClient.connect(w.server.port);
    t.after(() => c.close());
    await c.joinExisting(f.name);
    c.sendEvent('ChargenComplete', {});
    await settle(300);
    return c;
  };
  // Avis walks into the house at stage 10: the script fills the chest. Brannoc, a stranger, does the same in their own game and takes it all.
  const first = await page(a.c, 10, 5);
  assert.equal(first.written, 10);
  assert.equal(first.world.items.get(IN_CHEST), 5);
  await say(a.c, first);
  const told = (p: Awaited<ReturnType<typeof page>>) => ({ entry: p.written, putIn: p.own.get('doonce'), ore: p.world.items.get(IN_CHEST) ?? 0 });
  if (!opened) {
    assert.equal((w.server.world as unknown as { cells: { peekContainer(c: string, r: string): unknown } }).cells.peekContainer(CELL, 'c:50:1'), undefined, 'the server has no row of it');
    assert.deepEqual(told(await page(await back(a), 10, 5)), { entry: 10, putIn: 1, ore: 5 }, 'the ore still lies there: nothing is written');
    return;
  }
  await say(b.c, await page(b.c, 10, 5));
  b.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId: 2, op: 'take', itemId: ORE, n: 5 });
  await settle(300);
  assert.equal(eventsOf(b.c, 'ContainerOpResult').find((r) => r['opId'] === 2)?.['ok'], true, 'Brannoc has the ore');
  // A new page each, and some frames in the house before the server has told the room.
  const again = await page(await back(a), 10, 5), taken = await page(await back(b), 10, 5);
  assert.deepEqual(told(again), { entry: 10, putIn: 1, ore: 5 }, 'the ore still lies there, not five more: nothing is written');
  assert.deepEqual(told(taken), { entry: 20, putIn: 2, ore: 0 }, 'who has taken it: written');
}
for (const classes of [true, false]) for (const opened of [true, false]) test(`finding 2282: Maryn's chest after a login, script classes ${classes ? 'on' : 'off'}, ${opened ? 'opened before' : 'never opened by anybody'}`, { skip }, (t) => play(t, classes, opened));
