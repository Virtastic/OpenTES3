# 763: an NPC a quest placed within its own cell moved for everybody, and was back at the old spot later

- **Where:** `server/src/core/worldstate.ts` (`ActorAI` with `position`, `syncArrivalVariants`), `server/src/phase/facts.ts`
  (`overlayOf`), `capture.ts`, `fork.ts`, `variants.ts`.
- **What:** when a quest script sets an NPC down somewhere else in the same place (`Position`, `PositionCell` with the cell it is in), the
  server told the sim peer to move the one NPC everybody shares:
  - Every other player there saw it jump away, also in the middle of their talk with it.
  - For the quest's own player it was back at its first spot as soon as the sim peer had loaded the place again.
  - Two players at two stages of the quest could not both see it where their stage puts it.
  - Indoors the order was dropped instead, because the engine sends "Mournhold, Royal Palace Throne Room" and the server compared it with
    the key in lower case. There the NPC snapped back at once for the quest's player, and Dagoth Ur would not have gone to the Heart in the
    middle of his fight.
  - A private fight with the NPC could not start (OT3-2137), and one in progress was dropped by the move, with the NPC whole again.
- **How to reproduce:** two players in Raven Rock; one reaches the stage of `colonyTimer` that sets Falco Galenus down. The other sees him
  jump. Leave until the place is unloaded, come back: he is at his old spot for the first one too.
- **Who:** everybody near such an NPC. 78 `Position` lines in the retail scripts move an NPC; about 40 NPCs are set down in the cell they
  already stand in (Goval Ralen, Fons Beren, Marena Gilnith, Sunel Hlas, Karrod, Carnius Magius, Garding, the Raven Rock settlers).
- **Severity:** high for the quests that fight the NPC there, medium for the rest.
- **Fix:** such a placing is that character's own. The fact carries `here`, the sim peer runs a copy of the NPC at that place for them (as
  it does for one moved to another cell), and the shared NPC stays. The place is part of the phase key, so each stage has its own copy; this
  also separates two characters whose NPC was moved to two places in one other cell. A private fight starts at the place, goes on when a
  script moves the NPC in the middle of it, and leaves it there when it is dropped. An NPC in a fight with everybody (Dagoth Ur) is still
  moved itself, now indoors too.
- **Proof:** `server/test/questmpplace763.test.ts` (real server, 6 cases, 5 fail without the fix): a stranger and three characters at two
  stages; the fight and the death; a death without a fight; a placing in the middle of a shared and of a private fight; indoors with the
  engine's letters. Server rebuild only. Not run in a browser.
- **Left:** characters whose NPC was placed this way before the fix have the fact without `here`: for them it stays at its first spot until
  a script places it again.
