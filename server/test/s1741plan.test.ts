// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1895, OT3-1050, OT3-1051: s1741, s1743 to s1746, s1881, s1882 and s1450 to s1454 are table-driven (_tribplay.mjs playTwo). Each table is replayed here, step by step, on
// the retail dialogue (tools/dialogue-filter.mjs: the engine's INFO order and filters), with the journal, globals and items
// the steps before it wrote: the line each click expects is the FIRST one that NPC would say, it writes the stage the step
// waits for and pays the items it claims. Also: the speaker is placed in the step's cell (or a quest line moves it there),
// each cell has a once-placed anchor, a script that writes a stage hangs on the ref the step stands by, uses or kills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIR, code, journeyRow, journeyText, MW, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

type Step = { q?: string; stage?: number; npc?: string; kill?: string; use?: string; near?: boolean; movedHere?: boolean; cell?: string; at?: number[]; talk?: [string | number, string | string[]][];
  sets?: Record<string, number>; pre?: { quest?: [string, number]; gvar?: [string, number]; item?: [string, number]; own?: boolean; disp?: [string, number]; bring?: [string, string, number, number, number]; via?: string }[]; gets?: string[]; clear?: boolean; after?: string };
const IDS: Record<string, string[][]> = { // each inner list: the tables one character plays, in order
  s1741: [['BAMZ_A', 'PLOT_A'], ['BAMZ_B', 'PLOT_B']],
  s1743: [['SMUG_A'], ['SMUG_B']],
  s1744: [['GIANT']],
  s1745: [['TYMVAUL_A', 'GROVE_A', 'FALMER_A', 'DRAUGR'], ['TYMVAUL_B', 'GROVE_B', 'FALMER_B', 'STILL_HOME', 'DRAUGR']],
  s1746: [['HALL_A'], ['HALL_B']],
  s1881: [['MORALE_A'], ['MORALE_B']],
  s1882: [['FIRST_A'], ['FIRST_B']],
  // The older Tribunal tables (s1450plan pins their single lines; here they are replayed in the order they are played).
  s1450: [['BLADE']],
  s1451: [['SHRINE', 'MAZED', 'CHAMPION_A', 'SHOWPOWER'], ['SHRINE', 'MAZED', 'CHAMPION_B', 'SHOWPOWER']],
  s1452: [['PEOPLE', 'TEMPLE', 'GUARD', 'CONSPIRACY_A'], ['PEOPLE:0:1', 'CONSPIRACY_B', 'JOURNALIST', 'PEOPLE:1:9', 'TEMPLE', 'GUARD']],
  s1453: [['SET_X', 'SET_Y'], ['SET_Y', 'SET_X']],
  s1454: [['DONATE_RING', 'SELL_STAFF'], ['SELL_RING', 'DONATE_STAFF']],
};
/** The steps of an exported table (or of one exported step); 'NAME:i:j' is NAME.slice(i, j). */
const stepsOf = (m: Record<string, unknown>, name: string): Step[] => { const [n, i, j] = name.split(':'); const l = [m[n!]].flat() as Step[]; return i ? l.slice(Number(i), Number(j)) : l; };
/** What a speaker's own script does each frame with the player's pack (MuseumScript): local X is 1 while the item is held once. */
const heldLocals = (script: string, items: Record<string, number>, locals: Record<string, number>) => {
  for (const x of script.matchAll(/if \(\s*(\w+) == 0\s*\)\s*if player->\s*\(\s*GetItemCount "([^"]+)"\s*\)\s*== 1\s*addtopic "[^"]+"\s*set \1 to 1/gi))
    if (items[x[2]!.toLowerCase()] === 1) locals[x[1]!.toLowerCase()] ??= 1;
};
const gone = Object.keys(IDS).map((id) => skipWithout(scenarioFile(id))).find(Boolean) ?? false;
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');

