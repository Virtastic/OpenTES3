// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHAT A FRIEND GETS OUT OF A QUEST: exactly what the original hands to one player. Every plan that hands over something is
// played by a leader with a friend beside them, then with the friend gone over each step in turn (partydrops.ts); the friend
// plays what is left, alone. Whatever a line, a script's stage or party credit put into the friend's pack and no line took out again is counted, and
// compared with what the leader was handed and with what a stage a script writes hands over (phase-quests.json `items`:
// the model runs no script of the game, so the leader gets nothing there).
//   CAREER=<regex of quests> CAREER_LOG=<file>. Without it four quests; all plans at once (CAREER=.) take hours: run it in slices. Played so far: ^(da_|ms_|tt_) and ^(bm_|b5_), hh_replacedocs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openTable, skip } from './partydrops';

const LINES = process.env.CAREER ? new RegExp(process.env.CAREER, 'i') : /^(ms_whiteguar|ms_apologies|ms_scrollsales|tt_supplymonk)$/;
/** Handed in by the leader's line, while the friend whom party credit carries past it keeps the one it had given them: nothing is
 *  taken out of a pack unasked. */
const KEPT: Record<string, Record<string, number>> = { ms_crimsonplague: { p_cure_common_s: 2 }, ms_whiteguar: { 'amulet of ashamanu (unique)': 1 },
  ms_apologies: { p_cure_common_unique: 1 }, // the leader passes it on to Tarer for gold
  bm_bearhunt1: { bm_bearheart_unique: 1 }, bm_meadhall: { ingred_udyrfrykte_heart: 1 }, bm_retribution: { ingred_emerald_pinetear: 1 },
  bm_womanscorned: { expensive_ring_erna: 1 },
  ms_hentuspants: { common_pants_02_hentus: 1 }, ms_performers: { bk_playscript: 1 }, ms_scrollsales: { bk_nermarcnotes: 1 },
  tt_supplymonk: { food_kwama_egg_01: 4, potion_local_brew_01: 4 },
  // The plan spares Tymvaul (he gives his mantle) and kills him as well. A friend who was away then is owed the one on his body, and gets the one
  // he gives when they play it themselves (OT3-3433): one too many, nothing lost.
  bm_tymvaul: { 'mantle of woe': 1 } };
/** Not theirs yet, from which step gone: the death is not shared with somebody away in that moment. He stands in their own world, with the thing on
 *  him (finding 1560, "Left"). */
const STILL_ON_HIM: Record<string, Record<string, number>> = { bm_wildhunt: { key_hircine2: 69 } };
// The plan hands whoever plays both steps a second forged deed, to sell one to each traitor (the leader; a friend who was away for one of them
// and plays them alone). One player has one deed: a friend who was there all along is paid by one of the two.
const EITHER: Record<string, string[]> = { hh_replacedocs: ['amulet of domination', 'murdrum ring'] };
const lc = (s: unknown): string => String(s ?? '').toLowerCase();

test('a friend beside the leader is handed neither less nor more than one player gets', { skip, timeout: 3_600_000 }, async (t) => {
  const table = await openTable(LINES);
  const stages = JSON.parse(readFileSync(join(table.tables, 'phase-quests.json'), 'utf8')) as Record<string, { items?: Record<string, Record<string, number>> }>;
  const bad: string[] = [], stuck: string[] = [];
  let runs = 0;
  try {
    const todo = table.plans.flatMap((p) => [null, ...p.steps.keys()].map((k) => ({ p, k })));
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let j = todo.shift(); j; j = todo.shift()) {
        const { p, k } = j, own = stages[lc(p.id)]?.items ?? {}, script: Record<string, number> = {};
        for (const s of p.steps) if (s.act !== 'talk') for (const [i, n] of Object.entries(own[String(s.stage)] ?? {})) script[lc(i)] = (script[lc(i)] ?? 0) + n;
        const at = `${p.id}, ${k === null ? 'nobody gone' : `the friend gone over ${p.steps[k]!.stage ?? k}`}`;
        const left = await table.run(p, k, false, (lead, mate) => {
          runs++;
          const either = EITHER[lc(p.id)] ?? [], one = either.reduce((a, i) => a + (mate[i] ?? 0), 0);
          if (either.length > 0 && (one < 1 || (k === null && one > 1))) bad.push(`${at}: ${either.join(' or ')}: ${one}, not 1`);
          for (const i of new Set([...Object.keys(lead), ...Object.keys(mate)])) {
            if (/^gold_/.test(i) || either.includes(i)) continue;
            const all = lead[i] ?? 0, least = k !== null && STILL_ON_HIM[lc(p.id)]?.[i] === p.steps[k]!.stage ? 0 : all, most = all + (script[i] ?? 0), has = mate[i] ?? 0;
            if (has < least || has > most + (KEPT[lc(p.id)]?.[i] ?? 0)) bad.push(`${at}: ${i}: ${has}, not ${least}${most > least ? ` to ${most}` : ''}`);
          }
        }).catch((e: Error) => [`threw ${e.message.slice(0, 160)}`]);
        for (const why of left) stuck.push(`${at}: ${why}`);
      }
    }));
    t.diagnostic(`${table.plans.length} quests, ${runs} runs counted, ${stuck.length} not played to the end`);
    if (process.env.CAREER_LOG) writeFileSync(`${process.env.CAREER_LOG}.reward`, [...bad.sort(), '-- not played to the end', ...stuck.sort()].join('\n'));
    assert.equal(bad.length, 0, bad.slice(0, 20).join('\n'));
  } finally { await table.world.close(); }
});
