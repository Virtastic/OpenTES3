// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1039: s1722-s1724 play each vampire clan's first contract for two players. A run costs a bake and an hour of two
// browsers, so this walks them without one: on the retail masters (skipped without them) every line a scenario clicks is
// the line the game's own filters pick for a vampire of that clan at that point, starting from an empty journal, with
// each INFO's result (Journal, AddItem, RemoveItem) applied before the next. That is also the proof, on the data, that
// ONE player can finish each contract by dialogue and the named kill alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(DIR, '_vampclan.mjs')) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const retail = skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata');
const FILES = [
  ['s1722-quarra-clan-first-contract.mjs', 3, 120], ['s1723-berne-clan-first-contract.mjs', 2, 50], ['s1724-aundae-clan-first-contract.mjs', 1, 120],
] as const;

type Choice = { n: number; expectInfo: string };
type Step = { act: string; quest: string; stage: number; npc?: string; cell?: string; topic?: string | null; expectInfo?: string; choices?: Choice[]; more?: { topic: string; expectInfo: string }[]; script?: string; seams: { k: string; npc?: string; cell?: string; id?: string; n?: number }[] };
type Scenario = { STEPS: Step[]; CELLS: Record<string, { name: string; via?: string }>; WATCH: string[]; default: unknown };
type State = { journal: Record<string, number>; globals: Record<string, number>; items: Record<string, number>; dead: Record<string, number>; funcs: Record<string, number>; disposition: number; choice?: number };
type Answer = { info: string | null; text?: string; result?: string; unsure: unknown[] };

test('OT3-1039: the clan scenarios have unique ids, the skeleton, reachable cells and a JOURNEY.md row', { skip }, async () => {
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  const all = readdirSync(DIR).filter((f) => /^s\d+-/.test(f));
  for (const [f] of FILES) {
    const id = f.split('-')[0]!;
    assert.deepEqual(all.filter((x) => x.startsWith(`${id}-`)), [f], `${id} is unique`);
    assert.match(journey, new RegExp(`^\\| ${id} \\| ${f.replace(/\./g, '\\.')} \\|`, 'm'), `JOURNEY.md has the ${id} row`);
    const m = await import(join(DIR, f)) as Scenario;
    assert.equal(typeof m.default, 'function', f);
    for (const s of m.STEPS) {
      assert.ok(m.WATCH.includes(s.quest), `${f}: ${s.quest} is watched`);
      for (const c of [s.cell, ...s.seams.map((x) => x.cell)]) if (c) assert.ok(m.CELLS[c]?.name, `${f}: no CELLS entry for "${c}"`);
    }
  }
});

/** What a result does to the character: Journal, Player->AddItem, Player->RemoveItem. */
function apply(state: State, result: string) {
  for (const line of result.split(/\r?\n/)) {
    const j = /^\s*journal[\s,]+"?([\w ]+?)"?[\s,]+(\d+)/i.exec(line);
    if (j) state.journal[j[1]!.toLowerCase()] = Math.max(state.journal[j[1]!.toLowerCase()] ?? 0, Number(j[2]));
    const i = /^\s*"?player"?\s*->\s*(add|remove)item[\s,]+"?([\w ]+?)"?[\s,]+(\d+)/i.exec(line);
    if (i) state.items[i[2]!.toLowerCase()] = Math.max(0, (state.items[i[2]!.toLowerCase()] ?? 0) + (i[1]!.toLowerCase() === 'add' ? 1 : -1) * Number(i[3]));
  }
}

