// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: THE BLOODMOON TWO-PLAYER SCENARIOS' DIALOGUE, CHECKED AGAINST THE ESMs. Each of
// s1220-s1239 exports LINES: every greeting, topic and choice it clicks, the INFO it expects, the
// character state it clicks it in, and what the line's result should write (`sets`). A harness run
// costs a bake, a peer build and minutes of two browsers; this replays each line through the
// engine's INFO order and filters (tools/dialogue-filter.mjs) in a few seconds:
//   - the INFO exists under that topic (a choice: under the topic asked last of that NPC);
//   - it is the FIRST line the NPC would say for that state, with no earlier line left unjudged;
//   - its result script writes what `sets` says (Journal q n / Set g to v).
// Plus each scenario's own facts about the game data (the colony refs, the tomb's actors, ...).
// Skipped without the retail ESMs (play/mwdata or OMW_MWDATA) or the wasm-build tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
const noScen = existsSync(SCEN) ? false : 'wasm-build/ is not part of the server image';
const skip = noScen || (MW ? false : 'no retail Morrowind.esm + Tribunal.esm + Bloodmoon.esm');

interface State { journal?: Record<string, number>; globals?: Record<string, number>; items?: Record<string, number>; factions?: Record<string, number>; choice?: number; locals?: Record<string, number>; funcs?: Record<string, number>; werewolf?: boolean }
interface Line { who: string; npc: string; cell: string; topic?: string; choice?: number; info: string; state: State; sets?: Record<string, number> }
interface Info { id: string; text: string; result: string; dial: string }
interface Db { dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string> }
interface Filter {
  loadDialogue: (files: string[]) => Db;
  answer: (db: Db, q: { npc: string; topic: string; cell: string; state: State }) => { info: string | null; text?: string; result?: string; unsure: { id: string; why: string }[] };
  infoOf: (db: Db, topic: string, id: string) => (Info & { dial: string }) | null;
}

let dbP: Promise<{ db: Db; f: Filter }> | null = null;
function dialogue() {
  dbP ??= (async () => {
    const f = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'dialogue-filter.mjs')).href) as Filter;
    return { f, db: f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x))) };
  })();
  return dbP;
}
const scenarioFile = (id: string) => readdirSync(SCEN).find((n) => n.startsWith(`${id}-`) && n.endsWith('.mjs'));
const load = async <T>(id: string) => await import(pathToFileURL(join(SCEN, scenarioFile(id)!)).href) as T;

/** What a result script writes: journal stages and globals, lower case. */
function writes(result: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const raw of String(result ?? '').split(/\r?\n/)) {
    const l = raw.replace(/;.*$/, '').trim();
    let m = /^journal\s*,?\s*"?([\w]+)"?\s*,?\s*(-?\d+)/i.exec(l);
    if (m) { out[m[1]!.toLowerCase()] = Number(m[2]); continue; }
    m = /^set\s+([\w]+)\s+to\s+(-?[\d.]+)/i.exec(l);
    if (m) out[m[1]!.toLowerCase()] = Number(m[2]);
  }
  return out;
}

/** Replays every line of a scenario's LINES (see the header). */
async function checkLines(id: string, lines: Line[]) {
  const { f, db } = await dialogue();
  assert.ok(lines.length > 0, `${id} exports no LINES`);
  const lastTopic = new Map<string, string>(); // "who|npc" -> the topic asked last
  for (const [i, l] of lines.entries()) {
    const where = `${id} LINES[${i}] (${l.who}: ${l.npc}, ${l.topic ?? `choice ${l.choice}`})`;
    let topic = l.topic;
    if (topic === undefined) {
      topic = l.who.split(',').map((w) => lastTopic.get(`${w}|${l.npc}`)).find(Boolean);
      assert.ok(topic, `${where}: a choice with no topic asked of ${l.npc} before it`);
      assert.equal(l.state.choice, l.choice, `${where}: the state's choice is not the one clicked`);
    } else for (const w of l.who.split(',')) lastTopic.set(`${w}|${l.npc}`, topic);
    const info = f.infoOf(db, topic, l.info);
    assert.ok(info, `${where}: INFO ${l.info} is not a line of "${topic}" in the load order`);
    const r = f.answer(db, { npc: l.npc, topic, cell: l.cell, state: l.state });
    assert.deepEqual(r.unsure, [], `${where}: an earlier line has a filter the replay cannot judge`);
    assert.equal(r.info, l.info, `${where}: ${l.npc} answers INFO ${r.info} ("${String(r.text ?? '').slice(0, 80)}"), not ${l.info} ("${info.text.slice(0, 80)}")`);
    const w = writes(info.result);
    for (const [k, v] of Object.entries(l.sets ?? {})) assert.equal(w[k], v, `${where}: the result "${info.result.replace(/\s+/g, ' ').slice(0, 160)}" does not write ${k} ${v}`);
  }
}

