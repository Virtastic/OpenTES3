// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// What the plan tests of the scenarios made of parts (_parts.mjs runParts: s2365 on) have in common. A helper, not a test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { ROOT, code, dist, infoOf, journeyRow, journeyText, placesOf, scenarioExports, scenarioFile, type Db } from './sideplan';

export interface Parts {
  ORDER: number[]; EXTRA: number[]; CLAIMS: Record<string, string>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; LOOKS: Record<string, unknown>;
  NEEDS: Record<string, [string, string]>; timeoutMs: number; managedPeer: boolean; serverRules?: string;
}
/** Each part has a claim, a limit, a function and a place to look; it is played or waits for a mend that NEEDS names; no part takes the time of the next; JOURNEY.md has the row. */
export async function checkParts(id: string): Promise<Parts> {
  const m = await scenarioExports(scenarioFile(id)!) as unknown as Parts, all = [...m.ORDER, ...m.EXTRA].sort();
  assert.equal(new Set(all).size, all.length, 'no part twice');
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.PARTS, m.LOOKS]) assert.deepEqual(Object.keys(o).map(Number).sort(), all);
  for (const n of m.EXTRA) assert.ok(m.NEEDS[n], `${n} is left out: why?`);
  for (const n of Object.keys(m.NEEDS)) assert.ok(all.includes(Number(n)), `${n} is no part`);
  markersAreCode(m);
  for (const [f, text] of Object.values(m.NEEDS)) assert.ok(f && text && !/^\s*(\/\/|Finding \d)/.test(text), `${text}: a comment`);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  srcMatch(journeyText(), journeyRow(id), 'JOURNEY.md has the row');
  return m;
}
/** The line `info` of `topic` is `actor`'s and writes `quest` `stage`. */
export function lineWrites(db: Db, topic: string, info: string, actor: string, quest: string, stage: number): void {
  const i = infoOf(db, topic, info);
  assert.ok(i, `${topic} ${info}`);
  assert.equal(i.actor?.toLowerCase(), actor);
  srcMatch(code(i.result), new RegExp(`Journal,?\\s*"?${quest}"?,?\\s*${stage}\\b`, 'i'));
}
/** A marker of NEEDS (_parts.mjs inTree) is code: a reworded comment must not take a part out of the sweep. In the file it is on a line that is no comment; checked where the mend is there. */
export function markersAreCode(m: Pick<Parts, 'ORDER' | 'NEEDS'>): void {
  for (const n of m.ORDER) {
    const w = m.NEEDS[n];
    if (w) assert.ok(readFileSync(join(ROOT, w[0]), 'utf8').split('\n').some((l) => l.includes(w[1]) && !/^\s*(\/\/|\/?\*|--)/.test(l)), `${n}: "${w[1]}" is only in a comment of ${w[0]}`);
  }
}
/** The line `info`, under whatever topic or greeting: it is `actor`'s and writes `quest` `stage`. */
export function saysAndWrites(db: Db, info: string, actor: string, quest: string, stage: number): void {
  const i = [...db.dials.values()].map((d) => d.infos.get(info)).find((x) => x !== undefined);
  assert.ok(i, info);
  assert.equal(i.actor?.toLowerCase(), actor);
  srcMatch(code(i.result), new RegExp(`Journal,?\\s*"?${quest}"?,?\\s*${stage}\\b`, 'i'));
}
/** Somebody's line or some script writes `quest` `stage`. */
export function stageIsWritten(db: Db, quest: string, stage: number): void {
  const re = new RegExp(`Journal,?\\s*"?${quest}"?,?\\s*${stage}\\b`, 'i');
  const said = [...db.dials.values()].some((d) => [...d.infos.values()].some((i) => re.test(code(i.result))));
  assert.ok(said || [...db.scripts.values()].some((s) => re.test(code(s))), `${quest} ${stage} is written nowhere`);
}
/** `who` is placed once, in `cell`, within `near` units of `at`. */
export function standsAt(db: Db, who: string, cell: string, at: number[], near = 90): void {
  const [home, more] = placesOf(db, who);
  assert.ok(home && !more && home.cell === cell.toLowerCase() && dist(home.pos!, { x: at[0]!, y: at[1]!, z: at[2]! }) < near, `${who} at ${home?.cell} ${home?.pos}`);
}
