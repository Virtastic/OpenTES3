// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 887: AN OBJECT WHOSE SCRIPT HIDES IT ONCE STOOD THERE AGAIN AFTER A RELOG. The Heart of
// Lorkhan ("if CellChanged == 1: Disable, Set doOnce to 2", never again once doOnce is 2) and the nine statues
// of Hircine's maze (Disable, a werewolf in their place, doOnce 1). Their script runs on the character's client
// alone; its Disable is refused where the sim peer holds the cell, but the local that says "done" is kept
// and restored: after a relog the object stood there, and its script would never hide it again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupWorld, contentRef, eventsOf, settle, GROUP_CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const SCANNER = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'scan-quests.mjs');
const HEART = 20, KEY = 'c:20:1'; // the tables name Morrowind.esm 0, the session's content list 1
const row = (hidesOnce?: Record<string, number>) => ({ run: 'client', why: ['reads-player'], attachedTo: ['heart'],
  analysis: { readsPlayer: ['player-ref'], globalsRead: [], globalsWritten: [], refWrites: [], onActivate: false, onDeath: false, ...(hidesOnce ? { hidesOnce } : {}) } });
type Cell = { cellKey: string; disabled: string[]; memberVars?: Record<string, Record<string, number>> };

test('finding 887: what a character\'s own script hid for good stays hidden after a relog, for them alone', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } },
    { 'script-classes.json': { lorkhanheart: row({ doonce: 2 }) }, 'client-local-refs.json': { [GROUP_CELL]: { [`c:${HEART}:0`]: 'lorkhanheart' } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('ChargenComplete', {});
  b.c.sendEvent('ChargenComplete', {});
  const enter = async (c: TestClient): Promise<Cell> => {
    c.inbox.events.length = 0;
    c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
    await settle();
    c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    return (await c.waitEvent('WorldCellState', (v) => (v as Cell).cellKey === GROUP_CELL)).value as Cell;
  };
  // The script's earlier value is not a hide: Dagoth Ur has been called to the Heart, which stands.
  a.c.sendEvent('MemberVarUpdate', { ref: contentRef(HEART), cellKey: GROUP_CELL, name: 'doOnce', value: 1 });
  await settle();
  assert.deepEqual((await enter(a.c)).disabled, [], 'not hidden yet');

  // Destroyed; back in the chamber the script hides it and says so. The peer holds the cell.
  a.c.sendEvent('ObjectEnabled', { ref: contentRef(HEART), cellKey: GROUP_CELL, enabled: false, script: 'lorkhanheart' });
  a.c.sendEvent('MemberVarUpdate', { ref: contentRef(HEART), cellKey: GROUP_CELL, name: 'doOnce', value: 2 });
  await settle();
  a.c.close();
  await settle();
  const again = await TestClient.connect(w.server.port);
  t.after(() => again.close());
  await again.joinExisting('Avis');
  const st = await enter(again);
  assert.equal(st.memberVars?.[KEY]?.doOnce, 2, 'their script is told it has done its work');
  assert.deepEqual(st.disabled, [KEY], 'so the object it hid is hidden');

  // A friend who still has it to do sees it, in a party led by the one who is done too.
  assert.deepEqual((await enter(b.c)).disabled, []);
  const me = w.server.roster.inWorld().find((p) => p.name === 'Avis')!;
  w.party({ ...a, c: again, me }, b);
  await settle(400);
  assert.deepEqual((await enter(b.c)).disabled, [], 'the friend\'s own Heart is still to be struck');
});

// The visit itself (s2031, 24 December): the Heart was fought in a private copy, and the restore owed for that copy
// (OT3-1453) was paid as its victor came back, just as their script hid the Heart.
for (const first of ['the restore', 'the script'] as const) {
  test(`finding 887: what the script hides on a visit stays hidden on it, when ${first} is first`, async (t) => {
    const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } },
      { 'script-classes.json': { lorkhanheart: row({ doonce: 2 }) }, 'client-local-refs.json': { [GROUP_CELL]: { [`c:${HEART}:0`]: 'lorkhanheart' } } });
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    const shown = (c: TestClient) => eventsOf(c, 'ObjectEnabled')
      .filter((v) => (v['ref'] as { __refnum?: { index?: number } } | undefined)?.__refnum?.index === HEART).map((v) => v['enabled']);
    const hide = async (): Promise<void> => {
      a.c.sendEvent('ObjectEnabled', { ref: contentRef(HEART), cellKey: GROUP_CELL, enabled: false, script: 'lorkhanheart' });
      a.c.sendEvent('MemberVarUpdate', { ref: contentRef(HEART), cellKey: GROUP_CELL, name: 'doOnce', value: 2 });
      await settle();
    };
    const fork = async (on: boolean): Promise<void> => {
      if (on) w.server.phaseFacts.set(a.charId, GROUP_CELL, KEY, { t: 'forked', id: 'f887' });
      else w.server.phaseFacts.clear(a.charId, GROUP_CELL, KEY);
      await settle();
    };
    await fork(true);
    if (first === 'the restore') {
      await w.walk(a, '40,40');
      await fork(false); // the copy goes while they are away
      a.c.inbox.events.length = b.c.inbox.events.length = 0;
      await w.walk(a, GROUP_CELL);
      await a.c.waitUntil(() => shown(a.c).length > 0, 'the restore owed is paid');
      assert.deepEqual(shown(a.c), [true]);
      await hide();
      assert.equal(shown(a.c).at(-1), false, 'the last word is the script\'s');
    } else {
      a.c.inbox.events.length = b.c.inbox.events.length = 0;
      await hide();
      await fork(false); // the copy goes while they stand there
      assert.notEqual(shown(a.c).at(-1), true, 'the end of the fight does not show it again');
      await fork(true);
      await w.walk(a, '40,40');
      await fork(false);
      await w.walk(a, GROUP_CELL);
      await settle(400);
      assert.notEqual(shown(a.c).at(-1), true, 'nor does what is owed when they come back');
    }
    assert.deepEqual(shown(b.c), [], 'the friend beside them hears nothing of it');
  });
}

