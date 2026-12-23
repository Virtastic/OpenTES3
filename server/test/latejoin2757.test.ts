// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2757: A FRIEND WHO JOINS HALF-WAY THROUGH A LINE (partydrops.ts joinsLate): the main quest at Caius's third order, the Mages
// Guild at Edwinna, Tribunal at the door of the Clockwork City, Bloodmoon at the Skaal's test. The leader has played it that far alone.
// The friend has played none of it, goes along to the end, then goes back and plays the whole line alone: is anything out of reach?
// And the same with a friend who is there from the first line on: together from start to finish, up to Dagoth Ur, Sotha Sil and Hircine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, skip, type Leg } from './partydrops';

const all = (...ids: string[]): Leg[] => ids.map((id) => ({ id }));
const LINES: Record<string, { before: Leg[]; after: Leg[] }> = {
  'main quest': {
    before: all('a1_1_findspymaster', 'a1_2_antabolisinformant', 'a1_4_muzgobinformant'),
    after: [{ id: 'a1_v_vivecinformants', to: 1 }, ...all('a1_6_addhiranirrinformant', 'a1_7huleeyainformant', 'a1_10_mehramilo', 'a1_v_vivecinformants', 'a1_11_zainsubaniinformant',
      'a2_1_meetsulmatuul', 'a2_2_6thhouse', 'a2_3_corpruscure', 'a2_4_milogone', 'a2_6_incarnate', 'b1_unifyurshilaku', 'b2_ahemmusasafe', 'b3_zainabbride', 'b4_killwarlovers',
      'b5_ramoranhort'), { id: 'b5_morvaynhort', to: 20 }, ...all('b5_llethrihort', 'b5_arobarhort', 'b5_sarethihort', 'b5_morvaynhort', 'b5_venimhort', 'b5_redoranhort',
      'b6_curiohort', 'b6_omanihort', 'b6_uleshort', 'b6_berohort', 'b6_ynglinghort', 'b6_hlaaluhort',
      'b7_aryonhort', 'b7_baladashort', 'b7_drathahort', 'b7_theranahort', 'b7_nelothhort', 'b7_gothrenhort', 'b7_telvannihort',
      'b8_all_hortator', 'b8_all_nerevarine', 'b8_meetvivec', 'c3_destroydagoth')],
  },
  'mages guild': {
    before: all('mg_bcshrooms', 'mg_sabotage', 'mg_flowers', 'mg_stolenreport', 'mg_paydues', 'mg_joinus', 'mg_stopcompetition', 'mg_escortscholar2'),
    after: all('mg_nchuleftbook', 'mg_potion', 'mg_escortscholar1', 'mg_stealbook', 'mg_apprentice', 'mg_dwarves', 'mg_science', 'mg_excavation', 'mg_mzuleft', 'mg_bethamez',
      'mg_vampvol2', 'mg_wisewoman', 'mg_killnecro1', 'mg_soulgem2'),
  },
  tribunal: {
    // Almalexia receives nobody before the Mazed Band is found, and Mournhold is attacked the day after she has it. She talks of the missing hand again after Bamz-Amschend.
    before: [...all('tr_dbattack', 'tr_killgoblins', 'tr_shrinedead', 'tr_mazedband', 'tr_mhattack', 'tr_bamz', 'tr_missinghand_02', 'tr_assassins'), { id: 'tr_champion', to: 100 }, ...all('tr_showpower', 'tr_blade')],
    after: all('tr_sothasil', 'tr_champion'),
  },
  bloodmoon: {
    before: [...all('bm_rumors'), { id: 'bm_smugglers', to: 40 }, ...all('bm_morale', 'bm_smugglers'), { id: 'bm_cariusgone', to: 20 }],
    after: all('bm_stones', 'bm_trees', 'bm_earth', 'bm_water', 'bm_beasts', 'bm_sun', 'bm_wind', 'bm_cariusgone', 'bm_trial', 'bm_draugr', 'bm_ceremony1', 'bm_bearhunt1', 'bm_frostgiant1', 'bm_frostgiant2', 'bm_wildhunt'),
  },
};
const ONLY = process.env.LATE_LINE; // part of a line's name

const opened = async () => {
  const lines = Object.entries(LINES).filter(([name]) => !ONLY || name.includes(ONLY));
  const ids = new Set(lines.flatMap(([, l]) => [...l.before, ...l.after].map((x) => x.id)));
  return { lines, table: await openTable(new RegExp(`^(${[...ids].join('|')})$`, 'i'), undefined, true) };
};

test('a friend who joins half-way through a line can still finish all of it', { skip, timeout: 3_600_000 }, async (t) => {
  const { lines, table } = await opened();
  try {
    const bad: string[] = [];
    await Promise.all(lines.flatMap(([name, { before, after }]) => [
      table.lineAlone([...before, ...after]).then((why) => bad.push(...why.map((w) => `${name}, ${w}`))),
      ...[before.length, 0].map((join) => table.joinsLate([...before, ...after], join).then((r) => {
        const how = `${name}, ${join ? 'half-way' : 'from the first line'}`;
        t.diagnostic(`${how}: when they parted the friend was behind in ${JSON.stringify(r.stood)}`);
        bad.push(...r.bad.map((w) => `${how}, ${w}`));
      })),
    ]));
    assert.deepEqual(bad, []);
  } finally { await table.world.close(); }
});

// A party of three from the first line on. One of them logs out in the middle of a quest and is back a stage or two later, over and over;
// or the leader leaves for good half-way and the second one leads on.
test('three friends: one drops out and comes back, or the leader leaves for good', { skip, timeout: 3_600_000 }, async (t) => {
  const { lines, table } = await opened();
  try {
    const bad: string[] = [];
    await Promise.all(lines.flatMap(([name, { before, after }]) => (['drops', 'leader leaves'] as const).map(async (how) => {
      const line = [...before, ...after], r = await table.threeFriends(line, how, line.length >> 1);
      t.diagnostic(`${name}, ${how}${how === 'drops' ? ` ${r.drops} times` : ` before ${line[line.length >> 1]!.id}`}: when they parted somebody was behind in ${JSON.stringify(r.stood)}`);
      bad.push(...r.bad.map((w) => `${name}, ${how}, ${w}`));
      if (how === 'drops' && r.bad.length === 0) assert.ok(r.drops > 1, `${name}: nobody was ever away`);
    })));
    assert.deepEqual(bad, []);
  } finally { await table.world.close(); }
});

// LATE_LEAVES=12: the leader leaves for good in the middle of a quest, at that many places of each line.
test('the leader leaves in the middle of a quest and never comes back', { skip: skip || !process.env.LATE_LEAVES, timeout: 7_200_000 }, async (t) => {
  const { lines, table } = await opened(), many = Number(process.env.LATE_LEAVES);
  try {
    const bad: string[] = [];
    await Promise.all(lines.flatMap(([name, { before, after }]) => Array.from({ length: many }, async (_, k) => {
      const line = [...before, ...after], at = Math.floor(((k + 0.5) * line.length) / many), mid = 1 + (k % 4);
      const r = await table.threeFriends(line, 'leader leaves', at, mid), how = `${name}, the leader gone in ${line[at]!.id} before step ${mid + 1}`;
      t.diagnostic(`${how}: when they parted somebody was behind in ${JSON.stringify(r.stood)}`);
      bad.push(...r.bad.map((w) => `${how}, ${w}`));
    })));
    assert.deepEqual(bad, []);
  } finally { await table.world.close(); }
});
