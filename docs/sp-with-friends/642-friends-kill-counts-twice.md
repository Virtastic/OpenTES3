# 642: a friend's kill of a target I had already killed counted twice for me

- **Where:** server `src/core/worldstate.ts` (`tallyKill`, called by the shared and the per-phase death).
- **What:** about 110 dialogue conditions and scripts ask `Dead <X> = 1` of a target that stands once in the world.
  Vanilla cannot reach 2. Here it could: a party member stands in the anchor's world (partyphase.ts), where a target
  they have already killed is alive again. They help the friend kill it, and the friend's kill raised their own
  tally to 2 as well. No line fits 2.
  - A had killed the target and not reported yet: the quest giver has no line for it any more, and A's quest cannot end.
  - Side quests: Fjol (`MV_Bastard`), Daren Adryn (`Romance_Ahnassi`), the five Camonna Tong of `town_Balmora`,
    Ienas Sarandas (the five `town_ald_*`), Uleni Heleran (`town_Sadrith`), Elbert Nermarc (`MS_ScrollSales`). Also every Morag
    Tong writ with that filter, `FG_CorprusStalker`, `FG_EggPoachers`, the Sleepers' Dagoths and the Hortator checks.
- **Reproduce:** `server/test/phasefork.test.ts` "finding 642" (a shared death and a copy's death).
- **Who:** friends in a party, one of them a step ahead. **Severity:** high for that friend (permanent).
- **Fix (OT3-1986):** a kill of an actor that is already dead in the character's own world does not count again. Their engine
  is still sent the unchanged count, because its own counter moved with the death it saw. A `dead` fact written a moment
  before (a script's kill reports first) is this same death and counts.
- **Not done:** a character already at 2 stays there. None is known.
- **Proof:** both tests fail before (2 instead of 1) and pass after. Server only: peer image rebuild. Not played.
