// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2281: a lever of the Clockwork City keeps its door's way in the door's `state` (1 open, 0 shut) and shows it by playing
// a group. After a new login the door is drawn shut; the 1 that came back made the first pull play the shutting. It came back only for who
// had clicked on the door itself in the six seconds before the pull: the doors' script (LocalState) is the world's, with script classes on as
// well, and a page files its own scripts' objects and what was clicked on (the control run of s2234, 24 December: the levers alone file no door).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';
import { frame, newWorld, parse, type World } from './scriptplay';
import { TestClient } from './helpers';
import { groupWorld, contentRef, settle, GROUP_CELL } from './partygroup';

const toggles = (sq as unknown as { groupToggles: (t: string) => { own: object; others: object } }).groupToggles;
const LEVER = `begin lever\nshort state\t\t; mine\nshort move\nif ( OnActivate == 1 )\nset move to 1\nendif\nif  ( move == 1 )\nif ( state == 0 )\nplaygroup "idle2"\nset state to 1\nelse\nplaygroup "idle3"\nset state to 0\nendif
if (  "a_door".state == 0 )\n"a_door"->playgroup "idle2"\nset  "a_door".state to 1\nelse\t\n"a_door"->playgroup "idle3"\nset  "a_door".state to 0\nendif\nset move to 0\nendif\nend`;

test('finding 2281: a number that goes both ways beside a group is the pose\'s; one that lasts is the character\'s', () => {
  assert.deepEqual(toggles(LEVER), { own: { state: [1], move: [1] }, others: { a_door: { state: [1] } } });
  const none = { own: {}, others: {} };
  for (const l of ['Journal TR_SothaSil 50', 'player->additem gold_001 5', 'set AGlobal to 1', '"wall"->disable', 'set state to state + 1']) assert.deepEqual(toggles(LEVER.replace('set move to 0', `set move to 0\n${l}`)), none, l);
  assert.deepEqual(toggles('begin oil\nshort state\nif ( OnActivate == 1 )\nif ( state == 0 )\n"bridge"->playgroup "death1"\nset state to 1\nelse\nplaysound "LockedDoor"\nendif\nendif\nend'), none, 'the oil bridge stays down (1450)');
});

const MW = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Tribunal.esm'))), skip = MW ? false : 'no retail masters';
const LEVERS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11].map((n) => `sothalever${n}`);
type Menu = Record<string, Record<string, Record<string, unknown>>>;
type Vars = Record<string, Record<string, number>>;
interface Files { scripts: Map<string, string>; placed: Map<string, { id: string; cell: string }>; attached: Map<string, string[]>; menu: Menu }
let read: Files | undefined;
function masters(): Files {
  if (read) return read;
  const has = readdirSync(MW!), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => has.find((h) => h.toLowerCase() === n.toLowerCase())).filter((x): x is string => !!x).map((f) => join(MW!, f));
  const db = (sq.load as unknown as (f: string[]) => Omit<Files, 'menu'>)(files);
  return read = { ...db, menu: (sq.menuLocalRefs as unknown as (p: unknown, s: unknown, a: unknown) => Menu)(db.placed, db.scripts, db.attached) };
}
const REFS = ['lever1', 'lever3', 'lever6', 'door1', 'door3', 'door6'] as const;
type Name = typeof REFS[number]; type Lever = 'lever1' | 'lever3' | 'lever6';
const idOf = (n: Name): string => n.startsWith('door') ? `act_sotha_pre_${n}` : `act_sotha_${n}a`;
const index = (n: Name): number => 30 + REFS.indexOf(n), key = (n: Name, k: number): string => `c:${index(n)}:${k}`;
const cellOf = (n: Name): string => [...masters().placed.values()].find((p) => p.id === idOf(n))!.cell;

