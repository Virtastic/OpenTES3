# 624: a rival stronghold's lord could not be killed while its owner was in the party

- **Where:** `server/src/plugins/builtin/strongholds.ts` (the guest view, OT3-198).
- **What:** a stronghold stands empty of its owner until a player builds it. Until then the rival house's lord holds it:
  Banden Indarys (Indarys Manor), Raynasa Rethan (Rethan Manor), Reynel Uvirith (Tel Uvirith). The other two houses send
  their members to kill that lord. His script disables him for a member of the owner's house.
  - A party member who walks into a friend's stronghold is a guest and sees the owner's world, wherever the owner is.
  - In the owner's world the lord is disabled. The visitor had nobody to kill.
- **Quests:** HT_AttackIndarys, HH_DestroyIndarysManor, HT_AttackRethan, HR_AttackRethan, HR_AttackUvirith,
  HH_DestroyTelUvirith.
- **Reproduce:** A (Redoran, HR_Stronghold started, has been in Indarys Manor) and B (Telvanni, HT_AttackIndarys 10) are in
  one party. B walks into Indarys Manor: no Banden Indarys. `strongholds.test.ts` "finding 624".
- **Who:** friends in different Great Houses. Alone, with strangers, or without the owner in the party it worked.
- **Severity:** medium: the quest cannot be finished until the party breaks up or the owner logs off, and nothing says so.
- **Fix:** a visitor with one of these quests under way (started, not finished) is in their own world in that stronghold,
  also when the party follows the owner's world. Before and after the quest they are a guest as before.
- **Second part:** the lord's script reads the rank, not the stronghold. With a Redoran leader who never started one, the
  visitor followed the leader's world and the lord was missing there too. A visitor with the quest under way is now in
  their own world there in any party.
- **Proof:** the test above fails before each part and passes after; strongholds, strongholddrops and partyphase tests pass. Found by
  reading; not seen live and not played. Needs a server rebuild.
- **Ticket:** OT3-2027.
