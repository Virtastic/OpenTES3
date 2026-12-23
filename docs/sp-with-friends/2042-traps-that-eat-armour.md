# 2042: the nine traps that eat armour or weapons left everything whole

- **Where:** `spelleffects.cpp` (`wornElsewhere`), `avatars.lua`, `global.lua`, `reconcile.lua`. **Ticket:** OT3-3240.
- **Who:** whoever springs one of nine traps (seven Armor Eater, two Weapon Eater). Not in the live build: it came with the mend of finding 1894.
- **What went wrong:** before 1894 both bodies wore the player's things. Since then the second body gets a Disintegrate at size 0. For an enemy's spell the second
  body is the page, and that is right. For a trap it is the simulator's: the page wore the piece, the server does not take the page's word on wear while
  the simulator reports, and the simulator's body lost nothing.
- **Fix:** the page wears nothing while a simulator does, and the effect goes over at its real size in both directions. The icon says the true number again.
- **Proof:** Lua runner ("finding 2042") and `server/test/ownbar1786.test.ts`. Not played.
- **Needs:** engine rebake and peer rebuild, together with 1894.