// ---------------------------------------------------------------- s1341: the attack on Falco (finding 061)
interface S1341 { LINES: Line[]; serverRules: string; RUG: { x: number; y: number; z: number }; START: Record<string, State> }
test('s1341: the CO_12a / CO_12 lines it clicks are the lines the ESMs give for that state', { skip }, async () => {
  const s = await load<S1341>('s1341');
  await checkLines('s1341', s.LINES);
  assert.match(s.serverRules, /scriptClasses\s*=\s*true/, 's1341 is the class table ON proof (finding 061)');
  const rugRef = { x: -201762, y: 160794 }; // Bloodmoon.esm ac_furn_rug_colony2 (ref 29434) in -25,19
  assert.ok(Math.hypot(s.RUG.x - rugRef.x, s.RUG.y - rugRef.y) < 40, 's1341 stands A on the tower rug ColonyAssassin reads');
  // OT3-1471 (91d737a5 x2, 2cdbf4ea: co_12a 10, not 20): the rug is an activator whose own script
  // disables it below a ColonyState, and A must stand on it, so A's world has the colony that far.
  const { db } = await dialogue();
  const rugScript = (db as unknown as { scripts: Map<string, string> }).scripts.get('colony_e_1_f') ?? '';
  const m = /if\s*\(\s*ColonyState\s*<\s*(\d+)\s*\)\s*Disable/i.exec(rugScript.replace(/\s+/g, ' '));
  assert.ok(m, `Colony_E_1_F no longer disables the rug below a ColonyState: ${rugScript.slice(0, 200)}`);
  const need = Number(m[1]);
  for (const who of ['a', 'b']) {
    const g = s.START[who]?.globals?.['colonystate'] ?? 0;
    assert.ok(g >= need, `s1341's ${who} starts at ColonyState ${g}: the tower rug (Colony_E_1_F) is disabled below ${need}`);
  }
  // OT3-1471 (27d39a14 x2, CO_12a stuck at 30): ColonyAssassin's 100 waits on Afer Flaccus_guard's
  // AiTravel back to his post; he exists only for a player who hired him (aferguard 1) once
  // ColonyGuards runs at CO_11 >= its gate and the scenario's ColonyState. A starts as that player.
  const guards = (db as unknown as { scripts: Map<string, string> }).scripts.get('colonyguards') ?? '';
  const gate = /GetJournalIndex\s+"?CO_11"?\s*\)?\s*>=\s*(\d+)/i.exec(guards), at = /ColonyState\s*==\s*(\d+)/i.exec(guards);
  assert.ok(gate && at && /aferguard\s*==\s*1[\s\S]*"Afer Flaccus_guard"->Enable/i.test(guards), `ColonyGuards changed: ${guards.slice(0, 200)}`);
  const assassin = (db as unknown as { scripts: Map<string, string> }).scripts.get('colonyassassin') ?? '';
  assert.match(assassin, /"Afer Flaccus_guard"->GetAiPackageDone == 1/, 'ColonyAssassin 100 still waits on Afer');
  const A = s.START['a']!;
  assert.equal(A.globals?.['aferguard'], 1, "s1341's A has not hired Afer: CO_12a cannot leave 30 by the guards");
  assert.ok(Number(A.journal?.['co_11'] ?? 0) >= Number(gate![1]), `s1341's A has CO_11 ${A.journal?.['co_11']}, ColonyGuards wants >= ${gate![1]}`);
  assert.equal(A.globals?.['colonystate'], Number(at![1]), 'ColonyGuards enables the guards only at its ColonyState');
  assert.match(readFileSync(join(SCEN, 's1341-raven-rock-falco-attack.mjs'), 'utf8'), /mwscript:\$\{CARNIUS\}:StartScript ColonyGuards/, 's1341 starts ColonyGuards');
});

