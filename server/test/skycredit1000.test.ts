// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1000: two friends finish the main quest side by side. EndGame writes C3_DestroyDagoth 20 on the
// engine of the one who struck the Heart and clears the sky of Red Mountain there (ModRegion, ChangeWeather).
// The other is credited with the stage and the end of the Blight, and kept the blight storms for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Quests, type QuestCtx } from '../src/core/quests';
import { WeatherRegions } from '../src/core/weather';
import type { PlayerDoc } from '../src/persist/playerstore';
import type { Player, Roster } from '../src/core/players';
// @ts-expect-error -- an untyped .mjs tool
import { parseScript, scan } from '../tools/scan-quests.mjs';
import { buildEffectTables } from '../src/phase/effectcheck';

const RED = 'red mountain region';
const CLEAR = [50, 50, 0, 0, 0, 0, 0, 0];

function world(sky: Record<string, unknown> | undefined, mode: 'character' | 'shared' = 'character') {
  const tables = buildEffectTables({}, { mq: { stages: [5, 10, 20], ...(sky ? { sky } : {}) } });
  const names = ['ann', 'bob', 'cat'];
  const docs = new Map<string, PlayerDoc>(names.map((n) => [n, { journal: n === 'cat' ? {} : { MQ: 10 } } as unknown as PlayerDoc]));
  const sent: Array<[string, string, any]> = [];
  const list = names.map((n, i) => ({ id: i + 1, name: n, accountKey: n, charId: n, rank: 0, inWorld: true, cellKey: 'the chamber', lastInputAt: Date.now(),
    peer: { sendEvent: (e: string, b: unknown) => void sent.push([n, e, b]) } }) as unknown as Player);
  const roster = { inWorld: () => list, get: (id: number) => list.find((p) => p.id === id), activeForAccount: (a: string) => list.find((p) => p.accountKey === a) } as unknown as Roster;
  const players = { getCached: (id: string) => docs.get(id), update: (id: string, fn: (d: PlayerDoc) => void) => fn(docs.get(id)!) };
  const weather = new WeatherRegions({ roster, weather: {}, save: () => {}, mode: () => mode, docs: players });
  const quests = new Quests({
    roster, players, cells: { worldM7: () => ({ time: { day: 1, month: 1, year: 427, hour: 9 } }) },
    partyMembers: () => names, partyCreditRule: () => 'adjacent', questStages: (q: string) => tables.questStages.get(q) ?? [],
    stageSky: (q: string, i: number) => (tables as any).stageSky?.get(`${q}:${i}`),
    creditSky: (m: Player, rows: any) => (weather as any).creditSky(m, rows),
  } as unknown as QuestCtx);
  const write = (n: string, idx: number): void => void quests.handleEvent(list.find((p) => p.name === n)!, 'JournalEntry', new Map<string, unknown>([['questId', 'MQ'], ['index', idx]]) as never);
  return { write, docs, told: (n: string) => sent.filter(([who, e]) => who === n && e === 'WeatherOverrides').map(([, , b]) => b), weather, by: (n: string) => list.find((p) => p.name === n)! };
}
const SKY = { 20: [{ region: RED, chances: CLEAR, current: 0 }] };

test('the scanner lists the sky a stage\'s script gives with it', () => {
  const p = parseScript('begin X\njournal MQ 20\nModRegion "Red Mountain Region" 50 50 0 0 0 0 0 0\nChangeWeather "Red Mountain Region" 0\nend');
  assert.deepEqual(p.skies, [{ quest: 'mq', index: 20, sky: [{ region: RED, chances: CLEAR, current: 0 }] }]);
});

test('a friend credited with the stage has its sky, on the record and told at once', () => {
  const w = world(SKY);
  w.write('ann', 20);
  const o = w.docs.get('bob')!.weatherOverrides;
  assert.deepEqual(o?.modRegions?.[RED], CLEAR, `bob's own sky: ${JSON.stringify(o)}`);
  assert.equal(o?.weather?.[RED]?.current, 0, 'and it clears now, not at the next roll');
  assert.deepEqual(w.told('bob').at(-1)?.modRegions, { [RED]: CLEAR });
  assert.equal(w.docs.get('cat')!.weatherOverrides, undefined, 'one the stage was not credited to keeps their own sky');
});

test('their own later run of the script adds no second entry under another spelling', () => {
  const w = world(SKY);
  w.write('ann', 20);
  w.weather.handleModRegion(w.by('bob'), new Map<string, unknown>([['region', 'Red Mountain Region'], ['chances', new Map(CLEAR.map((c, i) => [i + 1, c]))]]) as never);
  assert.deepEqual(Object.keys(w.docs.get('bob')!.weatherOverrides!.modRegions!), [RED]);
});

test('with one sky for the world nothing is written on the friend', () => {
  const w = world(SKY, 'shared');
  w.write('ann', 20);
  assert.equal(w.docs.get('bob')!.weatherOverrides, undefined);
});

const D = process.env.OMW_MWDATA ?? join(fileURLToPath(new URL('../../', import.meta.url)), 'play', 'mwdata');
const ESM = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(D, f));
test('retail: the end of the Blight and the ash storm of Mournhold are the two stages with a sky', { skip: !ESM.every((f) => existsSync(f)) && 'retail masters absent' }, () => {
  const quests = scan(ESM).quests as Record<string, { sky?: Record<string, unknown> }>;
  const got = Object.fromEntries(Object.entries(quests).filter(([, q]) => q.sky).map(([id, q]) => [id, q.sky]));
  assert.deepEqual(got, {
    c3_destroydagoth: { 20: [{ region: RED, chances: CLEAR, current: 0 }] },
    tr_showpower: { 95: [{ region: 'mournhold region', chances: [0, 0, 0, 0, 0, 0, 100, 0], current: 6 }] },
  });
});
