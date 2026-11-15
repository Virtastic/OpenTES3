// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: the quest-item set is derived from the data (tools/quest-items.mjs): items a quest
// checks that are (nearly) unique in the world, plus who carries and holds them.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error a plain .mjs tool module
import { newState, collect, finish, DEFAULT_QUEST_ITEMS } from '../tools/quest-items.mjs';

const z = (s: string) => Buffer.from(s + '\0', 'latin1');
const npco = (n: number, id: string) => { const b = Buffer.alloc(36); b.writeInt32LE(n, 0); b.write(id, 4, 'latin1'); return b; };
const rec = (type: string, subs: [string, Buffer][]) => ({ type, flags: 0, subs });
const cell = (...ids: string[]) => rec('CELL', ids.flatMap((id, i) => [['FRMR', Buffer.from([i, 0, 0, 0])], ['NAME', z(id)]] as [string, Buffer][]));

test('quest items: checked by a filter or a journal script, and unique in the world', () => {
  const st = newState();
  for (const r of [
    rec('DIAL', [['NAME', z('sanguine')], ['DATA', Buffer.from([0])]]),
    rec('INFO', [['SCVR', z('05IX2sanguineringgreenw')], ['INTV', Buffer.alloc(4)]]),
    rec('INFO', [['SCVR', z('05IX2gold_001')], ['BNAM', z('Journal MT_S 100')]]),
    rec('SCPT', [['SCTX', z('if ( player->GetItemCount "sunder" > 0 )\nJournal C3 10\nendif\nplayer->removeitem potion_common 5')]]),
    rec('SCPT', [['SCTX', z('if ( player->GetItemCount "misc_no_journal" > 0 )\nendif')]]),
    rec('NPC_', [['NAME', z('dagoth vemyn')], ['NPCO', npco(1, 'sunder')]]),
    rec('NPC_', [['NAME', z('gnaw tooth')], ['NPCO', npco(1, 'sanguineringgreenw')]]),
    rec('NPC_', [['NAME', z('unplaced template')], ['NPCO', npco(1, 'sunder')]]),
    rec('CONT', [['NAME', z('barrel')], ['NPCO', npco(10, 'potion_common')]]),
    cell('dagoth vemyn', 'gnaw tooth', 'barrel', 'misc_no_journal'),
  ]) collect(st, r);
  const out = finish(st, ['operator_item']);
  assert.ok(out.questItems.includes('sunder'), 'a GetItemCount in a journal script');
  assert.ok(out.questItems.includes('sanguineringgreenw'), 'an Item filter');
  assert.ok(!out.questItems.includes('gold_001'), 'never gold');
  assert.ok(!out.questItems.includes('potion_common'), 'ten placed copies: not unique');
  assert.ok(!out.questItems.includes('misc_no_journal'), 'a script that writes no journal');
  assert.ok(out.questItems.includes('operator_item'), 'an existing table entry is kept');
  for (const d of DEFAULT_QUEST_ITEMS) assert.ok(out.questItems.includes(d));
  assert.deepEqual(out.questCarriers, { 'dagoth vemyn': ['sunder'], 'gnaw tooth': ['sanguineringgreenw'] });
  assert.deepEqual(out.questContainers, {}, 'a barrel of common potions holds no quest item');
});

test('OT3-445: reward artifacts are enchanted, unique, non-levelled items a journal step hands the player', () => {
  const st = newState();
  const enchanted = (type: string, id: string) => rec(type, [['NAME', z(id)], ['ENAM', z('some_ench')]]);
  for (const r of [
    rec('DIAL', [['NAME', z('da_boethiah')], ['DATA', Buffer.from([4])]]),
    rec('INFO', [['BNAM', z('Journal DA_Boethiah 70\nPlayer->AddItem "katana_goldbrand_unique" 1\nplayer->additem key_shrine 1')]]),
    rec('INFO', [['BNAM', z('Player->AddItem "ring_no_journal" 1')]]),
    rec('SCPT', [['SCTX', z('Journal HH_X 50\nPlayer -> AddItem, common_ring_ench, 1\nAddItem "speaker_amulet" 1\nPlayer->AddItem plain_shirt 1\nPlayer->AddItem placed_ring 1')]]),
    enchanted('WEAP', 'katana_goldbrand_unique'),
    enchanted('CLOT', 'ring_no_journal'),
    enchanted('CLOT', 'common_ring_ench'),
    enchanted('CLOT', 'speaker_amulet'),
    enchanted('CLOT', 'placed_ring'),
    rec('CLOT', [['NAME', z('plain_shirt')]]),
    rec('MISC', [['NAME', z('key_shrine')]]),
    rec('LEVI', [['NAME', z('l_rings')], ['INAM', z('common_ring_ench')]]),
    cell('placed_ring', 'placed_ring', 'placed_ring', 'placed_ring'),
  ]) collect(st, r);
  const out = finish(st);
  assert.ok(out.rewardArtifacts.includes('katana_goldbrand_unique'), 'a journal step hands it to the player');
  for (const [id, why] of [['key_shrine', 'not an enchanted weapon/armor/clothing'], ['ring_no_journal', 'no journal step'],
    ['common_ring_ench', 'a levelled list names it'], ['speaker_amulet', 'given to the speaker, not the player'],
    ['plain_shirt', 'not enchanted'], ['placed_ring', 'four placed copies']] as const) {
    assert.ok(!out.rewardArtifacts.includes(id), why);
  }
});
