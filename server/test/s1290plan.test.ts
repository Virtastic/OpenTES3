// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1064: s1290 walks the whole vanilla tutorial for four new players at once with no seams: every
// walk follows the cell's own pathgrid, every door and object is used where it stands, and every
// check leans on one of the tutorial's scripts. A wrong coordinate, an edge the pathgrid does not
// have or a script line that is not there makes a harness run fail after an hour of baking. This
// pins, without a browser: the scenario's shape (four players, the stagger, the class ways, the
// background tab, the return to the captain) and its JOURNEY.md row, and on the retail masters
// (skipped without them) its refs and door arrivals, its routes as pathgrid edges, the hall door's
// lock, the barrel's ring, the player's clothes, the captain's two INFOs and the script lines the
// steps wait on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { MW, code, holdersOf, infoOf, journeyRow, journeyText, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1290');
const skip = skipWithout(FILE);
type Pt = [number, number, number];
type Scen = {
  REC: Record<string, string>; AT: Record<string, Pt>; ARRIVE: Record<string, Pt>; ROUTES: Record<string, { cell: string; pts: Pt[] }>;
  UNDER_HATCH: Pt; DOCK_REFS: Record<string, number>; CHARGEN_NPCS: number[]; INFO: Record<string, string>; CLOTHES: string[];
  RING: string; PACKAGE: string; DIRECTIONS: string; WHO: { label: string; way: string }[]; STEPS: { id: string; windows: string[] }[];
  SHIP: string; OFFICE: string; SEYDA: string;
};

test('s1290: four new players, staggered, both class ways, a background tab, the return to the captain; documented', { skip }, async () => {
  // The code without its comments, matched with small failures (never the whole file in a diff).
  const s = readFileSync(FILE!, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const has = (re: RegExp, what: string) => assert.ok(re.test(s), what);
  const m = await scenarioExports(FILE!) as unknown as Scen;
  has(/export const managedPeer = true/, 'the managed sim peer');
  assert.equal(m.WHO.length, 4);
  assert.deepEqual(m.WHO.map((w) => w.way), ['pick', 'questions', 'pick', 'questions'], 'the class is made both ways, alternately');
  assert.deepEqual(m.STEPS.map((x) => x.id), ['ship', 'dock', 'office-door', 'socucius', 'papers', 'hall', 'ring', 'captain-door', 'sellus', 'exit']);
  has(/start\(s1\); start\(s2\);\s+if \(s1\) await reached\(s1, 'socucius'\);\s+start\(await boot\(2\)\);\s+if \(s1\) await reached\(s1, 'exit'\);\s+start\(await boot\(3\)\);/, 'the stagger: 1 and 2, then 3 at Socucius, 4 at the exit door');
  has(/backgroundOnDock: s\.idx === 1/, 'player 2 goes to a background tab on the dock');
  has(/afterExit: s\.idx === 0 \? \(p\) => revisit\(ctx, p, players\)/, 'player 1 returns to the captain after creation');
  has(/newGame: true/, 'fresh slots');
  assert.ok(!/door:enter|gvar:chargenstate|ui:Chargen/i.test(s), 'no seam on the tutorial path in the code: no door:enter, no chargenstate written, no creation window opened by name');
  srcMatch(journeyText(), journeyRow('s1290'), 'JOURNEY.md has the s1290 row');
  // OT3-1437 (sweep of 2cdbf4ea): a block-scoped `gold` shadowed gold() and threw at the captain for
  // every player; the walk to Socucius could never come within 85 u (his script takes the controls
  // at 100); the sidesteps alternated A, D, A and cancelled out, so the escort at his post blocked
  // the middle deck for every player.
  assert.ok(!/(?:const|let)\s*\[[^\]]*\bgold\b[^\]]*\]\s*=|^[ \t]+(?:const|let)\s+gold\b/m.test(s), 'nothing in a block declares a `gold` that shadows gold()');
  has(/walkLeg\(ctx, s, AT\.socucius, \d+, 'Socucius', \{ done: socuciusStarted \}\)/, "the walk to Socucius ends when his script leaves state 0");
  has(/vars\?\.state \?\? 0\) !== 0/, "socuciusStarted reads CharGenClassNPC's state");
  has(/keyHold\(unstick % 2 \? KEY_A : KEY_D, \d+ \* unstick\)/, 'each sidestep is longer than the last, so they do not cancel out');
  assert.ok(!/await gold\(s\);\s*\n\s*if \(p\.gold0/.test(s), "the end check reads the gold of the player it checks (p), not an undefined s");
  has(/st\(p\.c, 'chargenDone'\), ''\)\) === '1'\) continue;/, 'the privacy check skips a player whose creation is over');
});