/** The first two halls on a real server: lever 1 and 3 with their doors, and lever 6 with its door in the next hall. `poses`: with the table of this finding. */
async function city(t: TestContext, o: { classes: boolean; poses: boolean }, dataDir?: string) {
  const { scripts, placed, menu } = masters(), local: Record<string, Record<string, string>> = {}, poses: Menu = {};
  for (const n of REFS) {
    const [ref, p] = [...placed].find(([, x]) => x.id === idOf(n))!;
    if (!n.startsWith('door')) (local[p.cell] ??= {})[key(n, 0)] = `sotha${n}`;
    if (o.poses) (poses[p.cell] ??= {})[key(n, 0)] = menu[p.cell]?.[ref] ?? {};
  }
  const w = await groupWorld(t, { sharing: { scriptClasses: o.classes }, rules: { respawnDelaySeconds: 0 } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } }, {
    'script-classes.json': Object.fromEntries(['sothalever1', 'sothalever3', 'sothalever6', 'localstate'].map((id) => [id, { run: id === 'localstate' ? 'world' : 'client', analysis: { onActivate: id !== 'localstate' } }])),
    'client-local-refs.json': local, 'menu-locals.json': poses, 'member-reads.json': { [cellOf('door6')]: { [key('door6', 0)]: ['state'] } } }, dataDir);
  /** A page that has just loaded: every door drawn shut, and what the server says of them. `touched`: the player has clicked on that door itself just before. */
  const page = (c: TestClient) => {
    const own: Record<string, Map<string, number>> = { lever1: new Map(), lever3: new Map(), lever6: new Map() }, open: Record<string, boolean> = {}, world: World = newWorld();
    const told = (vars: Vars | undefined): void => {
      for (const n of REFS) for (const [k, v] of Object.entries(vars?.[key(n, 1)] ?? {})) if (n.startsWith('door')) world.inputs.set(`act_sotha_pre_${n}.${k.toLowerCase()}`, v); else own[n]!.set(k.toLowerCase(), v);
    };
    const view = c.inbox.events.filter((e) => e.name === 'PhaseView' && (e.value as { full?: boolean }).full === true).at(-1)?.value as { members?: Record<string, Vars> } | undefined;
    for (const vars of Object.values(view?.members ?? {})) told(vars);
    let here = '';
    const pull = async (l: Lever, touched = false): Promise<boolean> => {
      const door = l.replace('lever', 'door') as Name, cell = cellOf(l);
      if (here !== cell) {
        c.inbox.events.length = 0;
        c.sendCellChange(cell, 0, 0, 0);
        told(((await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cell)).value as { memberVars?: Vars }).memberVars);
        here = cell;
      }
      const script = parse(`sotha${l}`, scripts.get(`sotha${l}`)!);
      world.log.length = 0; world.events.add('onactivate'); frame(script, own[l]!, world); frame(script, own[l]!, world);
      for (const line of world.log) { const g = /pre_door\d"?\s*->\s*playgroup,?\s*"?(idle[23])/i.exec(line)?.[1]; if (g) open[door] = g.toLowerCase() === 'idle2'; }
      // What was clicked is filed with script classes on or off (quests.lua onActivate); the door only when it was clicked on itself.
      for (const [k, v] of own[l]!) c.sendEvent('MemberVarUpdate', { ref: contentRef(index(l)), cellKey: cell, name: k, value: v });
      if (touched) c.sendEvent('MemberVarUpdate', { ref: contentRef(index(door)), cellKey: cell, name: 'state', value: world.inputs.get(`act_sotha_pre_${door}.state`)! });
      await settle();
      return open[door] === true;
    };
    return { pull, open };
  };
  const back = async (name = 'Avis'): Promise<TestClient> => {
    const c = await TestClient.connect(w.server.port);
    t.after(() => c.close());
    await c.joinExisting(name);
    c.sendEvent('ChargenComplete', {});
    await settle();
    return c;
  };
  return { w, page, back, gone: async (c: TestClient): Promise<void> => { c.close(); await settle(400); } };
}

test('finding 2281 on the retail masters: the levers of the Clockwork City and their doors, and nothing else', { skip }, () => {
  const { scripts, placed, menu } = masters();
  const found = [...scripts].filter(([, x]) => { const r = toggles(x); return Object.keys(r.own).length + Object.keys(r.others).length > 0; }).map(([id]) => id).sort();
  assert.deepEqual(found, [...LEVERS, 'sotha_machine2'].sort());
  const doors = [...placed].filter(([, p]) => /^act_sotha_(?:pre_)?door\d+$/.test(p.id) || p.id === 'act_sotha_mach_door2');
  assert.equal(doors.length, 11);
  for (const [ref, p] of doors) assert.deepEqual(menu[p.cell]?.[ref], { state: [1] }, p.id);
  // What the story asks for stays filed: the oil lever, the first machine, the body in the last dome, the weather machine's levers.
  for (const id of ['act_sotha_lever_bridge', 'act_sotha_oilbridge', 'act_sotha_monster1', 'act_sotha_mach_door1', 'in_sotha_sil00', 'act_dwe_lever_a', 'act_dwe_lever_b', 'act_dwe_lever_c', 'act_dwe_weather00']) {
    const at = [...placed].filter(([, p]) => p.id === id);
    assert.ok(at.length > 0, id);
    for (const [ref, p] of at) assert.equal(menu[p.cell]?.[ref], undefined, id);
  }
});

