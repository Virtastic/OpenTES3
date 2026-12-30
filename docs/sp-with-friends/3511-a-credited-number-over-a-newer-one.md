# 3511: a number a friend's step credited came back over a newer one

(Numbered by its ticket, OT3-3511. Found by reading, not seen in a run.)

**Where.** `openmw/files/data/scripts/mp/quests.lua` (`MP_MemberVarUpdate`, `quests.oldNews`).

**What.** A friend's step credits a number to a script that only our page runs, while we see the object. The page takes it as it
comes. We stand in the next cell for a while, and the script moves on there, where nothing is filed. Back in the cell the server sends the
credited number again, and it was put over the newer one.

**Who.** By the tables and the scripts one quest can show it: the bear of the ritual of the beasts, when the arrow is
taken from across a cell border. It would offer again to share its load; the stages go on. Severity: low.

**Mend.** A record in which every number is the one the page knows the server to hold is no news and is not applied; what the script has
now is filed. If one number differs it is somebody's word, and all of the record is taken, as in finding 2527: never half of each.

**Proof.** The Lua runner (block OT3-3511), red before. Not played. **Needs:** engine image (client Lua).
