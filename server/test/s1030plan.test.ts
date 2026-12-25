// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1030 (wasm-build/mp-scenarios/s1030-item-states-honest-paths.mjs) is the harness proof for the
// item-state fixes that had unit tests only: OT3-965, 968, 969, 972, 973, 974, 975, 991, 992. A
// harness run costs an engine bake, a peer build and minutes of two browsers; this pins, in a
// second, the wiring a run would otherwise discover late:
//   - its plan names every one of the nine tickets, in legs 1-6;
//   - every hook it sends is one player.lua parses, and contstates: (new with it) answers in the
//     form the scenario parses;
//   - every counter and result label, and the log event, it reads are ones the server emits;
//   - its world.db reader reads the rows CellStore writes (a view's stacks with their states);
//   - the retail facts it stands on (skipped without play/mwdata): Kora-Dur's grand gem is placed
//     with a flame atronach's soul and no owner, the scanner lists it in ref-souls.json, Arrille
//     stocks no petty gem and can pay for a mudcrab-filled one, the census barrel stands where
//     A stands, an iron cuirass is at 2000 new;
//   - JOURNEY.md documents it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CellStore } from '../src/persist/cellstore';
import { tmpDataDir } from './helpers';

const ROOT = join(import.meta.dirname, '..', '..');
const SCEN_DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const S1030 = join(SCEN_DIR, 's1030-item-states-honest-paths.mjs');
const skip = existsSync(S1030) ? false : 'wasm-build/ is not part of the server image';
const MW = join(process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
const noData = !existsSync(MW) && 'no play/mwdata';
const TICKETS = ['OT3-965', 'OT3-968', 'OT3-969', 'OT3-972', 'OT3-973', 'OT3-974', 'OT3-975', 'OT3-991', 'OT3-992'];

interface Plan { leg: number; what: string; tickets: string[] }
interface S1030 {
  PLAN: Plan[]; GEM: string; SOUL: string; FORGE: { id: string; soul: string }; CUIRASS: string; WORN: number; CUIRASS_FULL: number;
  ROBE: string; NATURAL_PER_S: number; MERCHANT: string; SHOP: string;
  CONTENT_GEM: { cell: string; ref: string; id: string; soul: string; at: { x: number; y: number; z: number }; via: string; hostile: string };
  BARREL: { id: string; cellKey: string }; STAND: { a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number } };
  managedPeer: boolean; serverRules: string;
  parseStacks: (s: string) => { n: number; condition: number | null; charge: number | null; soul: string | null }[];
  tally: (st: { n?: number; soul?: string | null }[], soul: string) => { filled: number; empty: number; other: number };
  rechargeRefused: (o: { keptDelta: number; recordCharge: unknown; engineCharge: unknown; allowed: number; claim: number }) => string | null;
  netRows: (rows: { key: string; who: string; n: number; st: unknown[] }[], base: { key: string; who: string; n: number }[] | null) => { key: string; who: string; n: number }[];
  rowStacks: (dataDir: string, cellKey: string, id: string) => Promise<{ key: string; who: string; n: number; st: { n?: number; soul?: string | null; condition?: number }[] }[]>;
}
const load = async (): Promise<S1030> => await import(pathToFileURL(S1030).href) as S1030;
const src = () => readFileSync(S1030, 'utf8');
/** player.lua parses the hook `h` (a pattern '^h...', 'itemstate(s?)' for itemstates, or cmd == 'h...'). */
const parses = (pl: string, h: string): boolean => pl.includes(`'^${h}`) || pl.includes(`cmd == '${h}`) || pl.includes(`'^${h.replace(/s$/, '')}(s?)`);
const lua = (f: string) => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f), 'utf8');

