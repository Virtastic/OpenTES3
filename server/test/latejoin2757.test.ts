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

/** KNOWN CASES: what a friend cannot finish alone after such a party, looked at one by one. They are printed by name, everything else fails; and so does
 *  a known case that no longer shows where it always did (`seen`): then take it off this list. */
const KNOWN: { line: string; seen: string; stands: RegExp; why: string }[] = [
  { line: 'bloodmoon', seen: 'bloodmoon, half-way', stands: /: bm_cariusgone stands at (-1|10|20|25|30) /,
    why: 'finding 1604: from BM_Draugr 100 on Tharsten only says goodbye, and then he is gone; alone in the original it is the same for who has not asked him by then' },
  { line: 'main quest', seen: 'main quest, from the first line', stands: /: b5_morvaynhort stands at 20 .*brara morvayn/,
    why: 'a diary entry: they are Hortator of House Redoran with the party (B5_RedoranHort), and Brara only says so from then on; the way on asks for the title alone' },
  { line: 'main quest', seen: 'main quest, from the first line', stands: /: b5_venimhort stands at 20 .*bolvyn venim/,
    why: 'a diary entry: Venim waits for that vote of Brara; he lives, and the duel for Archmaster stays open, but not the shorter way to it (finding 1604)' },
];
const known = (l: string): typeof KNOWN[number] | undefined => KNOWN.find((k) => l.startsWith(k.line) && k.stands.test(l));
/** Only what is not known counts. `ran`: the names of the lines whose friends have all been played. */
const unknown = (t: { diagnostic(m: string): void }, bad: string[], ran: string[] = []): string[] => {
  for (const l of bad) if (known(l)) t.diagnostic(`known case: ${l}. ${known(l)!.why}`);
  return [...bad.filter((l) => !known(l)), ...KNOWN.filter((k) => ran.includes(k.seen) && !bad.some((l) => l.startsWith(k.seen) && k.stands.test(l))).map((k) => `${k.seen}: ${k.stands} goes now, take it off the list of known cases`)];
};

/** The runner shows why a test failed only when the whole file has ended: a line that stands still is told as soon as it is known. */
const tell = (bad: string[], lines: string[]): void => { for (const l of lines) { bad.push(l); console.log(`${known(l) ? 'KNOWN CASE' : 'STANDS STILL'}: ${l}`); } };
const again = (t: { diagnostic(m: string): void }, how: string, what: string[]): void => t.diagnostic(`${how}: what they went back for alone: ${what.join(', ') || 'nothing'}`);

/** The plans take stages of other quests for granted; of a quest in the line itself nothing is handed out, so a quest that is shut for somebody shows. */
const said = (t: { diagnostic(m: string): void }, table: Awaited<ReturnType<typeof openTable>>): void => {
  const what = new Map<string, number>();
  for (const w of table.withheld) { const k = w.slice(w.indexOf(': ') + 2); what.set(k, (what.get(k) ?? 0) + 1); }
  t.diagnostic(`${table.withheld.size} stages of the line itself were not handed over`);
  for (const [k, n] of what) t.diagnostic(`not handed over, ${n} times: ${k}`);
};

test('a friend who joins half-way through a line can still finish all of it', { skip, timeout: 3_600_000 }, async (t) => {
  const { lines, table } = await opened();
  try {
    const bad: string[] = [];
    await Promise.all(lines.flatMap(([name, { before, after }]) => [
      table.lineAlone([...before, ...after]).then((why) => tell(bad, why.map((w) => `${name}, ${w}`))),
      ...[before.length, 0].map((join) => table.joinsLate([...before, ...after], join).then((r) => {
        const how = `${name}, ${join ? 'half-way' : 'from the first line'}`;
        t.diagnostic(`${how}: when they parted the friend was behind in ${JSON.stringify(r.stood)}`);
        again(t, how, r.again);
        tell(bad, r.bad.map((w) => `${how}, ${w}`));
      })),
    ]));
    said(t, table);
    assert.deepEqual(unknown(t, bad, lines.flatMap(([name]) => [`${name}, half-way`, `${name}, from the first line`])), []);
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
      again(t, `${name}, ${how}`, r.again);
      tell(bad, r.bad.map((w) => `${name}, ${how}, ${w}`));
      if (how === 'drops' && r.bad.every(known)) assert.ok(r.drops > 1, `${name}: nobody was ever away`);
    })));
    said(t, table);
    assert.deepEqual(unknown(t, bad), []);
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
      again(t, how, r.again);
      tell(bad, r.bad.map((w) => `${how}, ${w}`));
    })));
    said(t, table);
    assert.deepEqual(unknown(t, bad), []);
  } finally { await table.world.close(); }
});
