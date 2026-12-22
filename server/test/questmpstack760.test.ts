// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 FINDING 760: SEVERAL QUEST EFFECTS ON ONE NPC. Retail gives Varus Vatinius a sword and THEN
// puts them in the arena, brings Falura Llervu in and THEN dresses them, hides Edwinna Elbert and shows
// them again. A character held one fact per ref, so the later effect threw the earlier one away (or
// was refused for it), and after a relog the NPC stood without what the quest had done to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyViewerFacts, overlayOf, validFact, type CellFacts, type Fact } from '../src/phase/facts';
import { arrivalsOf } from '../src/phase/relocate';
import { PhaseCapture, type CaptureEvent } from '../src/phase/capture';
import { itemsOf, layer, put, stack, without } from '../src/phase/layers';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const HOME = 'home', AWAY = 'away', REF = 'c:1:1';

// ---- one ref, 3-6 characters, a party among them: each sees what the game alone would show them ----
/** The ref in a game of one's own. */
interface Solo { on: boolean; dead: boolean; cell: string; x?: number; items: Record<string, number>; lock?: number }
type Op = { kind: CaptureEvent['kind']; args: CaptureEvent['args'] };
const OPS: Op[] = [
  { kind: 'enable', args: {} }, { kind: 'disable', args: {} },
  { kind: 'move', args: { x: 1, y: 0, z: 0, destCellKey: HOME } }, { kind: 'move', args: { x: 2, y: 0, z: 0, destCellKey: AWAY } },
  { kind: 'move', args: { x: 3, y: 0, z: 0, destCellKey: AWAY } },
  { kind: 'additem', args: { item: 'sword', count: 1 } }, { kind: 'removeitem', args: { item: 'sword', count: 1 } },
  { kind: 'additem', args: { item: 'mail', count: 2 } },
  { kind: 'lock', args: { level: 40 } }, { kind: 'unlock', args: {} },
];
const KILL: Op = { kind: 'kill', args: {} };
function play(s: Solo, op: Op): void {
  if (s.dead) return;
  if (op.kind === 'enable') s.on = true;
  else if (op.kind === 'disable') s.on = false;
  else if (op.kind === 'move') { s.cell = op.args.destCellKey!; s.x = op.args.x!; }
  else if (op.kind === 'additem' || op.kind === 'removeitem') {
    const n = (s.items[op.args.item!] ?? 0) + (op.kind === 'additem' ? 1 : -1) * op.args.count!;
    if (n === 0) delete s.items[op.args.item!]; else s.items[op.args.item!] = n;
  } else if (op.kind === 'lock') s.lock = op.args.level!;
  else if (op.kind === 'unlock') s.lock = 0;
  else if (op.kind === 'kill') s.dead = true;
}
/** What a client of this character is told about the ref, in both cells. */
function screen(baseOn: boolean, facts: CellFacts | undefined): Solo {
  const body = (): Body => ({ enabled: [], disabled: [], deaths: [], moved: {}, locks: {}, containers: {}, doors: {} });
  const home = body(), away = body();
  if (!baseOn) home['disabled'] = [REF];
  applyViewerFacts(HOME, home, facts);
  applyViewerFacts(AWAY, away, undefined, arrivalsOf(facts ? { [HOME]: facts } : undefined).get(AWAY));
  const foreign = (away['foreign'] as Record<string, { x: number }> | undefined)?.[REF];
  const at = foreign ?? (home['moved'] as Record<string, { x: number }>)[REF];
  const on = foreign !== undefined || !(home['disabled'] as string[]).includes(REF);
  const gift = ((foreign ? away : home)['invDeltas'] as Record<string, Record<string, number>> | undefined)?.[REF] ?? {};
  const lock = (home['locks'] as Record<string, { lockLevel?: number }>)[REF];
  return { on, dead: facts?.[REF]?.t === 'dead', cell: foreign ? AWAY : HOME, ...(at ? { x: at.x } : {}), items: gift, ...(lock ? { lock: lock.lockLevel ?? 0 } : {}) };
}
const text = (s: Solo): string => (s.dead ? 'dead' : !s.on ? `hidden with ${JSON.stringify(Object.entries(s.items).sort())}`
  : `${s.cell} x=${s.x ?? '-'} lock=${s.lock ?? '-'} ${JSON.stringify(Object.entries(s.items).sort())}`);