test('s1030: the plan covers all nine item-state tickets, legs 1-6 in order', { skip }, async () => {
  const s = await load();
  assert.deepEqual(s.PLAN.map((p) => p.leg), [1, 2, 3, 4, 5, 6]);
  const covered = new Set(s.PLAN.flatMap((p) => p.tickets));
  for (const t of TICKETS) assert.ok(covered.has(t), `no leg of s1030 proves ${t}`);
  for (const t of covered) assert.ok(TICKETS.includes(t), `s1030 names ${t}, not one of its tickets`);
  // Every leg the plan names is played and logged as proven.
  const body = src();
  for (const p of s.PLAN) assert.ok(new RegExp(`ctx\\.log\\([\`']ok ${p.leg}[ :(]`).test(body), `leg ${p.leg} logs no "ok ${p.leg}" line`);
  assert.equal(s.managedPeer, true);
  srcMatch(s.serverRules, /\[metrics\][\s\S]*enabled = true/, 's1030 reads counters: the metrics must be on');
});

test('s1030: stacks parse as itemstates:/contstates: print them, and tally counts units by soul', { skip }, async () => {
  const { parseStacks, tally } = await load();
  assert.deepEqual(parseStacks('none'), []);
  assert.deepEqual(parseStacks('no-holder'), []);
  const st = parseStacks('1xnil/nil/Mudcrab;2xnil/nil/nil;1x100.0/nil/nil;1xnil/40.0/nil');
  assert.deepEqual(st.map((x) => [x.n, x.condition, x.charge, x.soul]), [[1, null, null, 'mudcrab'], [2, null, null, null], [1, 100, null, null], [1, null, 40, null]]);
  assert.deepEqual(tally(st, 'mudcrab'), { filled: 1, empty: 4, other: 0 });
  assert.deepEqual(tally([{ n: 2, soul: 'scamp' }, { soul: 'mudcrab' }], 'mudcrab'), { filled: 1, empty: 0, other: 2 }, 'a stored stack without n is one unit');
});

test('s1030: every hook it sends is one player.lua parses; contstates: answers in the form it reads', { skip }, () => {
  const body = src();
  const pl = lua('player.lua'), gl = lua('global.lua');
  const sent = new Set<string>();
  for (const m of body.matchAll(/\.cmd\(`([a-z]+)(:|`)/g)) sent.add(m[1]!);
  for (const m of body.matchAll(/\.cmd\('([a-z:]+?)(:|')/g)) sent.add(m[1]!);
  assert.ok(sent.size >= 12, `only ${sent.size} hook names read from s1030: the scan is broken (${[...sent].join(',')})`);
  for (const h of sent) {
    const parsed = parses(pl, h);
    assert.ok(parsed, `s1030 sends ${h}: and player.lua parses no such command`);
  }
  // Sent through a helper's argument (give(), scriptMove()): named in the text, parsed by player.lua.
  for (const h of ['contstates', 'itemstates', 'chest', 'chesttake', 'takeref', 'setcond', 'setcharge', 'setsoul', 'givecond', 'givecharge', 'drop', 'takenet', 'snapto', 'door']) {
    assert.ok(sent.has(h) || body.includes(`\`${h}:`), `s1030 no longer sends ${h}:`);
    assert.ok(parses(pl, h), `player.lua parses no ${h}: command`);
  }
  assert.ok(body.includes('await scriptMove(ctx, b, MERCHANT,') && pl.includes("cmd:match('^mwscript:([^:]+):(.+)$')"), 'leg 6 moves by the mwscript: hook');
  // global.lua's answer and the scenario's reader agree on '<where>|<id>=<stacks>|none|no-holder'.
  assert.ok(gl.includes("mp.set('contStates', where .. '|' .. id .. '=no-holder')"), 'global.lua answers a missing holder as <where>|<id>=no-holder');
  assert.ok(gl.includes("string.format('%sx%s/%s/%s', tostring(item.count), tostring(d and d.condition)"), "global.lua prints contstates: stacks in itemstates:'s form");
  assert.ok(body.includes('const head = `${where}|${lc(id)}=`;'), 's1030 reads the contStates mirror after <where>|<id>=');
  assert.ok(pl.includes("core.sendGlobalEvent('mpTestContStates', { where = csWhere, id = csId })"));
});