// ---------------------------------------------------------------- s1220: Raven Rock's two choices
interface S1220 { LINES: Line[]; BUILDINGS: Record<string, string[]>; COLONY: string; SHRINE: string; layoutAfter: (s: number[]) => Record<string, boolean>; PATH: { a: number[]; b: number[] }; managedPeer: boolean; serverRules: string }

test('s1220: every Falco/Carnius line it clicks is the line the ESMs give for that state', { skip }, async () => {
  const s = await load<S1220>('s1220');
  await checkLines('s1220', s.LINES);
  // Both choices are played, on opposite sides: A Falco's smith, B Carnius's trader.
  const sets = (who: string) => Object.assign({}, ...s.LINES.filter((l) => l.who.split(',').includes(who)).map((l) => l.sets ?? {}));
  assert.deepEqual([sets('a').colonyside, sets('a').colonyservice, sets('a').co_4], [1, 5, 100]);
  assert.deepEqual([sets('b').colonyside, sets('b').colonyservice, sets('b').co_4], [2, 6, 110]);
  assert.equal(s.managedPeer, true);
  assert.match(s.serverRules, /restSky\s*=\s*"personal"/, 's1220 sleeps each character its own days');
});

test('s1220: the colony refs it reads are placed in Raven Rock, and layoutAfter follows the ColonyServ scripts', { skip }, async () => {
  const s = await load<S1220>('s1220');
  const { scan } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'scan-quests.mjs')).href) as { scan: (files: string[]) => { scriptClasses: Record<string, { run?: string; attachedTo?: string[]; analysis?: { globalsWritten?: string[] } }> } };
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x));
  const classes = scan(files).scriptClasses;
  const { load: loadEsm } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'scan-quests.mjs')).href) as { load: (files: string[]) => { placed: Map<string, { id: string; cell: string }> } };
  const placedIn = new Set([...loadEsm(files).placed.values()].filter((p) => p.cell === s.COLONY).map((p) => p.id));
  for (const [g, ids] of Object.entries(s.BUILDINGS)) for (const id of ids) {
    assert.ok(classes[id], `${g}: no script ${id} in the load order`);
    const on = classes[id]!.attachedTo ?? [];
    assert.ok(on.some((o) => placedIn.has(o.toLowerCase())), `${g}: no object running ${id} (${on.join(', ')}) is placed in ${s.COLONY}`);
    assert.equal(classes[id]!.run, 'client', `${g}: ${id} is not client class: the colony layout would not be the character's`);
  }
  // ColonyService and ColonySide are the character's own (story globals): no world/both script writes them.
  for (const g of ['colonyservice', 'colonyside']) {
    const shared = Object.entries(classes).filter(([, r]) => (r.analysis?.globalsWritten ?? []).some((x) => x.toLowerCase() === g) && r.run !== 'client');
    assert.deepEqual(shared.map(([id, r]) => `${id}:${r.run}`), [], `a world/both-class script writes ${g}`);
  }
  // layoutAfter against the script texts: each threshold it encodes appears in the script.
  const { db } = await dialogue();
  const txt = (id: string) => String(db.scripts.get(id) ?? '').replace(/\s+/g, ' ').toLowerCase();
  assert.match(txt('colonyservsmith'), /colonyservice < 5 .*disable.*colonyservice == 5 .*enable/);
  assert.match(txt('colonyservtrader'), /colonyservice < 6 .*disable.*colonyservice == 6 .*enable/);
  assert.match(txt('colonyservsmithconst'), /colonyservice < 3 .*disable.*colonyservice == 3 .*enable.*colonyservice >= 5 .*disable/);
  assert.match(txt('colonyservtraderconst'), /colonyservice < 4 .*disable.*colonyservice == 4 .*enable.*colonyservice >= ?6 ?\).*disable/);
  assert.match(txt('colonyservsmithdisable'), /colonyservice == 3 .*disable.*colonyservice == 5 .*disable/);
  assert.match(txt('colonyservtraderdisable'), /colonyservice == 4 .*disable.*colonyservice == 6 .*disable/);
  assert.match(txt('colonyservtimer'), /colonyservice == 1 .*set colonyservice to 3.*colonyservice == 2 .*set colonyservice to 4.*journal co_4 80.*journal co_4 90/);
  const fa = s.layoutAfter(s.PATH.a), fb = s.layoutAfter(s.PATH.b);
  assert.deepEqual(fa, { smith: true, trader: false, smithSite: false, traderSite: false, smithTrees: false, traderTrees: true });
  assert.deepEqual(fb, { smith: false, trader: true, smithSite: false, traderSite: false, smithTrees: true, traderTrees: false });
  assert.deepEqual([s.layoutAfter(s.PATH.a.slice(0, 3)).smithSite, s.layoutAfter(s.PATH.b.slice(0, 3)).traderSite], [true, true], 'the construction sites halfway');
  for (const g of Object.keys(fa)) assert.ok(g in s.BUILDINGS, `layoutAfter names ${g}, not a BUILDINGS group`);
});

