// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2363 (finding 1550) without a browser: the lines, scripts and places it stands on are the retail files', and the server's table has both rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { RUNS_WHILE } from '../src/core/stuckrepair';
import { MW, code, infoOf, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

interface Scen {
  HALL: { cell: string; via: string; giver: string; quest: string; paid: number; built: number; sent: number; script: string; topic: string; info: string; days: number; foreman: string; wall: string; site: { cell: string } };
  ESTATE: { cell: string; quest: string; back: number; led: number; chosen: number; built: number; script: string }; EXTRA: number[];
  ORDER: number[]; CLAIMS: Record<string, string>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; timeoutMs: number; managedPeer: boolean; serverRules: string;
}

const file = scenarioFile('s2363'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const journal = (q: string, n: number): RegExp => new RegExp(`Journal,?\\s*"?${q}"?,?\\s*${n}\\b`, 'i');

test('s2363: which parts are played, and for how long', { skip: gone }, async () => {
  const m = await load(), all = [...m.ORDER, ...m.EXTRA].sort();
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.PARTS]) assert.deepEqual(Object.keys(o).map(Number).sort(), all);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  srcMatch(m.serverRules, m.ORDER.includes(155002) ? /scriptClasses = true[\s\S]*\[persist\]\s*stuckJournal = "report"/ : /scriptClasses = true/);
  srcMatch(journeyText(), journeyRow('s2363'), 'JOURNEY.md has the row');
});

test('s2363: the login starts both scripts at the steps it plays', { skip: gone }, async () => {
  const { HALL: H, ESTATE: E } = await load(), ask = { global: () => 0, stage: () => 0, heard: () => false, takenTo: () => undefined };
  for (const [script, quest, i] of [[H.script, H.quest, H.paid], [E.script, E.quest, E.chosen]] as const)
    assert.ok(RUNS_WHILE.some((r) => r.script === script && r.quest === quest && r.at(i, ask)), `${script} at ${quest} ${i}`);
});

test('s2363: the people, the wall and the anchors are where it looks for them', { skip }, async () => {
  const { HALL: H } = await load(), { db } = await retail();
  for (const [rec, cell] of [[H.giver, H.cell], [H.via, H.cell], [H.foreman, H.site.cell], [H.wall, H.site.cell]] as const)
    assert.ok(placesOf(db, rec).some((p) => p.cell === cell.toLowerCase()), `${rec} in ${cell}`);
});

test('s2363: the script writes the step and the building stands by it', { skip }, async () => {
  const { HALL: H } = await load(), { db } = await retail(), s = code(String(db.scripts.get(H.script) ?? ''));
  const [, more] = /daysPassed > (\d+)/i.exec(s) ?? [];
  assert.ok(Number(more) < H.days, `it counts ${more} days`);
  srcMatch(s, new RegExp(`Journal "?${H.quest}"? ${H.built}\\s*set Stronghold to 1`, 'i'));
  srcMatch(code(scriptOn(db, H.foreman).text), /Stronghold == 1 \)\s*Enable/i);
  srcMatch(code(scriptOn(db, H.wall).text), /Stronghold > 0/i);
  const i = infoOf(db, H.topic, H.info);
  assert.ok(i, H.info);
  assert.equal(i.actor?.toLowerCase(), H.giver);
  srcMatch(code(i.result), journal(H.quest, H.sent));
});

test("s2363: the estate's script waits for a number that only the lost line writes", { skip }, async () => {
  const { ESTATE: E } = await load(), { db } = await retail(), s = code(String(db.scripts.get(E.script) ?? ''));
  if (!s) return; // without Bloodmoon
  srcMatch(s, /done == 1 \)[\s\S]*"Aldam Berendus"\.factorestate == 1/i);
  const by = [...db.dials.values()].flatMap((d) => [...d.infos.values()]).filter((x) => /factorestate to [123]/i.test(x.result));
  assert.ok(by.length > 0 && by.every((x) => new RegExp(`Journal,?\\s*"?${E.quest}"?,?\\s*${E.chosen}\\b`, 'i').test(code(x.result))), 'the line that chooses is the line of the step');
});

test('s2363: from the step the estate goes back to, Aldam comes along and asks again', { skip }, async () => {
  const { ESTATE: E } = await load(), { db } = await retail();
  const s1460 = await scenarioExports(scenarioFile('s1460')!) as unknown as { LINES: { npc: string; topic?: string; choice?: number; info: string; state: { journal: Record<string, number> } }[] };
  if (!db.scripts.get(E.script)) return; // without Bloodmoon
  const all = [...db.dials.values()].flatMap((d) => [...d.infos.entries()]);
  const result = (choice: number, at: number): string => {
    const l = s1460.LINES.find((x) => x.choice === choice && x.state.journal[E.quest] === at);
    assert.ok(l, `choice ${choice} at ${at}`);
    return code(all.find(([id, i]) => id === l.info || (i as { id?: string }).id === l.info)?.[1].result ?? '');
  };
  srcMatch(result(1, E.back), journal(E.quest, E.led));
  srcMatch(result(3, E.led), journal(E.quest, E.chosen));
  srcMatch(result(3, E.led), /factorestate to 1/i);
});