test('s1030: every counter, result label and log event it reads is one the server emits', { skip }, () => {
  const body = src();
  const metrics = readFileSync(join(ROOT, 'server', 'src', 'metrics.ts'), 'utf8');
  const serverSrc = ['server.ts', 'core/playerstate.ts', 'core/worldstate.ts'].map((f) => readFileSync(join(ROOT, 'server', 'src', f), 'utf8')).join('\n');
  const names = new Set([...body.matchAll(/'(opentes3_[a-z_]+)'/g)].map((m) => m[1]!));
  assert.ok(names.size >= 5, `counters read: ${[...names].join(',')}`);
  for (const n of names) assert.ok(metrics.includes(`'${n}'`), `s1030 reads ${n}, which metrics.ts does not register`);
  // The results the server sets: dropStates by r.source / forged_soul, the judged path's kept_<field>
  // and drop_kept_<field>, named stacks matched, container item states by op.
  assert.ok(serverSrc.includes("result: r.forgedSoul !== undefined ? 'forged_soul' : r.source"));
  assert.ok(readFileSync(join(ROOT, 'server', 'src', 'core', 'dropstate.ts'), 'utf8').includes("let source: DropStateResult['source'] = 'record';"));
  assert.ok(serverSrc.includes('counter.inc({ result: `kept_${u.field}` })'));
  assert.ok(serverSrc.includes('metrics.raisedItemStates.inc({ result: `drop_kept_${u.field}` })'));
  assert.ok(serverSrc.includes("metrics.containerItemStates.inc({ op: 'take' }, moved.length)"));
  assert.ok(serverSrc.includes("result: took.matched > 0 ? 'matched' : 'unmatched'"));
  assert.ok(serverSrc.includes("log('warn', 'object.drop_soul_forged', { player: player.name"), 'the forged-drop line names the player');
  assert.ok(body.includes("srv(ctx, 'object.drop_soul_forged')"));
});

test("s1030: its world.db reader reads the stacks CellStore writes for a character's view", { skip }, async () => {
  const { rowStacks, GEM, BARREL } = await load();
  const dir = tmpDataDir();
  const cells = new CellStore(dir);
  await cells.ready();
  const doc = await cells.get(BARREL.cellKey);
  doc.containers['c:999:1'] = {
    items: [{ id: 'ring_keley', n: 1 }], stateSeq: 3,
    views: { charA: { items: [{ id: GEM, n: 2, st: [{ n: 1, soul: 'Mudcrab' }] }, { id: 'iron_cuirass', n: 1, st: [{ n: 1, condition: 100 }] }], stateSeq: 4 } },
  } as never;
  doc.containers['c:998:1'] = { items: [{ id: GEM, n: 1 }], stateSeq: 1, gold: 800 } as never;
  cells.markDirty(BARREL.cellKey);
  await cells.flushKey(BARREL.cellKey);
  await cells.close();
  const rows = await rowStacks(dir, BARREL.cellKey, GEM);
  assert.deepEqual(rows.map((r) => [r.key, r.who, r.n, r.st.map((s) => s.soul ?? null)]).sort(),
    [['c:998:1', 'row', 1, []], ['c:999:1', 'view:charA', 2, ['mudcrab']]].sort());
  assert.deepEqual(await rowStacks(dir, 'nowhere', GEM), []);
});

test('s1030: JOURNEY.md documents it', { skip }, () => {
  const j = readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8');
  const row = j.split('\n').find((l) => l.startsWith('| s1030 | s1030-item-states-honest-paths.mjs |'));
  assert.ok(row, 'no JOURNEY.md row for s1030');
  for (const t of TICKETS) assert.ok(row.includes(t), `the JOURNEY.md row does not name ${t}`);
  assert.ok(row.includes('contstates:'), 'the row says the new hook needs a rebake');
});

// ------------------------------------------------------------------ the retail facts it stands on
type Rec = { type: string; subs: [string, Buffer][] };
async function esm() {
  return await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as {
    readRecords: (f: string) => Iterable<Rec>; sub: (r: Rec, k: string) => Buffer | undefined; zstr: (b?: Buffer) => string;
  };
}
function refsOf(rec: Rec, zstr: (b?: Buffer) => string) {
  const out: { idx: number; id?: string; soul?: string; owner?: string; faction?: string; pos?: number[] }[] = [];
  let cur: (typeof out)[number] | null = null;
  for (const [k, v] of rec.subs) {
    if (k === 'FRMR') { cur = { idx: v.readUInt32LE(0) & 0xffffff }; out.push(cur); continue; }
    if (!cur) continue;
    if (k === 'NAME') cur.id = zstr(v).toLowerCase();
    else if (k === 'XSOL') cur.soul = zstr(v).toLowerCase();
    else if (k === 'ANAM') cur.owner = zstr(v);
    else if (k === 'CNAM') cur.faction = zstr(v);
    else if (k === 'DATA' && v.length >= 12) cur.pos = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)];
  }
  return out;
}