// ---------------------------------------------------------------- s1221: the totem, two paths
interface S1221 { LINES: Line[]; TOMB: string; CHEST: string; TOTEM: string; WOLVES: string; HUNTERS: string[]; managedPeer: boolean }

test('s1221: every Korst line it clicks is the line the ESMs give for the Skaal path and the werewolf', { skip }, async () => {
  const s = await load<S1221>('s1221');
  await checkLines('s1221', s.LINES);
  assert.equal(s.managedPeer, true);
});

test('s1221: the tomb holds both paths (the wolves, the hunters, the chest with the totem) as the scenario reads them', { skip }, async () => {
  const s = await load<S1221>('s1221');
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x));
  const tools = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'scan-quests.mjs')).href) as {
    load: (files: string[]) => { placed: Map<string, { id: string; cell: string }>; attached: Map<string, string[]> };
    scan: (files: string[]) => { scriptClasses: Record<string, { run?: string }> };
  };
  const esm = tools.load(files);
  const tomb = s.TOMB.toLowerCase();
  const count = (id: string) => [...esm.placed.values()].filter((p) => p.cell === tomb && p.id === id).length;
  assert.equal(count(s.WOLVES), 10, `ten ${s.WOLVES} in the tomb`);
  assert.equal(count(s.HUNTERS[0]!), 5, `five ${s.HUNTERS[0]} in the tomb`);
  assert.equal(count(s.CHEST), 1, `one ${s.CHEST} in the tomb`);
  assert.equal(count('active_bm_huntercentral'), 1, 'the hunters\' pop centre is in the tomb');
  const scriptOn = (obj: string) => [...esm.attached].find(([, objs]) => objs.includes(obj))?.[0];
  const { db } = await dialogue();
  const txt = (obj: string) => String(db.scripts.get(scriptOn(obj) ?? '') ?? '').replace(/\s+/g, ' ').toLowerCase();
  assert.match(txt(s.WOLVES), /getjournalindex bm_ceremony1 < 10 \) disable.*getjournalindex bm_ceremony1 >= 10 \).*enable/, 'the wolves stand from BM_Ceremony1 10');
  assert.match(txt(s.HUNTERS[0]!), /getjournalindex bm_ceremony2 < 10 \) disable.*getjournalindex bm_ceremony2 >= 10 \) enable.*ondeath == 1 \) set huntersdead to \( huntersdead \+ 1 \)/, 'the placed hunters stand from BM_Ceremony2 10 and count their deaths');
  assert.match(txt('active_bm_huntercentral'), /huntersdead >= 12 \) return.*huntersdead < 4 \) return.*placeatme skaal_hunter/, 'the pop centre places hunters from 4 deaths to 12');
  assert.match(txt(s.HUNTERS[1]!), /huntersdead >= 12 \) if \( huntercount == 0 \).*journal bm_ceremony2 50.*journal bm_ceremony2 105/, 'a placed hunter writes 50 at 12 dead, 105 out of the door');
  assert.match(txt(s.CHEST), /pcwerewolf == 1 \) messagebox.*else activate/, 'the chest refuses a werewolf');
  assert.match(txt(s.CHEST) + txt(s.TOTEM), /getjournalindex bm_ceremony1 == 20 \) if \( player->getitemcount misc_bm_clawfang_unique > 0 \) journal bm_ceremony1 30/, 'the totem in the pack writes 30');
  const classes = tools.scan(files).scriptClasses;
  for (const obj of [s.WOLVES, ...s.HUNTERS, s.CHEST, 'active_bm_huntercentral']) assert.equal(classes[scriptOn(obj)!]?.run, 'client', `${obj}'s script is not client class: the path would not be the character's`);
  // The chest holds the totem (CONT NPCO).
  const { readRecords, zstr, sub } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  let holds = 0;
  for (const r of readRecords(join(MW!, 'Bloodmoon.esm'))) {
    if (r.type !== 'CONT' || zstr(sub(r, 'NAME')).toLowerCase() !== s.CHEST) continue;
    for (const [k, v] of r.subs) if (k === 'NPCO' && zstr(v.subarray(4, 36)).toLowerCase() === s.TOTEM) holds += v.readInt32LE(0);
  }
  assert.equal(holds, 1, `${s.CHEST} holds ${holds} ${s.TOTEM}`);
});