for (const [file, clan, last] of FILES) {
  test(`OT3-1039 on the retail masters: ${file} walks its contract from an empty journal to ${last}`, { skip: retail }, async () => {
    const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
    const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as {
      loadDialogue: (f: string[]) => { scripts: Map<string, string> }; answer: (db: unknown, q: object) => Answer };
    const { STEPS } = await import(join(DIR, file)) as Scenario;
    const db = loadDialogue(defaultContentList(MW!));
    const state: State = { journal: {}, globals: { pcvampire: 1, vampclan: clan }, items: {}, dead: {}, funcs: { PCVampire: 1 }, disposition: 50 };
    const ask = (s: Step, topic: string, choice?: number) => answer(db, { npc: s.npc, topic, cell: s.cell, state: { ...state, choice } });
    let heard = ''; // every line said to the player so far: a topic is known, and offered, once a line has named it
    for (const s of STEPS) {
      const at = `${s.quest} ${s.stage}`;
      for (const x of s.seams) {
        if (x.k === 'dead') state.dead[x.npc!] = 1;
        if (x.k === 'item') state.items[x.id!] = Math.max(state.items[x.id!] ?? 0, x.n ?? 1);
      }
      if (s.act === 'script') {
        const src = [...db.scripts].find(([id]) => id.toLowerCase() === s.script)?.[1] ?? '';
        const text = typeof src === 'string' ? src : String((src as { text?: string }).text ?? '');
        assert.match(text, new RegExp(`OnDeath\\s*==\\s*1[\\s\\S]*Journal\\s+"?${s.quest}"?\\s+${s.stage}`, 'i'), `${s.script} writes ${at} on the death`);
        state.journal[s.quest] = s.stage;
        continue;
      }
      const hello = ask(s, 'greeting');
      heard += `\n${hello.text ?? ''}`.toLowerCase();
      if (s.topic === null) assert.equal(hello.info, s.expectInfo, `${at}: the greeting`);
      else {
        assert.ok(hello.info, `${at}: ${s.npc} greets a vampire of the clan`);
        assert.doesNotMatch(hello.result ?? '', /goodbye/i, `${at}: ${s.npc}'s greeting ends the talk`);
        apply(state, hello.result ?? '');
      }
      let r = s.topic === null ? hello : ask(s, s.topic!);
      assert.equal(r.info, s.expectInfo, `${at}: "${s.topic}"`);
      assert.deepEqual(r.unsure, [], `${at}: every filter before it was judged`);
      apply(state, r.result ?? '');
      heard += `\n${r.text ?? ''}`.toLowerCase();
      for (const c of s.choices ?? []) {
        assert.match(r.result ?? '', /choice/i, `${at}: a menu opens`);
        r = s.topic === null ? ask(s, 'greeting', c.n) : ask(s, s.topic!, c.n);
        assert.equal(r.info, c.expectInfo, `${at}: choice ${c.n}`);
        apply(state, r.result ?? '');
        heard += `\n${r.text ?? ''}`.toLowerCase();
      }
      for (const m of s.more ?? []) {
        assert.doesNotMatch(r.result ?? '', /goodbye/i, `${at}: still talking before "${m.topic}"`);
        // converse() closes the talk to teach a topic nobody named, and a speaker who talks once (Sinyaramen) then only says goodbye.
        assert.ok(heard.includes(m.topic), `${at}: no line named "${m.topic}" before it is asked`);
        r = ask(s, m.topic);
        assert.equal(r.info, m.expectInfo, `${at}: "${m.topic}"`);
        apply(state, r.result ?? '');
        heard += `\n${r.text ?? ''}`.toLowerCase();
      }
      assert.equal(state.journal[s.quest], s.stage, `${at}: the journal the lines leave`);
    }
    assert.equal(state.journal[STEPS[0]!.quest], last);
  });
}

test('OT3-1039 on the retail masters: the one Quarra potion is a quest item, so every character finds one in the barrel', { skip: retail }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { newState, collect, finish } = await import('../tools/quest-items.mjs' as string) as { newState: () => unknown; collect: (s: unknown, r: unknown) => void; finish: (s: unknown) => { questItems: string[]; questContainers: Record<string, string[]> } };
  const { readRecords } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<unknown> };
  const { POTION, BARREL } = await import(join(DIR, 's1723-berne-clan-first-contract.mjs')) as { POTION: string; BARREL: { rec: string } };
  const st = newState();
  for (const f of defaultContentList(MW!)) for (const r of readRecords(f)) collect(st, r);
  const out = finish(st);
  assert.ok(out.questItems.includes(POTION), `${POTION} never depletes`);
  assert.ok((out.questContainers[BARREL.rec] ?? []).includes(POTION), `${BARREL.rec} holds it`);
});