test('finding 760: any order of quest effects on one ref, 3-6 characters at once, leaves each with what their own game would show', () => {
  let seed = 760;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (let run = 0; run < 400; run++) {
    const baseOn = run % 2 === 0;
    const chars = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, 3 + rnd(4));
    const store = new Map<string, CellFacts>();
    const solo = new Map<string, Solo>(chars.map((c) => [c, { on: baseOn, dead: false, cell: HOME, items: {} }]));
    let now = 1;
    const cap = new PhaseCapture({
      isPhaseRef: () => true, now: () => now,
      facts: (c) => store.get(c),
      // A and B are one party, beside each other: what a script does for one it does for the other.
      sharers: (c) => (c === 'A' ? ['A', 'B'] : c === 'B' ? ['B', 'A'] : [c]),
      writeFacts: (cs, _cell, ref, fact) => {
        for (const c of cs) { const f = { ...(store.get(c) ?? {}) }; if (fact) f[ref] = fact; else delete f[ref]; store.set(c, f); }
        return true;
      },
    });
    const log: string[] = [];
    for (let step = 0; step < 14; step++) {
      const op = rnd(40) === 0 ? KILL : OPS[rnd(OPS.length)]!;
      let c = chars[rnd(chars.length)]!;
      // The same gift from two of a party at one moment is one gift, reported twice (capture.ts DOUBLE REPORTING).
      if (c === 'B' && op.args.item) c = 'A';
      now += rnd(2) * 5; // many at the very same moment
      const v = cap.capture({ kind: op.kind, origin: op.kind === 'enable' || op.kind === 'disable' ? 'object' : 'effect', cellKey: HOME, refKey: REF,
        args: op.args, causerCharId: c, fromId: c.charCodeAt(0), system: false, ...(op.kind === 'enable' || op.kind === 'disable' || !baseOn ? { baseOn } : {}) });
      assert.equal(v, 'captured');
      for (const who of c === 'A' || c === 'B' ? ['A', 'B'] : [c]) play(solo.get(who)!, op);
      log.push(`${c}:${op.kind}${op.args.x ?? op.args.item ?? ''}`);
      for (const who of chars) {
        const f = store.get(who);
        if (f?.[REF]) assert.ok(validFact(f[REF]), `a fact that loads again: ${JSON.stringify(f[REF])}`);
        const has = screen(baseOn, f), want = solo.get(who)!;
        // A hidden ref's gift is told in its home cell or not at all; its fact holds it.
        if (!want.on || !has.on) has.items = itemsOf(f?.[REF]) ?? {};
        assert.equal(text(has), text(want), `run ${run}, ${who}'s world, base ${baseOn ? 'shown' : 'hidden'}, after ${log.join(' ')}`);
      }
    }
  }
});

test('finding 760: the layers of one ref', () => {
  const gift: Fact = { t: 'invDelta', items: { sword: 1 } };
  const f = put(put(put(gift, { t: 'forked', id: 'f' }), { t: 'enabled' }), { t: 'moved', cell: HOME, pos: [1, 2, 3], rot: [0, 0, 0] });
  assert.equal(f.t, 'forked', 'the outermost says how it stands');
  assert.deepEqual([layer(f, 'enabled')?.t, layer(f, 'moved')?.cell, layer(f, 'invDelta')?.items], ['enabled', HOME, { sword: 1 }]);
  assert.deepEqual(without(f, 'forked', 'moved', 'enabled'), gift);
  assert.deepEqual(put(f, { t: 'dead' }), { t: 'dead' }, 'death ends the rest');
  assert.equal(stack([]), undefined);
  assert.deepEqual(overlayOf({ [REF]: f }, HOME), { enabled: [REF], forked: ['f'] }, 'the peer is told both');
  assert.equal(validFact({ t: 'dead', under: gift }), false);
  assert.equal(validFact({ t: 'invDelta', items: {}, under: { t: 'enabled' } }), false, 'only in their order');
  assert.equal(validFact({ t: 'enabled', under: { t: 'moved' } }), false);
});

// ---- the real server ----
const D = 'Vivec, Arena Pit';
type Step = ['give', string] | ['move', string, number] | ['on'] | ['off'] | ['lock', number];
interface Seen { on?: true; off?: true; moved?: number; foreign?: number; gift?: Record<string, number>; lock?: { lockLevel?: number } }
const CASES: { name: string; hidden?: boolean; steps: Step[]; home: Seen; dest: Seen }[] = [
  { name: 'a gift, then moved to the arena (Varus Vatinius)', steps: [['give', 'chrysamere'], ['move', D, 5]], home: { off: true }, dest: { foreign: 5, gift: { chrysamere: 1 } } },
  { name: 'moved in the cell, then a gift', steps: [['move', CELL, 4300], ['give', 'x_item']], home: { moved: 4300, gift: { x_item: 1 } }, dest: {} },
  { name: 'a gift, then moved in the cell', steps: [['give', 'x_item'], ['move', CELL, 4300]], home: { moved: 4300, gift: { x_item: 1 } }, dest: {} },
  { name: 'brought in, then moved elsewhere (Unel Lloran)', hidden: true, steps: [['on'], ['move', D, 5]], home: { off: true }, dest: { foreign: 5 } },
  { name: 'brought in, then moved in the cell (Falco Galenus)', hidden: true, steps: [['on'], ['move', CELL, 4300]], home: { on: true, moved: 4300 }, dest: {} },
  { name: 'placed while hidden, then brought in', hidden: true, steps: [['move', CELL, 4300], ['on']], home: { on: true, moved: 4300 }, dest: {} },
  { name: 'placed elsewhere while hidden: still hidden', hidden: true, steps: [['move', D, 5]], home: { off: true }, dest: {} },
  { name: 'brought in, then a gift (Falura Llervu)', hidden: true, steps: [['on'], ['give', 'shirt']], home: { on: true, gift: { shirt: 1 } }, dest: {} },
  { name: 'a gift, hidden, shown again (Edwinna Elbert)', steps: [['give', 'x_item'], ['off'], ['on']], home: { gift: { x_item: 1 } }, dest: {} },
  { name: 'moved, hidden, shown again', steps: [['move', CELL, 4300], ['off'], ['on']], home: { moved: 4300 }, dest: {} },
  { name: 'brought in, then locked (a chest)', hidden: true, steps: [['on'], ['lock', 40]], home: { on: true, lock: { lockLevel: 40 } }, dest: {} },
  { name: 'moved to the arena, then a gift there', steps: [['move', D, 5], ['give', 'x_item']], home: { off: true }, dest: { foreign: 5, gift: { x_item: 1 } } },
];