/** PGRD points (exterior points in world coordinates) and edges, and one interior door's lock. */
async function pathgrids(): Promise<{ grids: Map<string, { pts: Pt[]; edges: Set<string> }>; locks: Map<string, number> }> {
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const grids = new Map<string, { pts: Pt[]; edges: Set<string> }>();
  const locks = new Map<string, number>();
  for (const rec of readRecords(`${MW}/Morrowind.esm`)) {
    if (rec.type === 'PGRD') {
      const d = sub(rec, 'DATA')!;
      const name = zstr(sub(rec, 'NAME')).toLowerCase();
      const gx = d.readInt32LE(0), gy = d.readInt32LE(4);
      const key = (gx !== 0 || gy !== 0) ? `${gx},${gy}` : name;
      const P = sub(rec, 'PGRP'), C = sub(rec, 'PGRC');
      if (!P || !C) continue;
      const ox = key === name ? 0 : gx * 8192, oy = key === name ? 0 : gy * 8192;
      const pts: Pt[] = [], counts: number[] = [];
      for (let o = 0; o + 16 <= P.length; o += 16) { pts.push([P.readInt32LE(o) + ox, P.readInt32LE(o + 4) + oy, P.readInt32LE(o + 8)]); counts.push(P.readUInt8(o + 13)); }
      const edges = new Set<string>();
      let ci = 0;
      counts.forEach((n, i) => { for (let k = 0; k < n; k++) { const j = C.readUInt32LE(4 * ci++); edges.add(`${i}-${j}`); edges.add(`${j}-${i}`); } });
      grids.set(key, { pts, edges });
    }
    if (rec.type === 'CELL' && /census and excise office$/i.test(zstr(sub(rec, 'NAME')))) {
      let id = '';
      for (const [k, v] of rec.subs) {
        if (k === 'FRMR') id = '';
        else if (k === 'NAME') id = zstr(v).toLowerCase();
        else if (k === 'FLTV' && id) locks.set(id, v.readInt32LE(0));
      }
    }
  }
  return { grids, locks };
}
const near = (p: number[], q: number[], tol = 2) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!) <= tol;

