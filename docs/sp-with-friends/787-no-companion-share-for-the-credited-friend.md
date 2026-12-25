# 787: the friend credited with the fight for the wounded bear could not take the arrow out of it

**Where:** the wounded bear of the Beast Stone (BM_Beasts 30). `server/tools/scan-quests.mjs`
(`scriptCreditLocals`). Plane OT3-2272.

**What a player sees.** Two friends defend the wounded bear; one came after the first rieklings had fallen. Both read that
the bear needs the arrow pulled out. The late one has no "Companion Share" in the bear's window, so they cannot take
the arrow. Beside the leader it goes on, as the leader's next step is credited too; alone they are stuck there.

**Who is affected:** a friend who has seen fewer than five of the rieklings die and then parts from the leader. Low.

**Cause.** The bear's script writes 30 and sets its own `companion` to 1 on the client that counts five dead. It does so
only below 30, so a friend who was credited 30 never gets there. The stage was handed on, the local was not.

**Fix.** The scanner names `companion` for a stage its script writes in the same breath, and party credit hands it on, as
in findings 096 and 786. On the retail data that is the bear alone (30 opens the pack, 40 closes it).

**Proof.** `server/test/scriptlocalcredit786.test.ts` "787", which failed before. Not played.

**Needs:** a peer rebuild (tables). No engine rebake.

**With script classes off** this was not cured until [1391](1391-forgotten-with-script-classes-off.md): the page did not file the bear's `companion`.