test('s1741, s1743-s1746: one scenario each, on _tribplay, documented in JOURNEY.md', { skip: gone }, () => {
  for (const id of Object.keys(IDS)) {
    const s = readFileSync(scenarioFile(id)!, 'utf8');
    assert.match(s, /playTwo\(ctx, \{/, id);
    assert.match(s, /export const managedPeer = true/, id);
    assert.match(journeyText(), journeyRow(id), `JOURNEY.md has the ${id} row`);
  }
});

interface Ans { info: string | null; result?: string; unsure: { id: string; why: string }[] }
for (const [id, players] of Object.entries(IDS)) {
  test(`${id}: every step replayed on the retail masters`, { skip }, async () => {
    const { db } = await retail();
    const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => Ans };
    const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
    const m = await scenarioExports(scenarioFile(id)!);
    const { ANCH } = await import(pathToFileURL(join(DIR, '_tribplay.mjs')).href) as { ANCH: Record<string, string> };
    const anch = { ...ANCH, ...(m['ANCHORS'] as Record<string, string>) };
    assert.ok(anch[String(m['START']).toLowerCase()], `${id}: no anchor for the start cell`);
    for (const tables of players) {
      const st = { journal: {} as Record<string, number>, globals: {} as Record<string, number>, items: {} as Record<string, number>, dead: {} as Record<string, number>, disposition: {} as Record<string, number>, funcs: { PCWerewolf: 0, PCVampire: 0, PCCorprus: 0, PCBlightDisease: 0, PCCommonDisease: 0, PCCrimeLevel: 0, SameSex: 1, PCSex: 0, 3: 0, 42: 100, 49: 0 } as Record<string, number> }; // the ?start= character is a man (PCSex 0) without reputation (3)
      const apply = (result: string, speaker?: string) => {
        for (const l of code(result).split(/\r?\n/)) {
          let x = /^\s*journal\s*,?\s*"?(\w+)"?\s*,?\s*(\d+)/i.exec(l); if (x) st.journal[x[1]!.toLowerCase()] = Math.max(st.journal[x[1]!.toLowerCase()] ?? 0, Number(x[2]));
          x = /^\s*set\s+(\w+)\s+to\s+(-?\d+)\s*$/i.exec(l); if (x) st.globals[x[1]!.toLowerCase()] = Number(x[2]);
          x = /^\s*set\s+(\w+)\s+to\s+\(?\s*(\w+)\s*\+\s*(\d+)/i.exec(l); if (x) st.globals[x[1]!.toLowerCase()] = (st.globals[x[2]!.toLowerCase()] ?? 0) + Number(x[3]);
          x = /^\s*player\s*->\s*(add|remove)item\s*,?\s*"?([^",]+?)"?\s*,?\s*(\d+)\s*$/i.exec(l);
          if (x) { const k = x[2]!.toLowerCase(); st.items[k] = Math.max(0, (st.items[k] ?? 0) + (x[1]!.toLowerCase() === 'add' ? 1 : -1) * Number(x[3])); }
          x = /^\s*moddisposition\s*,?\s*(-?\d+)\s*$/i.exec(l);
          if (x && speaker) st.disposition[speaker] = Math.max(0, Math.min(100, (st.disposition[speaker] ?? 50) + Number(x[1])));
        }
      };
      for (const name of tables) for (const s of stepsOf(m, name)) {
        const tag = `${id} ${name} ${s.q} ${s.stage} ${s.npc ?? s.kill ?? s.use ?? 'near'}`;
        for (const p of s.pre ?? []) {
          if (p.quest) st.journal[p.quest[0]] = Math.max(st.journal[p.quest[0]] ?? 0, p.quest[1]);
          if (p.gvar) {
            // The gvar: hook drops a name that is no global (s1450, s1454: Torasa's ringphynaster is a local), and the wait for it fails the run.
            assert.ok((D as { globals: Map<string, number> }).globals.has(p.gvar[0].toLowerCase()), `${tag}: ${p.gvar[0]} is a global of the masters`);
            st.globals[p.gvar[0].toLowerCase()] = p.gvar[1];
          }
          if (p.item) st.items[p.item[0]] = (st.items[p.item[0]] ?? 0) + p.item[1];
          if (p.disp) st.disposition[p.disp[0]] = 100;
        }
        assert.equal(placesOf(db, anch[s.cell!] ?? '?').filter((p) => p.cell === s.cell).length, 1, `${tag}: the anchor ${anch[s.cell!]} is placed once in "${s.cell}"`);
        const who = s.npc ?? s.kill ?? s.use;
        if (who && !s.movedHere) assert.ok(placesOf(db, who).some((p) => p.cell === s.cell && Math.hypot(p.pos![0]! - s.at![0]!, p.pos![1]! - s.at![1]!) < 5), `${tag}: ${who} stands there`);
        if (s.movedHere) assert.ok([...db.dials.values()].some((d) => [...d.infos.values()].some((i) => new RegExp(`"${who}"\\s*->\\s*PositionCell\\s+${s.at!.join('\\s+')}\\b`, 'i').test(i.result))), `${tag}: a line moves ${who} there`);
        if (!s.q && s.kill) st.dead[s.kill] = 1;
        if (!s.q && !s.talk) continue; // only the standing check
        if (!s.talk) { // a script's stage: on the ref stood by, used or killed
          const near = [...db.placed.values()].filter((p) => p.cell === s.cell && p.pos && Math.hypot(p.pos[0]! - s.at![0]!, p.pos[1]! - s.at![1]!) < 5).map((p) => p.id);
          const texts = (who ? [who] : near).map((r) => code(scriptOn(db, r).text));
          assert.ok(texts.some((t) => new RegExp(`journal\\s*,?\\s*"?${s.q}"?\\s*,?\\s*${s.stage}\\b`, 'i').test(t)), `${tag}: a script there writes the stage`);
          for (const [g, v] of Object.entries(s.sets ?? {})) {
            assert.ok(texts.some((t) => new RegExp(`set\\s+${g}\\s+to\\s+${v}\\b`, 'i').test(t)), `${tag}: the script sets ${g} to ${v}`);
            st.globals[g] = v;
          }
          st.journal[s.q!] = Math.max(st.journal[s.q!] ?? 0, s.stage!);
          if (s.kill) st.dead[s.kill] = 1;
          continue;
        }
        const results: string[] = [], locals: Record<string, number> = {};
        if (s.npc) heldLocals(code(scriptOn(db, s.npc).text), st.items, locals);
        let topic = '';
        for (const [k, want] of s.talk) {
          if (typeof k === 'string') topic = k === 'greets' ? 'greeting' : k;
          const a = f.answer(D, { npc: s.npc, topic, cell: s.cell, state: { ...st, locals, ...(typeof k === 'number' ? { choice: k } : {}) } });
          assert.deepEqual(a.unsure, [], `${tag}: an earlier line of "${topic}" cannot be judged`);
          assert.ok([want].flat().includes(String(a.info)), `${tag}: ${typeof k === 'number' ? `choice ${k}` : `"${topic}"`} answers INFO ${a.info}, not ${want}`);
          results.push(a.result ?? '');
          apply(a.result ?? '', s.npc);
        }
        const all = code(results.join('\n'));
        if (s.q) assert.match(all, new RegExp(`journal\\s*,?\\s*"?${s.q}"?\\s*,?\\s*${s.stage}\\b`, 'i'), `${tag}: a line writes the stage`);
        for (const g of s.gets ?? []) assert.match(all, new RegExp(`additem\\s*,?\\s*"?${g}"?`, 'i'), `${tag}: a line pays ${g}`);
      }
    }
  });
}