test('wired, finding 760: after a relog the NPC stands as the quest left it, for its character only', async (t) => {
  const at = (i: number) => 100 + i;
  const w = await questWorld(t, Object.fromEntries(CASES.map((_, i) => [at(i), `npc${i}`])));
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  for (const [i, c] of CASES.entries()) if (c.hidden) (doc.enabled ??= {})[K(at(i))] = false; // its own Startup hid it
  const a = await w.join('Avis');
  const other = await w.join('Brannoc');
  const live = other.c.inbox.events.length;
  for (const [i, c] of CASES.entries()) {
    let here = CELL;
    for (const s of c.steps) {
      const ref = R(at(i)), script = `@dialogue:npc${i}`;
      if (s[0] === 'on' || s[0] === 'off') a.c.sendEvent('ObjectEnabled', { ref, cellKey: here, enabled: s[0] === 'on', script });
      else if (s[0] === 'give') a.c.sendEvent('ScriptEffect', { ref, cellKey: here, kind: 'additem', args: { item: s[1], count: 1 }, script });
      else if (s[0] === 'lock') a.c.sendEvent('ScriptEffect', { ref, cellKey: here, kind: 'lock', args: { level: s[1] }, script });
      else { a.c.sendEvent('ScriptEffect', { ref, cellKey: here, kind: 'move', args: { x: s[2], y: 4300, z: 10, rotZ: 0, ...(s[1] === here ? {} : { destCellKey: s[1] }) }, script }); here = s[1]; }
    }
  }
  await settle(400);
  const about = other.c.inbox.events.slice(live).filter((e) => ['ObjectEnabled', 'ObjectMove', 'ObjectLock', 'ObjectRelocate', 'ContainerUpdate'].includes(e.name));
  assert.deepEqual(about.map((e) => e.name), [], 'the stranger beside them is told nothing');
  a.c.close();
  await settle(400);
  const b = await w.join('Avis', true);
  const state = async (cellKey: string) => (await b.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === cellKey)).value as Record<string, never>;
  const home = await state(CELL);
  b.c.sendCellChange(D, 10, 10, 0);
  const dest = await state(D);
  const see = (s: Body, k: string): Seen => {
    const of = <T>(n: string) => (s[n] as Record<string, T> | undefined)?.[k];
    return { ...((s['enabled'] as string[]).includes(k) ? { on: true as const } : {}), ...((s['disabled'] as string[]).includes(k) ? { off: true as const } : {}),
      ...(of<{ x: number }>('moved') ? { moved: of<{ x: number }>('moved')!.x } : {}), ...(of<{ x: number }>('foreign') ? { foreign: of<{ x: number }>('foreign')!.x } : {}),
      ...(of('invDeltas') ? { gift: of<Record<string, number>>('invDeltas')! } : {}), ...(of('locks') ? { lock: of<{ lockLevel?: number }>('locks')! } : {}) };
  };
  for (const [i, c] of CASES.entries()) {
    assert.deepEqual(see(home, K(at(i))), c.home, `${c.name}: at home`);
    assert.deepEqual(see(dest, K(at(i))), c.dest, `${c.name}: in the arena`);
  }
  // What the quest gave the one in the arena is taken from them there, once.
  const varus = R(at(0));
  const take = async (opId: number) => {
    b.c.sendEvent('ContainerOpRequest', { ref: varus, cellKey: D, opId, op: 'take', itemId: 'chrysamere', n: 1 });
    return ((await b.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId)).value as Body)['ok'];
  };
  assert.equal(await take(1), true, 'the sword is on them');
  assert.equal(await take(2), false, 'and is gone once taken');
  assert.deepEqual(w.fact(b, at(0)), { t: 'moved', cell: D, pos: [5, 4300, 10], rot: [0, 0, 0] }, 'they still stand in the arena');
  // Hidden again where they stand: whoever sees that place as this character is told, live.
  const n = evs(b.c, 'ObjectEnabled').length;
  assert.equal(w.server.phaseFacts.set(b.charId, CELL, K(at(0)), { t: 'disabled', under: w.fact(b, at(0))! }), true);
  await b.c.waitUntil(() => evs(b.c, 'ObjectEnabled').length > n, 'the hide');
  assert.deepEqual(evs(b.c, 'ObjectEnabled').slice(n).map((e) => [e['cellKey'], e['enabled']]), [[D, false]]);
});
