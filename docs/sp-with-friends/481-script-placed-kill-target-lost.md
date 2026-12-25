# 481: a kill target that a script places only once was lost for good

- **Where:** `server/src/core/worldstate.ts`, private script spawns (OT3-278).
- **What:** `navil ienith`'s script places `ranes ienith` (PlaceAtPC) once, when Navil is hit or dies, and keeps its
  `doOnce`. Ranes is placed nowhere in the content. The spawn is private to the character, and it was removed
  - 15 minutes after it was placed, even with its owner standing there,
  - at the owner's logout,
  - when the peer released the cell (`purgeNamedActors`: the owner only had to walk away),
  - at a peer or server restart.

  The script never places Ranes again. In vanilla Ranes waits in the save.
- **Reproduce:** hit Navil, leave without killing Ranes, come back: nobody is there.
- **Who:** anyone who leaves, dies or relogs before killing Ranes. MT_WritNavil 75-100 and TG_KillIenith 100 need the death.
- **Severity:** high: both quests stop for that character.
- **Fix:** when the holder names a private spawn whose record a quest stage needs dead (`story-kills.json`), the
  character's record keeps its spot (`PlayerDoc.owedSpawns`, one per record, 16 at most). It is dropped once the
  character's own kill tally has the record. While it is owed, the sim-peer pass places the actor again, private as
  before, when the character is back beside the spot and no body of it stands. The 15-minute limit no longer removes
  it while the character is there. Other ambushers still go as before.
- **Also covered by the same rule:** the `db_assassin*` sleepers (TR_DBAttack 10) and Rerlas Mon's pets (MS_BadPets 150).
- **Proof:** `server/test/owedspawn.test.ts`: 4 of 6 fail without the fix (relog, restart, 15-minute limit, released
  cell); 6 of 6 pass with it. Not played yet. Needs a server rebuild, no engine rebake.
- **Not repaired:** a character who lost Ranes before this fix has no recorded spot, so Ranes does not come back for them.
- **Ticket:** OT3-1867.
