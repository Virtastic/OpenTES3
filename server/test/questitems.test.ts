// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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

// OT3-1063 (finding 484): HR_LostBanner asks for four tagged shields; four guards carry one each and there are no
// others. A private fight's body goes at its killer's next load of the cell, so one shield left on it (the killer
// died to the next guard) ended the quest for good. Four copies were over the unique bound, so none was paid.
test('finding 484: an item a quest wants every copy of, one on each body, is a quest item', () => {
  const st = newState();
  const intv = (n: number): [string, Buffer] => { const b = Buffer.alloc(4); b.writeInt32LE(n, 0); return ['INTV', b]; };
  for (const r of [
    rec('DIAL', [['NAME', z('andasreth')], ['DATA', Buffer.from([0])]]),
    rec('INFO', [['SCVR', z('05IX2tagged_shield')], intv(3), ['SCVR', z('15IX2spare_shield')], intv(2), ['SCVR', z('25IX3loose_egg')], intv(4),
      ['SCVR', z('35IX3hide')], intv(8)]),
    rec('NPC_', [['NAME', z('guard')], ['NPCO', npco(1, 'tagged_shield')], ['NPCO', npco(1, 'spare_shield')]]),
    rec('NPC_', [['NAME', z('trapper')], ['NPCO', npco(4, 'hide')]]),
    cell('guard', 'guard', 'guard', 'guard', 'loose_egg', 'loose_egg', 'loose_egg', 'loose_egg', 'trapper', 'trapper'),
  ]) collect(st, r);
  const out = finish(st);
  assert.ok(out.questItems.includes('tagged_shield'), 'all four are needed');
  assert.deepEqual(out.questCarriers, { guard: ['tagged_shield'] }, 'so each guard\'s killer is paid it at the death');
  assert.ok(!out.questItems.includes('spare_shield'), 'three of four: one may be left behind');
  assert.ok(!out.questItems.includes('loose_egg'), 'a loose item is each character\'s own already');
  assert.ok(!out.questItems.includes('hide'), 'a body holding several is looted: the payment is one per body');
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

// OT3-1063 (finding 497): the peaceful, Respawn-flagged actors that speak a journal stage and stand once
// in the world (the Maar Gan dremora every pilgrim must taunt, Din on the road). A blow on a
// Respawn-flagged actor lands in the shared world, so one player's kill took them from everybody.
test('finding 497: respawnQuestActors: peaceful, Respawn-flagged, speaks a stage, placed once', () => {
  const st = newState();
  const aidt = (fight: number) => Buffer.from([30, 0, fight, 30, 0, 0, 0, 0, 0, 0, 0, 0]);
  const flag = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return b; };
  const actor = (type: string, id: string, flags: number, fight: number) => rec(type, [['NAME', z(id)], ['FLAG', flag(flags)], ['AIDT', aidt(fight)]]);
  const says = (id: string, result: string) => rec('INFO', [['ONAM', z(id)], ['BNAM', z(result)]]);
  for (const r of [
    actor('CREA', 'shrine_dremora', 2, 0), actor('NPC_', 'Road_Pilgrim', 4 | 8, 30), actor('CREA', 'wild_dremora', 2, 90),
    actor('NPC_', 'lasting_giver', 8, 30), actor('NPC_', 'patrol', 4, 30), actor('NPC_', 'chatty', 4, 30), actor('CREA', 'npc_bit_only', 4, 0),
    rec('DIAL', [['NAME', z('taunt')], ['DATA', Buffer.from([0])]]),
    says('shrine_dremora', 'Journal TT_X 30\nStartCombat Player'), says('road_pilgrim', 'Journal MV_X 10'), says('wild_dremora', 'Journal TT_X 40'),
    says('lasting_giver', 'Journal MV_X 20'), says('patrol', 'Journal MV_X 30'), says('chatty', 'Goodbye'), says('npc_bit_only', 'Journal MV_X 40'),
    cell('shrine_dremora', 'Road_Pilgrim', 'wild_dremora', 'lasting_giver', 'patrol', 'chatty', 'npc_bit_only'), cell('patrol', 'patrol'),
  ]) collect(st, r);
  assert.deepEqual(finish(st).respawnQuestActors, ['road_pilgrim', 'shrine_dremora']);
});

// Finding 783: a key only an actor carries is kept in that actor's pocket for every character.
test('finding 783: keyItems: the keys of placed locks that a placed actor carries, and no other key', () => {
  const st = newState();
  const npco = (id: string) => { const b = Buffer.alloc(36); b.writeInt32LE(1, 0); b.write(id, 4, 'latin1'); return b; };
  const holds = (type: string, id: string, ...items: string[]) => rec(type, [['NAME', z(id)], ...items.map((i): [string, Buffer] => ['NPCO', npco(i)])]);
  for (const r of [
    holds('NPC_', 'jailer', 'Key_Vault', 'key_no_lock', 'key_checked'), holds('NPC_', 'nobody', 'key_unplaced'), holds('CONT', 'desk', 'key_desk'),
    rec('DIAL', [['NAME', z('greeting 1')], ['DATA', Buffer.from([1])]]), rec('INFO', [['SCVR', z('05I30key_checked')]]),
    rec('CELL', [['NAME', z('vaults')], ...['key_vault', 'key_unplaced', 'key_desk', 'key_checked'].flatMap((k): [string, Buffer][] => [['FRMR', Buffer.alloc(4)], ['NAME', z('door')], ['KNAM', z(k)]])]),
    cell('jailer', 'desk'),
  ]) collect(st, r);
  const out = finish(st);
  assert.ok(out.questItems.includes('key_checked'), 'a key a line asks for is a quest item already');
  assert.deepEqual(out.keyItems, ['key_vault']);
});

test('finding 1840: loneItems: what an actor carries and there is one of', () => {
  const st = newState();
  const npco = (id: string, n = 1) => { const b = Buffer.alloc(36); b.writeInt32LE(n, 0); b.write(id, 4, 'latin1'); return b; };
  const holds = (type: string, id: string, ...items: [string, number?][]) => rec(type, [['NAME', z(id)], ...items.map(([i, n]): [string, Buffer] => ['NPCO', npco(i, n)])]);
  for (const r of [
    holds('NPC_', 'lord', ['Ring_One'], ['ring_two', 2], ['ring_chest_too'], ['ring_floor_too'], ['ring_listed']), holds('NPC_', 'nobody', ['ring_unplaced']),
    holds('CONT', 'chest', ['ring_chest_too'], ['ring_chest_only']), rec('LEVI', [['NAME', z('rings')], ['INAM', z('ring_listed')]]),
    cell('lord', 'chest', 'ring_floor_too'),
  ]) collect(st, r);
  assert.deepEqual(finish(st).loneItems, ['ring_one']);
});

// OT3-1063 finding 1849: which stages having a carried thing leads to: the line that asks for it, or the thing's own script.
test('finding 1849: the stages a carried thing is wanted for, and from where', () => {
  const st = newState();
  const num = (n: number): [string, Buffer] => { const b = Buffer.alloc(4); b.writeInt32LE(n, 0); return ['INTV', b]; };
  const head = Buffer.alloc(52); head.write('notescript', 0, 'latin1');
  for (const r of [
    rec('DIAL', [['NAME', z('rite')], ['DATA', Buffer.from([0])]]),
    rec('INFO', [['SCVR', z('04JX3Rite')], num(40), ['SCVR', z('15IX2Old_Bow')], num(0), ['BNAM', z('Journal "Rite" 45\r\n; Journal "Rite" 99')]]),
    rec('INFO', [['SCVR', z('04JX0Rite')], num(42), ['SCVR', z('15IX3old_bow')], num(1), ['BNAM', z('Journal Rite, 45')]]),
    rec('INFO', [['SCVR', z('04JX3Rite')], num(40), ['SCVR', z('15IX0old_bow')], num(0), ['BNAM', z('Journal Rite 41')]]), // not there
    rec('SCPT', [['SCHD', head], ['SCTX', z('if ( OnPCAdd == 1 )\nJournal Hunt 110\nendif\nif ( player->GetItemCount "note" > 0 )\nendif')]]),
    rec('BOOK', [['NAME', z('note')], ['SCRI', z('NoteScript')]]),
    rec('CREA', [['NAME', z('wraith')], ['NPCO', npco(1, 'old_bow')]]), rec('NPC_', [['NAME', z('killer')], ['NPCO', npco(1, 'note')]]),
    cell('wraith', 'killer'),
  ]) collect(st, r);
  assert.deepEqual(finish(st).itemAsks, { old_bow: [['rite', 45, 40]], note: [['hunt', 110, 0]] });
});