type Pull = { pull(l: Lever, touched?: boolean): Promise<boolean> };
const both = [true, true];
/** Through the two halls: the levers alone, or with a click on the shut door 6 before its lever. */
const PLAIN = async (p: Pull): Promise<boolean[]> => [await p.pull('lever1'), await p.pull('lever6')];
const WAY = async (p: Pull): Promise<boolean[]> => [await p.pull('lever1'), await p.pull('lever6', true)];

test("finding 2281 on the retail masters: the levers' scripts are the character's, the doors' is the world's: no page files a door by its lever", { skip }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const classes = (sq as unknown as { scan: (f: string[]) => { scriptClasses: { scripts?: Record<string, { run: string }> } & Record<string, unknown> } }).scan(defaultContentList(MW!)).scriptClasses;
  const run = (id: string): string | undefined => ((classes.scripts ?? classes) as Record<string, { run: string }>)[id]?.run;
  for (const l of LEVERS) assert.equal(run(l), 'client', l);
  assert.equal(run('localstate'), 'world');
  assert.ok([...masters().attached].some(([sid, objs]) => sid === 'localstate' && objs.includes(idOf('door6')) && objs.includes(idOf('door1'))));
});

test('finding 2281: door 6 clicked on and opened, dead further in, awake at the arrival spot, the page loaded anew: the first door opens', { skip }, async (t) => {
  const { w, page, back, gone } = await city(t, { classes: true, poses: true }), a = await w.join('Avis'), p = page(a.c);
  assert.deepEqual([await p.pull('lever3'), await p.pull('lever3'), await p.pull('lever3', true)], [true, false, true], 'open, shut, open');
  assert.deepEqual(await WAY(p), both);
  w.server.playerStore.update(a.charId, (d) => { d.journal = { ...d.journal, tr_sothasil: 20 }; });
  a.c.sendCellChange('sotha sil, dome of udok', 0, 0, 0);
  await settle();
  w.peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.id, hp: { c: 0, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }] });
  await settle();
  a.c.sendEvent('PlayerDeath', {});
  const up = (await a.c.waitEvent('PlayerResurrect')).value as { cellKey?: string };
  assert.equal(up.cellKey?.toLowerCase(), cellOf('door1'), 'awake before the first door');
  await gone(a.c);
  let c = await back(), q = page(c);
  assert.deepEqual(await WAY(q), both, 'the page loaded anew');
  assert.equal(await q.pull('lever3'), true, 'and another door at the first pull');
  await gone(c);
  c = await back(); q = page(c);
  assert.deepEqual(await WAY(q), both, 'and once more');
});

test('finding 2281: the same after a restart of the server, and for somebody who has the numbers filed from before', { skip }, async (t) => {
  let r = await city(t, { classes: true, poses: false });
  const a = await r.w.join('Avis');
  assert.deepEqual(await WAY(r.page(a.c)), both);
  await r.gone(a.c);
  let c = await r.back();
  const p = r.page(c);
  assert.deepEqual([await p.pull('lever1'), await p.pull('lever1'), await p.pull('lever1')], [false, false, false], 'without the table: shut for good');
  assert.equal(r.w.server.playerStore.getCached(a.charId)?.memberVars?.[cellOf('door6')]?.[key('door6', 1)]?.['state'], 1, 'the old number is on record');
  await r.gone(c);
  await r.w.stop();
  r = await city(t, { classes: true, poses: true }, r.w.dataDir);
  c = await r.back();
  assert.deepEqual(await WAY(r.page(c)), both, 'out again');
  await r.gone(c);
  await r.w.stop();
  r = await city(t, { classes: true, poses: true }, r.w.dataDir);
  assert.deepEqual(await WAY(r.page(await r.back())), both, 'and after one more restart');
});

