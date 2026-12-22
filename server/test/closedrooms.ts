// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The rooms of the retail game whose way out is no plain door, one by one, with the reason. Not a test:
// roomexits.test.ts proves the list against the game files, roomstates.test.ts plays each of them.

/** No door leads out. Everybody who gets in there was put there by a quest's script. */
export const BY_SCRIPT: Record<string, string> = {
  'magas volar': 'the amulet takes them back (findings 691, 809)',
  'solstheim, mortrag glacier: entry': 'Hircine sends them home; a quest place, /stuck stays in it (692, 808)',
  'solstheim, mortrag glacier: outer ring': 'the same', 'solstheim, mortrag glacier: inner ring': 'the same',
  "solstheim, mortrag glacier: huntsman's hall": 'the same',
  ...Object.fromEntries(['central gearworks', 'chamber of sohleh', 'dome of kasia', 'dome of serlyn', 'dome of sotha sil', 'dome of the imperfect',
    'dome of udok', 'hall of delirium', 'hall of mileitho', 'hall of sallaemu', 'hall of theuda', 'inner flooded halls', 'outer flooded halls']
    .map((c) => [`sotha sil, ${c}`, 'the Mazed Band, once Almalexia is dead; a quest place (692)'])),
};
/** Every way out passes a door with a script on it. */
export const SCRIPTED: Record<string, string> = {
  'imperial prison ship': 'the start of the game',
  "bamz-amschend, king's walk": 'a crawl space: the script asks yes or no', 'bamz-amschend, passage of the walker': 'the same',
  'bamz-amschend, skybreak gallery': 'the same', 'norenen-dur': 'the same', 'norenen-dur, basilica of divine whispers': 'the same',
  'norenen-dur, citadel of myn dhrur': 'the same', 'norenen-dur, the grand stair': 'the same', 'norenen-dur, the teeth that gnash': 'the same',
  'norenen-dur, the wailingdelve': 'the same',
  'mournhold, royal palace throne room': 'barred for the duellist until Karrod yields: strike him (703)',
  "mournhold, royal palace: barenziah's chambers": 'sealed for whoever has the assassins at 85, until the three are dead',
  'raven rock, bar': 'finding 813', "raven rock, factor's estate": 'finding 813', 'raven rock, mine entrance': 'finding 813',
  'raven rock, mine': 'through the entrance', 'raven rock, abandoned mine shaft': 'through the mine',
};
/** Every way out passes a locked door: the captain's body in the lower level has the key, and /stuck leads out. */
export const LOCKED = ['prelude shipwreck, cabin'];
/** Rooms of a quest with plain doors, asked for by name: a boss, a siege or a trial goes on in them. */
export const STORY = ["dren plantation, dren's villa", 'dren plantation, guardhouse', "akulakhan's chamber", 'dagoth ur, facility cavern', 'dagoth ur, inner facility',
  'dagoth ur, lower facility', 'dagoth ur, outer facility', 'dagoth ur, inner tower', 'skaal village, the greathall', 'solstheim, thirsk', 'solstheim, castle karstaag, banquet hall',
  'solstheim, castle karstaag, caverns of karstaag', "solstheim, castle karstaag, karstaag's chambers", 'solstheim, castle karstaag, throne room',
  'solstheim, castle karstaag, tower', 'solstheim, caves of fjalding', 'solstheim, halls of penumbra', 'solstheim, lair of the udyrfrykte',
  ...['bloodskal', 'connorflenge', 'eddard', 'frosselmane', 'gyldenhul', 'himmelhost', "hrothmund's", 'jolgeirr', 'kelsedolk', 'kolbjorn', 'lukesturm', 'skogsdrake',
    'stormpfund', 'valbrandr'].map((b) => `solstheim, ${b} barrow`), "solstheim, glenschul's tomb"];