/** record id -> AI Fight of every NPC and creature (AIDT: hello u16, fight u8), the last master's record. */
async function fights(): Promise<Map<string, number>> {
  const E = await import(pathToFileURL(join(DIR, '../../server/tools/esm-reader.mjs')).href) as { readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const out = new Map<string, number>();
  for (const m of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of E.readRecords(join(MW!, m))) {
    if (r.type !== 'NPC_' && r.type !== 'CREA') continue;
    const ai = E.sub(r, 'AIDT');
    if (ai) out.set(E.zstr(E.sub(r, 'NAME')).toLowerCase(), ai[2]!);
  }
  return out;
}

/** Disabled by a script until stages no table reaches: the plague rats (PlagueHallRat1: MS_CrimsonPlague below 30, and s1453 leaves
 *  the hall at 20), the bots of Ignatius's second fight (IgnatiusBBot2Script: MS_BattleBots2 below 1). */
const ASLEEP = /^(rat_plague_hall|centurion_\w+_bbot[3-8]$)/;
// OT3-1934: a ?start= character has about 40 health, and a speaker who fights (AI Fight 80 or more) refuses to talk.
test('s1741, s1743-s1746: nobody is sent among hostiles as a level 1 character, or to talk to one', { skip }, async () => {
  const { db } = await retail();
  const fight = await fights(), hostile = (id: string) => (fight.get(id.toLowerCase()) ?? 0) >= 80;
  for (const [id, players] of Object.entries(IDS)) {
    const m = await scenarioExports(scenarioFile(id)!), tough = /playTwo\(ctx, \{[^\n]*\n[^\n]*\btough: \d/.test(readFileSync(scenarioFile(id)!, 'utf8'));
    for (const name of new Set(players.flat())) for (const [i, s] of stepsOf(m, name).entries()) {
      if (!s.cell || !s.at) continue;
      const tag = `${id} ${name} ${s.q ?? ''} ${s.stage ?? ''} ${s.npc ?? s.kill ?? s.use ?? 'near'}`, own = s.npc ?? s.kill;
      const foes = [...db.placed.values()].filter((p) => p.cell === s.cell && p.pos && p.id !== own && hostile(p.id) && !ASLEEP.test(p.id)).map((p) => Math.hypot(p.pos![0]! - s.at![0]!, p.pos![1]! - s.at![1]!, p.pos![2]! - s.at![2]!));
      if (foes.some((d) => d < 3000) || (own && hostile(own))) assert.ok(tough, `${tag}: hostiles near, and playTwo gets no tough:`);
      if (foes.some((d) => d < 600)) assert.equal(s.clear, true, `${tag}: a hostile stands ${Math.round(Math.min(...foes))} units from the spot`);
      const calmed = stepsOf(m, name).slice(0, i + 1).some((x) => x.npc === s.npc && x.pre?.some((p) => p.bring));
      if (s.talk && hostile(s.npc!)) assert.ok(calmed, `${tag}: ${s.npc} attacks who comes alone`);
      // A Fight >= 80 body no script enables is one death for the world (OT3-270): the next one to kill it waits its reset out.
      const killers = players.length === 1 ? 2 : players.filter((ns) => ns.some((n) => stepsOf(m, n).some((x) => x.kill === s.kill))).length; // one list: both play it
      if (s.kill && killers > 1 && hostile(s.kill) && !/(^|\n)\s*enable\b/i.test(code(scriptOn(db, s.kill).text)))
        assert.ok(stepsOf(m, name).slice(0, i).some((x) => x.after === s.kill), `${tag}: the other player's kill is this one's corpse for two game hours`);
    }
  }
  // s1743: what calms Gualtierus Spurius is Saenus within 512 of him, for the player who chose Saenus; nothing does for Gaea's.
  const S = await scenarioExports(scenarioFile('s1743')!) as Record<string, Step[]>;
  assert.match(code(scriptOn(db, 'gualtierus spurius').text), /GetDistance "saenus lusius" +<= 512 \)\s*if \( luciuschosen >= 1 \)[\s\S]*StopCombat Player\s*SetFight 30/i);
  const deal = S['SMUG_A']!.find((s) => s.q === 'bm_smugglers' && s.stage === 90)!, with_ = deal.pre!.find((p) => p.bring)!;
  assert.equal(with_.bring![0], 'saenus lusius');
  assert.ok(Math.hypot(with_.bring![2] - deal.at![0]!, with_.bring![3] - deal.at![1]!, with_.bring![4] - deal.at![2]!) < 512);
  assert.equal(placesOf(db, with_.via!).filter((p) => p.cell === deal.cell).length, 1, 'the ref the line runs on');
  assert.ok(!S['SMUG_B']!.some((s) => s.npc === 'gualtierus spurius' && s.talk), 'B, who chose Gaea, is offered no deal');
  // BM_Morale 20 to 29: a guard of the fort without a greeting of his own (Zeno) only says goodbye to who brings no drink.
  for (const n of ['SMUG_A', 'SMUG_B']) {
    const at = (f: (s: Step) => boolean) => S[n]!.findIndex(f);
    assert.ok(at((s) => s.npc === 'zeno faustus') < at((s) => s.q === 'bm_morale' && s.stage === 20), `${n}: Zeno before BM_Morale 20`);
  }
});

const near = (p: number[] | undefined, q: { x: number; y: number }, d: number) => !!p && Math.hypot(p[0]! - q.x, p[1]! - q.y) < d;
test('s1742: the ambush script, its trigger, the three assassins and the King\'s thanks are what the scenario waits for', { skip: skip || skipWithout(scenarioFile('s1742')) }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(scenarioFile('s1742')!) as { ROOM: string; THRONE: string; ANCHORS: Record<string, string>; TRIGGER: { rec: string; at: { x: number; y: number } }; THREE: string[]; KING: { npc: string; topic: string; info: string; item: string } };
  assert.match(journeyText(), journeyRow('s1742'));
  for (const [cell, rec] of Object.entries(m.ANCHORS)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `${rec} once in ${cell}`);
  const room = m.ROOM.toLowerCase();
  assert.ok(placesOf(db, m.TRIGGER.rec).some((p) => p.cell === room && near(p.pos, m.TRIGGER.at, 192)), 'A stands within 192 of the trigger');
  for (const r of m.THREE) assert.deepEqual(placesOf(db, r).map((p) => p.cell), [room], `${r} is one ref in the room`);
  const bar = code(scriptOn(db, m.TRIGGER.rec).text), hel = code(scriptOn(db, m.THREE[0]!).text);
  assert.match(bar, /TR_Assassins < 80 \)\s*return[\s\S]*GetDistance Player > 192[\s\S]*DaysPassed > "King Hlaalu Helseth"\.FightDay[\s\S]*GameHour < 20[\s\S]*Journal TR_Assassins 85/i);
  assert.match(hel, /helsassdead == 3[\s\S]*Journal TR_Assassins 90[\s\S]*TR_Assassins < 85[\s\S]*Disable[\s\S]*TR_Assassins == 85[\s\S]*Enable/i);
  const i = db.dials.get(m.KING.topic)?.infos.get(m.KING.info);
  assert.equal(i?.actor, m.KING.npc);
  assert.match(i!.result, new RegExp(`additem\\s*,?\\s*"?${m.KING.item}"?[\\s\\S]*TR_Assassins"? 100|TR_Assassins"? 100[\\s\\S]*additem\\s*,?\\s*"?${m.KING.item}"?`, 'i'));
});

