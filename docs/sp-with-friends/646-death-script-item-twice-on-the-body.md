# 646: an item an NPC's death script puts on the body would be there twice

- **Where:** server `src/core/worldstate.ts` (`giveToCorpse`, finding 482).
- **What:** finding 482 puts the item of an `OnDeath` script on each killer's own copy of the body, from the killer's own
  report. With `[sharing] scriptClasses` off, as live, the sim peer runs every script too, also on the copy it holds
  (`variants.lua` makes the copy from the same record). Its answer for the body can hold the item already, and the
  report was added on top: 4000 gold on Giras Indaram instead of 2000, 40 moon sugar on Rabinna instead of 20.
- **Who:** every killer, once per body. **Severity:** medium (goods from nothing). It never reached players: 482 is not live.
- **Fix (OT3-2110):** when the holder's answer already holds as many of the item as the report names, nothing is added.
  - An actor who carried that many of the same item from the start shows one gift fewer. Not looked for on the retail data.
- **Reproduce:** `server/test/phasefork.test.ts` "finding 646 wired", the report before and after the holder's answer.
- **Proof:** both cases fail before (4015 instead of 2015) and pass after. That the peer's script has run by the time it
  answers is by reading, not seen in a run. Server only (peer image); must go out together with finding 482.
- **What stands now:** `giveToCorpse` as above for the body of a private fight's copy. The body of an NPC that walked with
  a player follows the same rule in `followerpack.ts` `gift` since finding
  [743](743-companion-body-cannot-be-searched.md) (OT3-2125), with its own test in `companioncorpse743.test.ts`.