test("s1030: the retail data holds what it stands on (Kora-Dur's gem, Arrille, the barrel, the cuirass)", { skip: skip || noData }, async () => {
  const s = await load();
  const { readRecords, sub, zstr } = await esm();
  const facts: Record<string, unknown> = {};
  for (const rec of readRecords(MW)) {
    const name = zstr(sub(rec, 'NAME'));
    if (rec.type === 'CELL') {
      const d = sub(rec, 'DATA');
      const exterior = d && d.length >= 12 && !(d.readUInt32LE(0) & 1);
      if (name === s.CONTENT_GEM.cell) facts.kora = refsOf(rec, zstr);
      if (exterior && `${d.readInt32LE(4)},${d.readInt32LE(8)}` === s.BARREL.cellKey) facts.seyda = [...(facts.seyda as never[] ?? []), ...refsOf(rec, zstr)];
    } else if (rec.type === 'NPC_' && name.toLowerCase() === s.MERCHANT) {
      facts.stock = rec.subs.filter(([k]) => k === 'NPCO').map(([, v]) => zstr(v.subarray(4)).toLowerCase());
      facts.purse = sub(rec, 'NPDT')!.readInt32LE(48);
    } else if (rec.type === 'MISC' && name.toLowerCase() === s.GEM) facts.gemValue = sub(rec, 'MCDT')!.readInt32LE(4);
    else if (rec.type === 'CREA' && name.toLowerCase() === s.SOUL) facts.soul = sub(rec, 'NPDT')!.readInt32LE(52);
    else if (rec.type === 'CREA' && name.toLowerCase() === s.FORGE.soul) facts.forgeSoul = true;
    else if (rec.type === 'ARMO' && name.toLowerCase() === s.CUIRASS) facts.cuirass = sub(rec, 'AODT')!.readInt32LE(12);
  }
  const kora = facts.kora as ReturnType<typeof refsOf>;
  const gem = kora.find((r) => `c:${r.idx}:0` === s.CONTENT_GEM.ref);
  assert.ok(gem, `${s.CONTENT_GEM.cell} has no ref ${s.CONTENT_GEM.ref}`);
  assert.equal(gem.id, s.CONTENT_GEM.id);
  assert.equal(gem.soul, s.CONTENT_GEM.soul);
  assert.equal(gem.owner ?? gem.faction, undefined, 'the content gem is owned: its take would be a theft');
  const [gx, gy, gz] = gem.pos!;
  assert.ok(Math.hypot(gx! - s.CONTENT_GEM.at.x, gy! - s.CONTENT_GEM.at.y, gz! - s.CONTENT_GEM.at.z) < 5, 'CONTENT_GEM.at is where the gem stands');
  assert.ok(kora.some((r) => r.id === s.CONTENT_GEM.via), `${s.CONTENT_GEM.via} (the way out) is not in ${s.CONTENT_GEM.cell}`);
  assert.ok(kora.some((r) => r.id === s.CONTENT_GEM.hostile), 'the hostile the header names is not there');
  const barrel = (facts.seyda as ReturnType<typeof refsOf>).find((r) => r.id === s.BARREL.id);
  assert.ok(barrel?.pos, `no ${s.BARREL.id} in ${s.BARREL.cellKey}`);
  assert.ok(Math.hypot(barrel.pos[0]! - s.STAND.a.x, barrel.pos[1]! - s.STAND.a.y) < 200, 'A stands out of reach of the barrel');
  assert.ok(Math.hypot(s.STAND.a.x - s.STAND.b.x, s.STAND.a.y - s.STAND.b.y) < 200, "B stands out of reach of A's drops");
  assert.ok(!(facts.stock as string[]).includes(s.GEM), `${s.MERCHANT} stocks ${s.GEM}: the sale could not be told apart`);
  assert.ok((facts.gemValue as number) * (facts.soul as number) <= (facts.purse as number), `a ${s.SOUL}-filled ${s.GEM} is worth more than ${s.MERCHANT}'s purse`);
  assert.ok((facts.gemValue as number) * (facts.soul as number) >= 3 * (facts.gemValue as number), 'filled and empty must price apart (leg 5 compares prices)');
  assert.equal(facts.forgeSoul, true, `${s.FORGE.soul} is no creature: setsoul: would throw`);
  assert.equal(facts.cuirass, s.CUIRASS_FULL);
});