test('finding 2281: two friends: each one\'s doors are their own, on both pages', { skip }, async (t) => {
  const { w, page, back, gone } = await city(t, { classes: true, poses: true }), a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  const p = page(a.c), q = page(b.c);
  assert.deepEqual([await WAY(p), await WAY(q)], [both, both]);
  assert.equal(await q.pull('lever1'), false, 'shut by hand behind door 6, as in the original');
  assert.deepEqual([p.open['door1'], q.open['door1']], [true, false], 'shut on their own page only');
  await gone(b.c);
  a.c.inbox.events.length = 0;
  const c = await back('Brannoc'), r = page(c);
  assert.deepEqual(await WAY(r), both, 'the one who came back opens it');
  assert.equal(await r.pull('lever3'), true);
  await settle(300);
  const said = a.c.inbox.events.filter((e) => e.name === 'MemberVarUpdate' || e.name === 'WorldCellState');
  assert.deepEqual(said.map((e) => e.name), [], 'and nobody else hears of a door or a lever');
  assert.equal(await p.pull('lever3'), true, 'the one who stayed: their third door is still their own');
});

test('finding 2281, script classes on or off: the levers alone never did any harm, with the table or without; door 6 clicked on and then opened did', { skip }, async (t) => {
  for (const classes of [true, false]) {
    const seen: Record<string, unknown> = {};
    for (const poses of [false, true]) {
      const { w, page, back, gone } = await city(t, { classes, poses }), a = await w.join('Avis'), p = page(a.c);
      const names = a.c.inbox.events.filter((e) => e.name === 'OwnScripts').flatMap((e) => Object.values((e.value as { ids?: Record<string, string> }).ids ?? {}));
      assert.deepEqual(names.filter((n) => /^sothalever|^localstate/.test(n)), [], 'the server names none of them');
      const first = [...await PLAIN(p), await p.pull('lever3')];
      await gone(a.c);
      let c = await back(), q = page(c);
      const next = [...await PLAIN(q), await q.pull('lever3'), await q.pull('lever6'), await q.pull('lever6', true)]; // the last: door 6 clicked on, then its lever
      await gone(c);
      c = await back(); q = page(c);
      seen[String(poses)] = { first, next, third: [await q.pull('lever1'), await q.pull('lever1')] };
    }
    const usual = { first: [true, true, true], next: [true, true, true, false, true] };
    assert.deepEqual(seen, { false: { ...usual, third: [false, false] }, true: { ...usual, third: [true, true] } }, `script classes ${classes ? 'on' : 'off'}`);
  }
});

test('finding 2281: the fabricant machine lets everybody through after a new login, whatever it was doing', { skip }, () => {
  const { scripts } = masters(), one = parse('sotha_machine1', scripts.get('sotha_machine1')!), two = parse('sotha_machine2', scripts.get('sotha_machine2')!);
  const D1 = 'act_sotha_mach_door1.state', D2 = 'act_sotha_mach_door2.state';
  let n = 0;
  for (const make of [0, 10, 20, 30]) for (const d1 of [0, 1]) for (const s1 of [0, 1]) for (const timer of [0, 14]) {
    const w = newWorld(), a = new Map([['make', make], ['state', s1], ['timer', timer]]), b = new Map<string, number>(); // the second lever starts anew
    w.inputs.set(D1, d1); w.inputs.set(D2, 0);
    const run = (seconds: number, done: () => boolean): boolean => { for (let i = 0; i < seconds / w.dt; i++) { if (done()) return true; frame(one, a, w); frame(two, b, w); } return done(); };
    const pull = (s: typeof one, own: Map<string, number>): void => { w.events.add('onactivate'); frame(s, own, w); frame(s, own, w); };
    const opens = (s: typeof one, own: Map<string, number>, group: RegExp): boolean => {
      for (let i = 0; i < 4; i++) { w.log.length = 0; pull(s, own); if (w.log.some((l) => group.test(l))) return true; run(16, () => false); }
      return false;
    };
    const row = JSON.stringify({ make, d1, s1, timer });
    assert.ok(opens(one, a, /mach_door1"?\s*->\s*playgroup,?\s*"?idle2/i) || run(60, () => w.inputs.get(D1) === 1), `the first door opens: ${row}`);
    assert.ok(run(60, () => w.inputs.get(D1) === 0) || (pull(one, a), w.inputs.get(D1) === 0), `and shuts: ${row}`);
    assert.ok(opens(two, b, /mach_door2"?\s*->\s*playgroup,?\s*"?idle2/i), `the second opens: ${row}`);
    n++;
  }
  assert.equal(n, 32);
});
