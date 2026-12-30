// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// What the plan tests of the short errands for two (s2382 on, _errand.mjs) have in common. A helper, not a test.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, placesOf, scriptOn, type Db, type Info } from './sideplan';

export type Place = { cell: string; at: number[]; door: string; who?: string; stands?: number[] };
/** Each place: a door to jump from is in the room, and who is looked for stands there, once in the world, within reach of the free spot. */
export function checkPlaces(db: Db, places: Record<string, Place>, far: string[] = []): void {
  for (const [name, p] of Object.entries(places)) {
    const cell = p.cell.toLowerCase();
    if (p.door) assert.ok(placesOf(db, p.door).some((x) => x.cell === cell), `${name}: no ${p.door} in "${p.cell}"`);
    if (!p.who) continue;
    const [home, more] = placesOf(db, p.who);
    assert.ok(home && !more, `${name}: ${p.who} is placed ${more ? 'more than once' : 'nowhere'}`);
    assert.equal(home.cell, cell, `${name}: ${p.who}`);
    const [x, y, z] = p.stands as [number, number, number], [ax, ay, az] = p.at as [number, number, number];
    assert.ok(dist(home.pos!, { x, y, z }) < 3, `${name}: ${p.who} stands at ${home.pos}`);
    if (!far.includes(name)) assert.ok(Math.hypot(ax - x, ay - y) < 200 && Math.abs(az - z) < 40, `${name}: the spot is ${Math.round(Math.hypot(ax - x, ay - y))} away`);
  }
}
/** The line `info`, wherever it is said. */
export function line(db: Db, info: string): Info {
  const i = [...db.dials.values()].map((d) => d.infos.get(info)).find((x) => x !== undefined);
  assert.ok(i, `no line ${info}`);
  return i;
}
/** `info` is `who`'s (or, with null, a line of many) and its result matches each of `res`. */
export function says(db: Db, info: string, who: string | null, ...res: RegExp[]): Info {
  const i = line(db, info);
  assert.equal(i.actor?.toLowerCase() || null, who, info);
  for (const re of res) srcMatch(code(i.result), re, info);
  return i;
}
export const writes = (quest: string, stage: number): RegExp => new RegExp(`Journal,?\\s*"?${quest}"?,?\\s*${stage}\\b`, 'i');
/** The test of `info` whose name is `name` (a person's death, a thing, a journal), if it has one. */
export const asks = (i: Info, name: string): Info['conds'][number] | undefined => i.conds.find((c) => c.name.toLowerCase() === name.toLowerCase());

export type Said = { topic?: string; choice?: number; greets?: string; expectInfo?: string };
export type Traveller = { who: string; cell: string; stands: number[]; quest: string; follows?: number; asks: Said[] };
/** A traveller stands once in the world where the scenario goes; every line of the talk is theirs; the last one writes the stage and has them follow the player. */
export function checkTraveller(db: Db, w: Traveller, last = w.asks.at(-1)!): void {
  const [home, more] = placesOf(db, w.who);
  assert.ok(home && !more, `${w.who} is placed ${more ? 'more than once' : 'nowhere'}`);
  assert.equal(home.cell, w.cell.toLowerCase(), w.who);
  assert.ok(dist(home.pos!, { x: w.stands[0]!, y: w.stands[1]!, z: w.stands[2]! }) < 3, `${w.who} stands at ${home.pos}`);
  for (const s of w.asks) says(db, (s.expectInfo ?? s.greets)!, w.who);
  if (w.follows !== undefined) says(db, (last.expectInfo ?? last.greets)!, w.who, writes(w.quest, w.follows), /AiFollow(Cell)?,?\s*Player/i);
}
/** The script on `who` writes each of `stages` of `quest`. */
export function scriptWrites(db: Db, who: string, quest: string, ...stages: number[]): string {
  const text = code(scriptOn(db, who).text);
  for (const n of stages) srcMatch(text, writes(quest, n), `the script of ${who}`);
  return text;
}
type Rec = { type: string; subs: [string, Buffer][] };
/** The records of Morrowind.esm, and the name of the exterior cell `x,y` in it. */
export async function records(): Promise<{ all: () => Iterable<Rec>; nameOf: (cell: string) => string }> {
  const { readRecords, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<Rec>; zstr: (b?: Buffer) => string };
  const all = () => readRecords(join(MW!, 'Morrowind.esm')), names = new Map<string, string>();
  for (const r of all()) {
    const d = r.type === 'CELL' ? r.subs.find(([k]) => k === 'DATA')?.[1] : undefined;
    if (d && !(d.readUInt32LE(0) & 1)) names.set(`${d.readInt32LE(4)},${d.readInt32LE(8)}`, zstr(r.subs.find(([k]) => k === 'NAME')?.[1]).toLowerCase());
  }
  return { all, nameOf: (cell) => names.get(cell) ?? '' };
}
/** Where a scenario begins to jump from (_errand.mjs placeIn) is in the cell, once, and two players land in that cell. */
export function checkWays(db: Db, places: Record<string, { cell: string; at: number[]; via: string; dx: number }>): void {
  for (const [name, p] of Object.entries(places)) {
    assert.equal(placesOf(db, p.via).filter((x) => x.cell === p.cell.toLowerCase()).length, 1, `${name}: ${p.via} in "${p.cell}"`);
    if (/^-?\d+,-?\d+$/.test(p.cell)) for (const x of [p.at[0]!, p.at[0]! + p.dx]) assert.equal(`${Math.floor(x / 8192)},${Math.floor(p.at[1]! / 8192)}`, p.cell, name);
  }
}
