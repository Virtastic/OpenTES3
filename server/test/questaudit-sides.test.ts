// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The quest audit of friends on opposite sides (docs/quest-audit/opposite-sides.md): a quest of one of them wants
// somebody dead who still has something to say to the other. Over the retail tables, with the server's own rule
// (content-table.ts storyGoesOnWith, finding 1180). Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables } from '../src/phase/effectcheck';

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
const skip = mw ? false : 'no retail Morrowind.esm + Tribunal.esm + Bloodmoon.esm under play/mwdata';

/* eslint-disable @typescript-eslint/no-explicit-any */
let loaded: Promise<{ t: any; table: ContentTable }> | undefined;
const data = (): Promise<{ t: any; table: ContentTable }> => (loaded ??= (async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const { scan } = await import('../tools/scan-quests.mjs');
  const t = scan(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f)));
  const table = ContentTable.defaults();
  table.effectTables = buildEffectTables(t.refEffects, t.quests);
  table.setStoryKills(t.storyKills);
  table.setStoryTalk(t.talk);
  return { t, table };
})());

// [who dies, the killer's quest and stage, the friend's quest and stage (0 = not begun)]
type Row = [string, string, number, string, number];
const OPPOSITE: Row[] = [
  // Fighters Guild against Thieves Guild
  ['aengoth', 'fg_killbosses', 10, 'tg_masterhelm', 10], ['big helende', 'fg_killbosses', 10, 'tg_grandmasterretort', 10], ['habasi', 'fg_killbosses', 10, 'tg_diamonds', 10],
  ['stacey', 'fg_bigbosses', 10, 'tg_killhardheart', 10], ['persius mercius', 'tg_enemyparley', 10, 'fg_killcronies', 10], ['sjoring hard-heart', 'tg_killhardheart', 10, 'fg_killbosses', 10],
  ['eydis fire-eye', 'fg_killcronies', 10, 'tg_bitterbribe', 10], ['hrundi', 'tg_hostage', 10, 'fg_tenimbounty', 10],
  // Mages Guild against House Telvanni, the Morag Tong's writs, the Hortator's duels
  ['aryon', 'mg_killtelvanni', 10, 'ht_monopoly', 10], ['therana', 'mg_killtelvanni', 10, 'ht_aurielbow', 10], ['baladas demnevanni', 'mt_writbaladas', 10, 'ht_spybaladas', 10],
  ['dram bero', 'mt_writbero', 10, 'hh_berosupport', 0], ['larrius varro', 'mt_writvarro', 10, 'mv_bastard', 10], ['toris saren', 'mt_writsaren', 10, 'hr_oldflame', 10],
  ['bolvyn venim', 'b5_venimhort', 30, 'hr_archmaster', 10], ['trebonius artorius', 'mg_guildmaster', 50, 'mg_killtelvanni', 10],
  // the Great Houses against each other
  ['brerama selas', 'ht_shishi', 10, 'hr_shishireport', 10], ['faves andas', 'hr_shishireport', 10, 'ht_shishi', 10], ['milyn faram', 'hh_odirniran', 10, 'ht_odirniran', 10], ['remasa othril', 'ht_odirniran', 10, 'hh_odirniran', 10],
  ['neminda', 'hh_disguisedarmor', 10, 'hr_guardsarethi', 50], ['odral helvi', 'hr_calderadisrupt', 10, 'hh_capturespy', 10],
  // Raven Rock: one works for Falco, one for Carnius
  ['carnius magius', 'co_13', 20, 'co_12a', 0],
  // slavers and abolitionists, the Temple and the clans, the Ashlanders
  ['im_kilaya', 'mv_slavemule', 10, 'mv_runawayslave', 97], ['ilmeni dren', 'tg_ss_greedyslaver', 10, 'hh_twinlamps1', 0], ['raxle berne', 'tt_galomdeus', 10, 'va_vampcountess', 10],
];
test('finding 1180: who has to kill for their quest does not take the dead from a friend who still needs them', { skip }, async () => {
  const { t, table } = await data();
  const bad: string[] = [];
  for (const [who, kq, ks, fq, fs] of OPPOSITE) {
    const kill = (t.storyKills[who] ?? []).some((k: any) => k.quest === kq && k.index > ks);
    if (!t.quests[kq] || !t.quests[fq]) bad.push(`${who}: no quest ${t.quests[kq] ? fq : kq}`);
    else if (!kill) bad.push(`${who}: ${kq} does not want the death (${JSON.stringify(t.storyKills[who])})`);
    else if (!table.storyGoesOnWith(who, fs ? { [fq]: fs } : {}, [{ [kq]: ks }])) bad.push(`${who}: lost to ${fq} ${fs} (${JSON.stringify(t.talk[who]?.filter((r: any) => r[0] === fq))})`);
  }
  assert.deepEqual(bad, []);
});

test('finding 1180: friends on the same quest still share its kill', { skip }, async () => {
  const { t, table } = await data();
  const bad: string[] = [];
  for (const [who, kills] of Object.entries<any>(t.storyKills)) {
    for (const k of kills) {
      const at = Math.max(...[1, ...(t.quests[k.quest]?.stages ?? [])].filter((s: number) => s < k.index && !t.quests[k.quest]?.branches?.includes(s)));
      if (Number.isFinite(at) && table.storyGoesOnWith(who, { [k.quest]: at }, [{ [k.quest]: at }])) bad.push(`${who} ${k.quest}:${k.index} at ${at}`);
    }
  }
  assert.equal(bad.length, 0, `${bad.length}: ${bad.slice(0, 8).join('; ')}`);
});

test('finding 1180: somebody both sides want dead is dead for both, once they have nothing left to say', { skip }, async () => {
  const { table } = await data();
  for (const [who, kq, fq, at] of [['sjoring hard-heart', 'tg_killhardheart', 'fg_killhardheart', 10], ['bolvyn venim', 'b5_venimhort', 'hr_archmaster', 50]] as const) {
    assert.equal(table.storyGoesOnWith(who, { [fq]: at }, [{ [kq]: 10 }]), false, who);
  }
});

test('finding 1180: Krish, whom one hunts for Karstaag and the other needs to open the door', { skip }, async () => {
  const { table } = await data();
  const krish = 'bm_riekling_krish_uniqu', wolf = { bm_frostgiant2: 50 };
  assert.equal(table.storyGoesOnWith(krish, { bm_frostgiant1: 50 }, [wolf]), true, 'the human keeps him, though his death writes a stage of theirs (85, the failure)');
  assert.equal(table.storyGoesOnWith(krish, { bm_frostgiant2: 50 }, [wolf]), false, 'a second wolf shares him: his death is counted');
});