// A CellSnapshotReplace shows again whatever it does not list as hidden, and it did not list what the character's own script hid.
for (const [frame, send] of [
  ['of a reset, one for everybody', (w: GroupWorld) => w.server.api.world.resetCell(GROUP_CELL)],
  ['of a changed view, for one of them', async (w: GroupWorld, ...who: Friend[]) => { for (const f of who) await w.server.world.sendView(f.me, GROUP_CELL); }],
] as [string, (w: GroupWorld, ...who: Friend[]) => Promise<void>][]) {
  test(`finding 887: a new picture of the whole cell (${frame}) shows nobody what their own script hid`, async (t) => {
    const ASLEEP = 30, HER = 'c:30:1', waits = row(); // finding 1410: hidden until their own script has shown her
    const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } }, {
      'script-classes.json': { lorkhanheart: row({ doonce: 2 }), azuraend: { ...waits, analysis: { ...waits.analysis, wakesOnShow: { state: 2 } } } },
      'client-local-refs.json': { [GROUP_CELL]: { [`c:${HEART}:0`]: 'lorkhanheart', [`c:${ASLEEP}:0`]: 'azuraend' } } });
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    a.c.sendEvent('MemberVarUpdate', { ref: contentRef(HEART), cellKey: GROUP_CELL, name: 'doOnce', value: 2 });
    a.c.sendEvent('MemberVarUpdate', { ref: contentRef(ASLEEP), cellKey: GROUP_CELL, name: 'state', value: 2 });
    await settle();
    const pictures = async (): Promise<(Cell & { hold?: Record<string, boolean> })[]> => {
      a.c.inbox.events.length = b.c.inbox.events.length = 0;
      await send(w, a, b);
      const got = [];
      for (const f of [a, b]) got.push((await f.c.waitEvent('CellSnapshotReplace', (v) => (v as Cell).cellKey === GROUP_CELL)).value as Cell & { hold?: Record<string, boolean> });
      return got;
    };
    const [mine, theirs] = await pictures();
    assert.deepEqual(mine!.disabled, [KEY], 'the Heart they destroyed stays away; she whom their script has shown stays');
    assert.deepEqual(theirs!.disabled, [HER], 'the friend has both still to come: the Heart stands, she is hidden');

    w.party(a, b);
    await settle(400);
    const [lead, guest] = await pictures();
    assert.ok(lead!.disabled.includes(KEY));
    assert.ok(!guest!.disabled.includes(KEY), "the friend's own Heart stands, in the world of the one who is done too");
    assert.ok(guest!.disabled.includes(HER) || guest!.hold?.[HER] === false, 'and their own script still finds her hidden');
  });
}

test('finding 887: the scanner finds the scripts that hide their own object once', async () => {
  const { hidesOnce } = await import(SCANNER) as unknown as { hidesOnce: (text: string) => Record<string, number> | null };
  const S = (body: string) => hidesOnce(`begin x\nshort doOnce\n${body}\nend`);
  assert.deepEqual(S('if ( doOnce == 0 )\nDisable\nset doOnce to 1\nendif'), { doonce: 1 });
  assert.equal(S('if ( doOnce == 0 )\nset doOnce to 1\nendif\nif ( CellChanged == 1 )\nDisable\nendif'), null, 'the local says something else');
  assert.equal(S('if ( doOnce == 0 )\nDisable\nset doOnce to 1\nelseif ( GetJournalIndex q > 5 )\nEnable\nendif'), null, 'it may come back');
  assert.equal(S('if ( doOnce == 0 )\nDisable\nset doOnce to 1\nendif\nif ( foo == 1 )\nset doOnce to 1\nendif'), null, 'reached without hiding, too');
  assert.equal(S('if ( doOnce == 0 )\nif ( OnDeath == 1 )\nDisable\nset doOnce to 1\nendif\nendif'), null, 'a death is kept as a death');
  assert.equal(S('if ( doOnce == 0 )\n"other"->Disable\nset doOnce to 1\nendif'), null, 'another object');
});

test('finding 887 on the retail masters: the Heart and the statues of Hircine\'s maze', MW ? {} : { skip: 'no retail data' }, async () => {
  const { hidesOnce, load } = await import(SCANNER) as unknown as {
    hidesOnce: (text: string) => Record<string, number> | null; load: (files: string[]) => { scripts: Map<string, string> } };
  const db = load(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f)));
  assert.deepEqual(hidesOnce(db.scripts.get('lorkhanheart')!), { doonce: 2 });
  assert.deepEqual(hidesOnce(db.scripts.get('werestatue1script')!), { doonce: 1 });
  assert.deepEqual(hidesOnce(db.scripts.get('werestatue2script')!), { doonce: 1 });
  assert.equal(hidesOnce(db.scripts.get('dagothurcreature1')!), null, 'Dagoth Ur\'s first form: a death');
});
