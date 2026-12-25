# 786: the friend credited with finishing Boethiah's quest could take a second Goldbrand from the shrine

**Where:** the Shrine of Boethiah at Khartag Point (DA_Boethiah 70). `server/tools/scan-quests.mjs`
(`scriptCreditLocals`). Plane OT3-2271.

**What a player sees.** Two friends come to the finished shrine. One clicks it and both have Goldbrand. The other clicks
it too, as one does, and Boethiah pays them again: two Goldbrands.

**Who is affected:** the second of two friends at the shrine. Medium: a unique sword, and it can be sold.

**Cause.** The shrine's script gives the sword, writes 70 and sets its own `state` to 10. It asks for the quest at 60 or
later, so at 70 only `state` keeps it from paying again. The friend was credited the stage and the sword, but not that
local. The other shrines ask for a stage they have left.

**Fix.** The scanner now finds scripts of this kind (a unique object, an item given to the player, the stage still inside
the script's own window, a local that closes it) and names the local for the stage; party credit hands it on as it does
for a speaker's (finding 096). On the retail data Boethiah's shrine is the only one.

**Proof.** `server/test/scriptlocalcredit786.test.ts`, which failed before; the credit itself is
`questcredit.test.ts` "finding 395". Not played.

**Needs:** a peer rebuild (tables). No engine rebake. A second sword somebody already has stays.