test('s1747: each stone counts once in its script, and the tables hand that count on with both of its stages', { skip: skip || skipWithout(scenarioFile('s1747')) }, async () => {
  const { db, files } = await retail();
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { quests: Record<string, { globals?: Record<string, { add?: Record<string, number> }> }> } };
  const T = scan(files).quests;
  const m = await scenarioExports(scenarioFile('s1747')!) as { SIX: { stone: string; cell: string; at: { x: number; y: number }; quest: string; ready: number; gift: number }[] };
  assert.match(journeyText(), journeyRow('s1747'));
  assert.equal(m.SIX.length, 6);
  for (const s of m.SIX) {
    assert.ok(placesOf(db, s.stone).some((p) => p.cell === s.cell && near(p.pos, s.at, 400)), `${s.stone} stands in ${s.cell} by the spot`);
    assert.match(code(scriptOn(db, s.stone).text), new RegExp(`${s.quest} ={1,2} ${s.ready} [\\s\\S]*Journal ${s.quest} 100\\s+Journal BM_Stones ${s.gift}\\s+set stones to \\( stones \\+ 1 \\)`, 'i'), s.stone);
    for (const [q, i] of [[s.quest, 100], ['bm_stones', s.gift]] as const) assert.equal(T[q]?.globals?.[String(i)]?.add?.['stones'], 1, `${q}:${i} hands on the count`);
  }
});

