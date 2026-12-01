// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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

test('s1220..s1239: every Bloodmoon scenario in its range exports LINES and has a JOURNEY.md row', { skip: noScen }, () => {
  const journey = readFileSync(join(SCEN, 'JOURNEY.md'), 'utf8');
  const ids = readdirSync(SCEN).map((n) => /^s(12[2-3]\d)-.*\.mjs$/.exec(n)?.[1]).filter(Boolean) as string[];
  assert.ok(ids.length > 0, 'no scenario in s1220-s1239');
  for (const n of ids) {
    const file = scenarioFile(`s${n}`)!;
    assert.match(journey, new RegExp(`^\\| s${n} \\| ${file.replace(/[.]/g, '\\.')} \\|`, 'm'), `JOURNEY.md has no row for ${file}`);
    assert.match(readFileSync(join(SCEN, file), 'utf8'), /^export const LINES = \[/m, `${file} exports no LINES`);
    assert.match(readFileSync(join(ROOT, 'server', 'test', 'bloodmoon-lines.test.ts'), 'utf8'), new RegExp(`checkLines\\('s${n}'`), `bloodmoon-lines.test.ts does not replay s${n}'s LINES`);
  }
});