// ---------------------------------------------------------------- s1222: Carius, ally or rival
interface Spot { x: number; y: number; z: number }
interface S1222 { LINES: Line[]; RING: string; CARIUS: string; BY_CARIUS: Spot; BY_DOOR: Spot; BY_GATE: Spot; managedPeer: boolean }

test('s1222: every Carius line it clicks is the line the ESMs give for the ally and the rival', { skip }, async () => {
  const s = await load<S1222>('s1222');
  await checkLines('s1222', s.LINES);
  assert.equal(s.managedPeer, true);
});

test('s1222: cariushuntScript and the ring\'s geometry are what the scenario stands on', { skip }, async () => {
  const s = await load<S1222>('s1222');
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x));
  const tools = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'scan-quests.mjs')).href) as {
    load: (files: string[]) => { placed: Map<string, { id: string; cell: string; pos?: number[] }>; attached: Map<string, string[]> };
    scan: (files: string[]) => { scriptClasses: Record<string, { run?: string }> };
  };
  const esm = tools.load(files);
  const ring = s.RING.toLowerCase();
  const at = (id: string) => { const p = [...esm.placed.values()].filter((x) => x.cell === ring && x.id === id); assert.equal(p.length, 1, `one ${id} in the ring, not ${p.length}`); return p[0]!.pos!; };
  const d = (p: number[], q: Spot) => Math.hypot(p[0]! - q.x, p[1]! - q.y);
  const carius = at(s.CARIUS), gate = at('bm_mazegate_01'), marker = at('active_bm_carius');
  assert.ok(d(carius, s.BY_CARIUS) < 512 - 64, `BY_CARIUS is ${Math.round(d(carius, s.BY_CARIUS))} u from Carius: no ForceGreeting (512)`);
  assert.ok(d(carius, s.BY_DOOR) > 512 + 64, `BY_DOOR is ${Math.round(d(carius, s.BY_DOOR))} u from Carius: B would be greeted from the door`);
  assert.ok(d(gate, s.BY_GATE) < 800 - 64, `BY_GATE is ${Math.round(d(gate, s.BY_GATE))} u from the first gate (the farewell wants <= 800)`);
  assert.ok(d(marker, s.BY_GATE) < 512 - 64, `BY_GATE is ${Math.round(d(marker, s.BY_GATE))} u from active_BM_carius (Carius must be within 512 of it)`);
  const sid = [...esm.attached].find(([, objs]) => objs.includes(s.CARIUS))?.[0];
  assert.equal(sid, 'cariushuntscript');
  const { db } = await dialogue();
  const t = String(db.scripts.get(sid!) ?? '').replace(/\s+/g, ' ').toLowerCase();
  assert.match(t, /ondeath == 1 \) journal bm_wildhunt 49/);
  assert.match(t, /getjournalindex bm_wildhunt == 30 \) if \( player->iswerewolf == 0 \) if \( getdistance player <= 512 \).*forcegreeting/);
  assert.match(t, /getcurrentaipackage == 3 \) if \( getdistance active_bm_carius <= 512 \) if \( player->getdistance bm_mazegate_01 <= 800 \) if \( getdistance player <= 512 \) set cariustalk to 1 .*forcegreeting/);
  assert.equal(tools.scan(files).scriptClasses[sid!]?.run, 'client', 'cariushuntScript is not client class: his choice would not be the character\'s');
});