test('s1748: KarrodMovement is started by the King\'s line and has an order that means him', { skip: skip || skipWithout(scenarioFile('s1748')) }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(scenarioFile('s1748')!) as { KING: string; SCRIPT: string; INFO: { ask: string; duel: string } };
  assert.match(journeyText(), journeyRow('s1748'));
  const line = (id: string) => db.dials.get('fight my champion')?.infos.get(id);
  assert.equal(line(m.INFO.ask)?.actor, m.KING);
  assert.match(line(m.INFO.ask)!.result, new RegExp(`Journal TR_Champion 20[\\s\\S]*StartScript ${m.SCRIPT}`, 'i'));
  assert.match(line(m.INFO.duel)!.result, /KarrodFightStart to 3[\s\S]*TR_Champion 70/i);
  assert.match(code(db.scripts.get(m.SCRIPT) ?? ''), /\n\s*AiWander 0 0 0[^\n]*\n\s*karrod->StartCombat Player/i, 'the order without a ref stands right before the fight');
});

test('s1749: only the line that writes TR_KillGoblins 20 links the next topics at that stage, and the tables hand them on', { skip: skip || skipWithout(scenarioFile('s1749')) }, async () => {
  const { db, files } = await retail();
  const { scan, topicLinks } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { quests: Record<string, { topics?: Record<string, string[]> }> }; topicLinks: (db: unknown, i: unknown) => string[] };
  const m = await scenarioExports(scenarioFile('s1749')!) as { ROOM: string; FEDRIS: string; Q: string; ASK: { topic: string; info: string; stage?: number }[] };
  assert.match(journeyText(), journeyRow('s1749'));
  assert.ok(placesOf(db, m.FEDRIS).some((p) => p.cell === m.ROOM.toLowerCase()), 'Fedris stands in the start cell');
  const lines = m.ASK.map((a) => ({ ...a, line: db.dials.get(a.topic)?.infos.get(a.info) }));
  // The line HE answers with at that point, not only one that exists: his own "goblins" line stands before the city's (40).
  const F = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => Ans };
  const D = F.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const st = { journal: {} as Record<string, number>, globals: {}, items: {}, dead: {}, disposition: {}, funcs: { PCCrimeLevel: 0, SameSex: 1, 42: 100, 49: 0 } };
  for (const a of lines) {
    assert.equal(F.answer(D, { npc: m.FEDRIS, topic: a.topic, cell: m.ROOM.toLowerCase(), state: st }).info, a.info, `${m.FEDRIS} on "${a.topic}" at ${st.journal[m.Q] ?? 0}`);
    if (a.stage === undefined) { assert.doesNotMatch(a.line!.result, /journal/i, a.topic); continue; }
    assert.match(a.line!.result, new RegExp(`Journal TR_KillGoblins ${a.stage}\\b`, 'i'), a.topic);
    st.journal[m.Q] = a.stage;
  }
  const given = topicLinks(db, lines[1]!.line);
  for (const a of lines.slice(2)) assert.ok(given.includes(a.topic), `the 20 line links "${a.topic}"`);
  const T = scan(files).quests[m.Q]?.topics?.['20'] ?? [];
  for (const a of lines.slice(2)) assert.ok(T.includes(a.topic), `the tables hand "${a.topic}" on with 20`);
});
