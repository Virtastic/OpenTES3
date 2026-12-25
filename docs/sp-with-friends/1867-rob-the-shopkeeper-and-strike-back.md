# 1867: whoever struck back at the witness of an assault fought on after paying the fine

- **Where:** `openmw/apps/openmw/mwmp/luabindings.cpp` (`forkFirstBlow`), on the simulator.
- **What:** you have struck somebody, a bystander saw it and goes for you, and you strike back: from that blow on you fight a copy of the bystander in your own world. You pay the fine at a guard, and
  the bystander goes on fighting you, your companions and your friends. In the original they calm down.
- **Why:** since finding 1615 a blow in a fight they began is no assault. That is right, but the assault was also what told the copy of your crime. The copy did not take over what the shared
  one had seen.
- **Who:** whoever strikes back at a witness of an assault or a murder. **Severity:** medium. **Live:** no. 8093645c still counts the blow as an assault, which hides it. It would have come
  with the release of 25 December.
- **Fix:** the copy takes over what the shared one saw of this player: the paid fine ends its fight as well.
- **Open, finding 1868:** the same after a THEFT, which the thief's own page judges. On the simulator the witness has seen nothing then: the copy fights on after the fine, and robbing a shopkeeper and
  killing them when they come for you is still no murder (in the original 1000 gold).
- **Proof:** `server/test/friendlymatrix.test.ts` reads the place in the engine's code (red before). Not played.
- **Needs:** peer rebuild (C++). **Ticket:** OT3-3204.