test('s1030: the scanner writes the ref-souls.json row leg 6 checks for (retail)', { skip: skip || noData }, async () => {
  const s = await load();
  const { load: loadEsm, refSouls } = await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs')) as {
    load: (files: string[]) => { placed: Map<string, { id: string; cell?: string; soul?: string }> };
    refSouls: (placed: Map<string, { id: string; cell?: string; soul?: string }>) => Record<string, Record<string, { id: string; soul: string }>>;
  };
  const table = refSouls(loadEsm([MW]).placed);
  assert.deepEqual(table[s.CONTENT_GEM.cell.toLowerCase()]?.[s.CONTENT_GEM.ref], { id: s.CONTENT_GEM.id, soul: s.CONTENT_GEM.soul });
});

test('s1030 (OT3-1605): leg 2 judges the barrel rows net of its seeded stock, and takes a seeded gem before the give', { skip }, async () => {
  const s = await load();
  const st: unknown[] = [];
  // The barrel's random_pos list rolled one empty petty gem into the shared row; another barrel of the cell holds two.
  const base = [{ key: 'b1', who: 'row', n: 1, st }, { key: 'b2', who: 'row', n: 2, st }];
  assert.deepEqual(s.netRows([{ key: 'b1', who: 'row', n: 2, st }, { key: 'b2', who: 'row', n: 2, st }], base), [{ key: 'b1', who: 'row', n: 1, st }]);
  // A's put landed in A's view: the shared row's seeded gem is not A's.
  assert.deepEqual(s.netRows([{ key: 'b1', who: 'row', n: 1, st }, { key: 'b1', who: 'view:a', n: 1, st }], base), [{ key: 'b1', who: 'view:a', n: 1, st }]);
  assert.deepEqual(s.netRows([{ key: 'b1', who: 'row', n: 1, st }], null), [{ key: 'b1', who: 'row', n: 1, st }]);
  const body = src();
  const seededAt = body.indexOf("'leg 2: the barrel as seeded'");
  assert.ok(seededAt > 0, 'leg 2 does not read the barrel before it puts');
  assert.ok(seededAt < body.indexOf('await give(ctx, a, GEM, 1)'), 'leg 2 gives the empty gem before it reads what the barrel was seeded with');
  assert.equal((body.match(/, rowBase\)/g) ?? []).length, 2, "leg 2's two row checks of the gem are not judged net of the baseline");
});

test('s1030 (OT3-1606): leg 4b takes a claim put back before it was declared as refused, nothing else', { skip }, async () => {
  const s = await load();
  const o = { keptDelta: 0, recordCharge: 40.67, engineCharge: 40.77, allowed: 75, claim: 150 };
  assert.equal(s.rechargeRefused({ ...o, keptDelta: 1 }), 'kept_charge');
  // proof-f694ab05: the avatar's report overtook the declaration; record and engine back at ~40.
  assert.equal(s.rechargeRefused(o), 'put_back');
  assert.equal(s.rechargeRefused({ ...o, engineCharge: 150 }), null, 'the forged 150 still on the engine is not refused yet');
  assert.equal(s.rechargeRefused({ ...o, recordCharge: 150 }), null, 'a record that took the 150 is the cheat kept');
  assert.equal(s.rechargeRefused({ ...o, recordCharge: 90 }), null, 'a record over the natural allowance');
  assert.equal(s.rechargeRefused({ ...o, recordCharge: undefined }), null);
  const body = src();
  assert.ok(/refusal = rechargeRefused\(/.test(body), 'leg 4b does not judge through rechargeRefused');
});
