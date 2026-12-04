// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 pass 124: the risk review of findings 178/179. Those moved 17 retail scripts from world class
// (run once, on the sim peer) to client class (run on every friend's engine). A script that also gives
// items, writes the journal, starts a script, places or spawns something, kills, or changes the player
// would now do it once per friend. Audit (SESSION-LOG pass 124): none does. They write their own and one
// other object's locals, animate, Enable/Disable placed refs (idempotent, and the capture makes each a
// per-character fact, shared in a party by partyphase.ts) and Activate the object itself. This test keeps
// it that way: a later override (or a retail text change, which the hash already catches) that adds a
// per-friend-duplicating op fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error plain ESM tool, no types
import { load } from '../tools/scan-quests.mjs';

const MW = process.env.OMW_MWDATA ?? new URL('../../play/mwdata', import.meta.url).pathname;
const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`);
const MOVED = ['sothalever1', 'sothalever2', 'sothalever3', 'sothalever4', 'sothalever5', 'sothalever6',
  'sothalever8', 'sothalever9', 'sothalever10', 'sothalever11', 'sothalightscript', 'sothasteam1script',
  'sothasteam2script', 'frelenecelldoor', 'hircinechestscript', 'bill_gts_cursed_chest', 'bardoor1script'];
// Ops whose effect is shared or cumulative: run on N engines they happen N times.
const DUPLICATING = /\b(additem|removeitem|journal|setjournalindex|startscript|stopscript|placeatpc|placeatme|placeitem|placeitemcell|createobject|kill|sethealth|modhealth|resurrect|addspell|removespell|addtopic|modpcfacrep|setpcfacrep|pcraiserank|pcjoinfaction|pcexpell|modreputation|setstrength|modcurrenthealth|becomewerewolf|position|positioncell|setpos|drop|payfine|gotojail|equip|cast|explodespell|startcombat|aitravel|aifollow|aiescort|forcegreeting|setdisposition|moddisposition)\b/;
const strip = (l: string) => l.replace(/;.*$/, '').replace(/"[^"]*"/g, '""').trim().toLowerCase();

test('pass 124 on retail: the scripts 178/179 moved to the client do nothing a second friend would duplicate', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const db = load(FILES) as { scripts: Map<string, string> };
  const overrides = JSON.parse(readFileSync(new URL('../tools/script-class-overrides.json', import.meta.url), 'utf8')) .overrides as Record<string, { run?: string }>;
  const bad: string[] = [];
  for (const id of MOVED) {
    assert.equal(overrides[id]?.run, 'client', `${id} is a 178/179 client override`);
    const text = db.scripts.get(id);
    assert.ok(text, `${id} in retail`);
    text.split(/\r?\n/).forEach((l, i) => { if (DUPLICATING.test(strip(l))) bad.push(`${id}:${i + 1} ${l.trim()}`); });
  }
  assert.deepEqual(bad, []);
  // The only actor touched: the Sandas guardians, by Enable (and the corpses by Disable). An Enable of a
  // standing ref changes nothing and is not reported; the guardians' own client-class script starts the fight.
  const sandas = db.scripts.get('bill_gts_cursed_chest')!.split(/\r?\n/).map(strip).filter((l) => /->\s*(enable|disable)\b/.test(l));
  assert.deepEqual(sandas.sort(), ['""->disable', '""->disable', '""->enable', '""->enable']);
});