test('s1290 on the retail masters: refs, arrivals, routes, locks, items, INFOs and the scripts agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, items } = await retail();
  const m = await scenarioExports(FILE!) as unknown as Scen;
  // Where each ref stands, in the cell the scenario walks it in.
  const cellOfRef: Record<string, string> = { hatch: m.SHIP, dockGuard: m.SEYDA, customs: m.SEYDA, socucius: m.OFFICE, papers: m.OFFICE, doorGuard: m.OFFICE, hall: m.OFFICE,
    doorExit: m.OFFICE, barrel: m.SEYDA, captainDoor: m.SEYDA, captain: m.OFFICE, exitDoor: m.OFFICE, journalDoor: m.SEYDA };
  for (const [k, at] of Object.entries(m.AT)) {
    const rec = m.REC[k]!;
    const placed = [...db.placed.values()].filter((p) => p.id === rec && p.cell === cellOfRef[k]!.toLowerCase());
    assert.equal(placed.length, 1, `${k} ("${rec}") is placed once in ${cellOfRef[k]}`);
    assert.ok(near(placed[0]!.pos!, at), `${k}: the scenario's ${JSON.stringify(at)} vs the file's ${JSON.stringify(placed[0]!.pos!.map(Math.round))}`);
  }
  // Where each load door puts the player.
  for (const [k, to] of Object.entries(m.ARRIVE)) {
    const d = doors.filter((x) => x.id === m.REC[k]);
    assert.equal(d.length, 1, `${k} is one load door`);
    assert.ok(near(d[0]!.arrive, to), `${k} arrives at ${JSON.stringify(d[0]!.arrive)}, the scenario says ${JSON.stringify(to)}`);
  }
  // The routes: pathgrid points of their cell, each leg one of its edges.
  const { grids, locks } = await pathgrids();
  for (const [name, r] of Object.entries(m.ROUTES)) {
    const g = grids.get(r.cell.toLowerCase());
    assert.ok(g, `${name}: ${r.cell} has a pathgrid`);
    const idx = r.pts.map((p) => g!.pts.findIndex((q) => near(q, p, 0.5)));
    assert.ok(idx.every((i) => i >= 0), `${name}: every point is a pathgrid point (${JSON.stringify(idx)})`);
    for (let i = 1; i < idx.length; i++) assert.ok(g!.edges.has(`${idx[i - 1]}-${idx[i]}`), `${name}: ${JSON.stringify(r.pts[i - 1])} -> ${JSON.stringify(r.pts[i])} is a pathgrid edge`);
  }
  const ship = grids.get(m.SHIP.toLowerCase())!;
  const last = m.ROUTES.ship!.pts.at(-1)!;
  assert.ok(Math.hypot(m.UNDER_HATCH[0] - last[0], m.UNDER_HATCH[1] - last[1]) < 130 && m.UNDER_HATCH[2] === last[2], 'under the hatch is a short step on the deck from the route\'s end');
  assert.ok(ship.pts.length > 0);
  // The routes' ends lead where the steps go: the dock route ends at the guard's AITravel point.
  assert.ok(Math.hypot(m.ROUTES.dock!.pts.at(-1)![0] - -8914, m.ROUTES.dock!.pts.at(-1)![1] - -73093) < 160, 'the dock route ends by the guard\'s spot at the gangway');
  assert.ok(m.ARRIVE.hatch![0] && Math.hypot(m.ROUTES.dock!.pts[0]![0] - m.ARRIVE.hatch![0], m.ROUTES.dock!.pts[0]![1] - m.ARRIVE.hatch![1]) < 160, 'the dock route starts by the hatch\'s arrival');
  // The hall door is locked until the door guard opens it.
  assert.equal(locks.get(m.REC.hall!), 100, 'the hall door is locked (100)');
  // The dock refs Socucius disables, by FRMR in -2,-9; the two with local scripts.
  for (const [rec, num] of Object.entries(m.DOCK_REFS)) assert.equal(db.placed.get(`c:${num}:0`)?.id, rec, `c:${num} is "${rec}"`);
  for (const num of m.CHARGEN_NPCS) assert.ok(scriptOn(db, db.placed.get(`c:${num}:0`)!.id).name, `c:${num} carries a local script`);
  // Items: the barrel's ring, the player's clothes.
  assert.deepEqual(holdersOf(items, m.RING), [m.REC.barrel], 'Fargoth\'s ring is the barrel\'s alone');
  for (const id of m.CLOTHES) assert.ok(items.get('player')!.items.includes(id), `the player starts with ${id}`);
  // The captain: the papers greeting and "duties".
  const greet = infoOf(db, 'greeting 1', m.INFO.papersGreeting!)!;
  assert.equal(greet.actor, m.REC.captain);
  srcMatch(greet.result, /removeitem "chargen statssheet", 1/i);
  assert.ok(greet.conds.some((c) => c.name === m.REC.papers && c.cmp === '3' && c.value === 1), 'for a character carrying the papers');
  const duties = infoOf(db, 'duties', m.INFO.duties!)!;
  assert.equal(duties.actor, m.REC.captain);
  for (const re of [/Journal, "A1_1_FindSpymaster", 1/i, /AddItem, "bk_A1_1_DirectionsCaiusCosades", 1/i, /AddItem,\s+"bk_a1_1_caiuspackage", 1/i, /Additem, "Gold_001", 87/i]) srcMatch(duties.result, re);
  // The script lines the steps wait on.
  const lines: [string, RegExp][] = [
    [m.REC.escort!, /MessageBox "\^ActionForward and \^ActionBack move forward and back/],
    [m.REC.hatch!, /MessageBox "Look up at the hatch/],
    [m.REC.dockGuard!, /GetDistance, Player < 108[\s\S]*Enableracemenu/i],
    [m.REC.socucius!, /"CharGen Boat"->Disable[\s\S]*"CharGen Dock Guard"->disable[\s\S]*"CharGen_plank"->disable[\s\S]*GetDistance, Player < 100[\s\S]*EnableClassMenu[\s\S]*EnableBirthMenu[\s\S]*EnableStatReviewMenu[\s\S]*Read your papers/i],
    [m.REC.papers!, /You now have an Inventory Menu[\s\S]*Like all menus/],
    [m.REC.doorGuard!, /GetDistance, Player < 180 \)\s+if \( player->GetItemCount, "CharGen StatsSheet" >= 1 \)[\s\S]*"CharGen Door Hall"->Unlock/i],
    [m.REC.captainDoor!, /GetItemCount, "ring_keley" < 1 \)\s+MessageBox "Check the barrel/i],
    [m.REC.exitDoor!, /GetItemCount, "bk_a1_1_caiuspackage" < 1 \)\s+MessageBox "Make sure you ask Sellus Gravius[\s\S]*set CharGenState to -1/i],
    [m.REC.captain!, /talk to the Captain/],
  ];
  for (const [rec, re] of lines) srcMatch(code(scriptOn(db, rec).text), re, `"${rec}"'s script (${scriptOn(db, rec).name})`);
});
