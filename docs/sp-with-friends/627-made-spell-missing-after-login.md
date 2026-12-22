# 627: A spell made at a spellmaker was missing from the spellbook after a login

| | |
|---|---|
| Category | relog, magic, crafting, quick keys |
| Severity | high: a paid spell cannot be cast for the session |
| Who | anyone with a spell from a spellmaker whose pack holds no brewed or self-enchanted item |
| Ticket | OT3-2226 |
| Status | fixed, unbaked (engine rebake: client Lua) |

## What the player sees

You buy a spell at a spellmaker, log out and log in again. The spell is not in the magic menu, the quick key it was on
is empty, and it is no longer the readied spell. With a self-made potion in the pack everything is there.

## Cause

The stored character names a made spell by its server id (`mp_spell_3`), and the engine learns those ids from
`RecordsSync`, which comes a round trip after the Welcome that carries the character. `restoreTick` (`global.lua`)
waited for the records, but looked for made ids in the inventory only. With none there the record was handed on in the
same frame, its ids could not be translated, and `spells:add('mp_spell_3')` failed without a word.

## Fix

The wait looks at every part of the record that can name a made thing: inventory, equipment, spells, quick keys, the
readied spell or item, and running effects. It ends as soon as the server says the join is complete
(`MP_RestoreDone`), so a record the server no longer has does not cost the full 8 s.

A character with nothing made is restored at once, as before. One with a made spell waits about one round trip.

## Proof

Lua runner, on the real `restoreTick`: six of the eight checks failed before the fix (the record went out at once with
`mp_spell_3` in the book, on the quick key, readied and running). That the engine drops the unknown id is from reading
`identity.lua`; scenario s2053 covers it in the browser and has not been run.

s1721 (finding 312) failed on `2e333f582`, a build without this fix: a made Levitate that still ran at the logout was in
the record and was dropped by the reloaded page. The other two things a player makes are tested as well: a brewed potion
that still runs after the last bottle was drunk, and a worn ring the player enchanted (Lua runner; on the server
`heldrecords.test.ts`: each record is sent once before the join is done, the enchantment before the ring).
