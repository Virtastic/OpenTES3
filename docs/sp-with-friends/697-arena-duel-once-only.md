# 697: a lost Arena duel could not be fought again

**Where:** Morrowind's script `vivecArenaScript`; fix in `server/src/core/quests.ts` (`leftArenaPit`), called from
`server/src/net/connection.ts` on a cell change and from the join. Plane OT3-2050.

**What a player sees.** They challenge Bolvyn Venim, enter the Arena Pit and lose. They come back for another try. He
stands in the pit and does nothing. Striking him is an attack on a peaceful man, with a bounty. The same with Varus
Vatinius (the Legion's last step), Trebonius Artorius (Arch-Mage) and Garding (House Hlaalu), and after a duel the
player walked out of.

**Who is affected:** anyone who loses one of these duels, alone or in a group. High: a lost first try is normal here.

**Cause.** The script brings the opponent in, makes him hostile and sets the character's `DuelActive` to 1. While it is
1 the script does nothing. Only his death, or Garding's yielding, sets it back. In the original a dead challenger loads
a save. Here they respawn with `DuelActive` still 1. The hostile copy of the opponent goes away with them, and the next
one has his everyday temper.

**Fix.** The duel is over for a character who is not in the pit: leaving it, dying included, sets their `DuelActive`
back to 0, and the script starts the duel afresh when they return. A character who is already stuck this way is put
right when they next join. Inside the pit nothing changes, because the death scripts of Vatinius and Trebonius give
nothing at 0. The fifth pair, Rothis Nethan against Brethas Deras, is set up again in the same way.

**Proof.** `server/test/arenaretry697.test.ts`: both cases failed before, both pass after. That the returning opponent
is calm was read from the code that builds his copy, not seen in a game. Scenario s1942 plays a lost duel and the second
try; it has not been run. Needs a peer (server) rebuild only.

**Still open.** A player whose connection breaks in the pit and who reloads the page there finds a calm opponent until
they step out and in again.
