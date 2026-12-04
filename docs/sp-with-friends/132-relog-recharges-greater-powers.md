# 132: A relog recharged every greater power used that day

| | |
|---|---|
| Ticket | OT3-1596 (child of OT3-1063) |
| Where | engine `MWMechanics::Spells::mUsedPowers` (spells.hpp/.cpp); mwmp/luabindings.cpp (`mp.usedPowers`, `mp.setUsedPowers`); identity.lua (`reportPowers`, `applyPowers`); server core/playerstate.ts (`PlayerPowers`), persist/playerstore.ts (`powers`) |
| Who | every character with a once-a-day power: birthsign powers (Wombburn, Star-Curse, Blood of the North, Beggar's Nose, Mooncalf...), racial powers (Dragon Skin, Ancestor Guardian, Star of the West, Adoring Fan, Thunder Fist...), quest powers (Vivec's Mercy, Almsivi's Grace and the rest). Also anyone switching characters in one tab |
| Severity | low: an unintended advantage (a power a day becomes a power a relog), and the single-player rule broken |
| Status | fixed, unbaked (engine C++ + client Lua, server) |

## What

In single player a greater power can be cast once per 24 game hours; the save game keeps when each
was used (`SpellState::mUsedPowers`), so a load does not recharge it. The browser game restores a
character from its server record, not from a save, and the record had no copy: every relog (a page
reload, a world rejoin after a deploy, a tab crash) started with all powers ready. A character
switch in the same engine without a reload went the other way: the new character inherited the
previous one's cooldowns.

## How to reproduce (before the fix)

Cast your birthsign or racial power, relog, cast it again: it works. Vanilla says "You have already
used that power today" until a day has passed.

## Fix

- Engine: `Spells::getUsedPowerHours` / `setUsedPowerHours` (absolute game hours, day * 24 + hour)
  and the Lua bindings `mp.usedPowers()` / `mp.setUsedPowers(list)` (replaces the whole set).
- Client (identity.lua): on the 1 s progression tick the set is sent as `PlayerPowers` when it
  changed; at the restore the record's `powers` is put back whole (none clears the set) and seeds
  the diff, so nothing echoes.
- Server: `PlayerPowers` stores `doc.powers` (id -> hours, at most 64, bounds only: a forged entry
  can only block the sender's own power); the Welcome record carries it back.
- The timestamps are on the character's own clock (world + its rest offset), the clock the engine
  runs for that character, so a rest or a wait recharges as in single player. Time that passes on
  the world clock while the player is offline counts too, as it does for everything else in the
  shared world.

## Proof

- server/test/usedpowers.test.ts: stored, refused when malformed, carried in the relog record,
  cleared by an empty set (fails on the old code: no handler, the record has no `powers`).
- Lua runner: identity.lua reports on change, restores whole, clears on none, does nothing without
  the bindings; the wiring and both engine bindings are present.
- Not played: needs the engine rebake.