test('s1220..s1239: every Bloodmoon scenario in its range exports LINES and has a JOURNEY.md row', { skip: noScen }, () => {
  const journey = readFileSync(join(SCEN, 'JOURNEY.md'), 'utf8');
  const ids = readdirSync(SCEN).map((n) => /^s(12[2-3]\d)-.*\.mjs$/.exec(n)?.[1]).filter(Boolean) as string[];
  assert.ok(ids.length > 0, 'no scenario in s1220-s1239');
  for (const n of ids) {
    const file = scenarioFile(`s${n}`)!;
    // assert.ok, not assert.match: a miss must not print the whole of JOURNEY.md (fail small).
    assert.ok(new RegExp(`^\\| s${n} \\| ${file.replace(/[.]/g, '\\.')} \\|`, 'm').test(journey), `JOURNEY.md has no row for ${file}`);
    assert.ok(/^export const LINES = \[/m.test(readFileSync(join(SCEN, file), 'utf8')), `${file} exports no LINES`);
    assert.ok(new RegExp(`checkLines\\('s${n}'`).test(readFileSync(join(ROOT, 'server', 'test', 'bloodmoon-lines.test.ts'), 'utf8')), `bloodmoon-lines.test.ts does not replay s${n}'s LINES`);
  }
});

// OT3-1468: the totem chest is locked in Bloodmoon.esm; B must open the lock before the take, or the
// server (rightly) sends B no contents and the loot: hook's local move is undone (91d737a5 x2).
test('s1221: the totem chest is locked in the master and B unlocks it before the loot', { skip }, async () => {
  const s = await load<S1221 & { CHEST_LOCK: number }>('s1221');
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as any;
  let lock: number | undefined;
  for (const r of readRecords(join(MW!, 'Bloodmoon.esm'))) {
    if (r.type !== 'CELL' || zstr(sub(r, 'NAME')).toLowerCase() !== s.TOMB.toLowerCase()) continue;
    let id = '';
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') id = '';
      else if (k === 'NAME') id = zstr(v).toLowerCase();
      else if (k === 'FLTV' && id === s.CHEST) lock = v.readInt32LE(0);
    }
  }
  assert.ok(lock && lock > 0, `${s.CHEST} is not locked in ${s.TOMB}`);
  assert.equal(s.CHEST_LOCK, lock);
  const src = readFileSync(join(SCEN, scenarioFile('s1221')!), 'utf8');
  const unlock = src.search(/runLine\(ctx, b, CHEST, 'Unlock'\)/), take = src.search(/b\.cmd\(`loot:\$\{CHEST\}/);
  assert.ok(unlock > 0 && take > unlock, 'B opens the chest\'s lock before the loot: take');
});

test('s1221: the defence keeps swinging while a hunter record has a body standing behind a nearer corpse (OT3-1468)', { skip: noScen }, async () => {
  const s = await load<{ mayStand?: (row: unknown) => boolean }>('s1221');
  assert.equal(typeof s.mayStand, 'function', 's1221 exports mayStand');
  // 59a34a14: the probe's one row per record was the nearest body, a corpse, with n = 5.
  assert.equal(s.mayStand!({ dead: true, n: 5 }), true, 'a dead nearest row with more bodies is still a target');
  assert.equal(s.mayStand!({ dead: false, n: 1 }), true);
  assert.equal(s.mayStand!({ dead: true, n: 1 }), false, 'the only body is dead');
  assert.equal(s.mayStand!(undefined), false);
});

test('s1221: a standing hunter of any record comes before a corpse row with bodies behind it (OT3-1468)', { skip: noScen }, async () => {
  const s = await load<{ pickHunter?: (p: Record<string, unknown>, n?: number) => string | null }>('s1221');
  assert.equal(typeof s.pickHunter, 'function');
  const p = { skaal_hunter2: { dead: true, n: 5 }, skaal_hunter: { dead: false, n: 3 } };
  assert.equal(s.pickHunter!(p, 0), 'skaal_hunter', 'the placed skaal_hunter standing, not skaal_hunter2\'s corpse');
  const q = { skaal_hunter2: { dead: true, n: 5 }, skaal_hunter: { dead: true, n: 2 } };
  assert.deepEqual([s.pickHunter!(q, 0), s.pickHunter!(q, 1)].sort(), ['skaal_hunter', 'skaal_hunter2'], 'by turns when both rows are corpses');
  assert.equal(s.pickHunter!({ skaal_hunter2: { dead: true, n: 1 } }, 0), null);
});
