# 1523: with two swords of one kind the body on the simulator fought with the first one, often the broken one

- **Where:** `openmw/files/data/scripts/mp/shared.lua` (`equipWhenReady`), `identity.lua` (what is worn, the login),
  `avatar.lua` (the hand filled again), `server/src/core/playerstate.ts` (what is worn, passed on and kept).
- **What:** you carry two iron sabers, a good one and a worn one, as anybody does who loots bandits. What you wear went to
  the simulator as "right hand: iron saber", and its body of you took the first iron saber in its pack.
  - Your sword breaks and you take the spare: the body took the broken one again. A broken weapon does no damage, so none
    of your blows did anything, and half a second after it was put away the body took it in hand once more.
  - The worn one in your hand and the good one on the body, or the other way round: other damage than your sword shows, and
    the wear of the fight on the one you do not hold. The same for two cuirasses or shields.
  - Changing from one to the other in the inventory was told to nobody: the record in the slot is the same.
  - After a login the first one was in the hand, whichever you had worn.
  - Two equal rings that lie apart in the pack (one used, one full): the body put one ring on both hands.
- **Reproduce:** Lua runner "finding 1523"; `server/test/wornnth1523.test.ts`. In the game: two weapons of one kind, use one
  until it breaks, take the other.
- **Who:** everybody, alone too. **Severity:** high (a fight that cannot be won, with nothing on the screen that says why).
- **Fix (OT3-2727):** when the pack holds several of a kind in different states, what is worn says which one it is: the first,
  second, ... best of them. A place and not a condition, so a fight sends no message with every blow. The server checks its
  shape, passes it on and keeps it (`wornNth`, absent in older records, passed over by an older server). The body takes that
  one, keeps it while only its own blows change it, and never takes a broken one while there is another.
- **When it is not there:** a thing named that is not in the pack (sold since, a record not known yet) leaves the slot to the
  record's name, as before, and the rest is put on; a push that throws is said once and not tried again in every frame.
- **What uses the thing in the hand on the simulator** takes it from the slot, so it is the same object everywhere: reach,
  damage, wear and strike of a blow (`npc.cpp` evaluateHit and hit), the charge of the strike (`spellcasting.cpp`), the launch
  of an arrow or a thrown weapon (`weaponanimation.cpp`), Disintegrate, and the shield that blocks. An arrow that lands
  asks the slot again for a bow of that kind (`projectilemanager.cpp`), as in the original.
- **Not looked at:** a companion with two weapons of a kind.
- **Proof:** Lua runner "finding 1523": eight of its checks failed before, all pass now; the server test passes (before, the
  server did not pass the place on). Engine rebake, peer rebuild (body and server). No game has run.
