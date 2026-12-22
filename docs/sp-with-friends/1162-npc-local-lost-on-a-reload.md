# 1162: what a quest line set in an NPC's own script was lost when the connection died and the page was reloaded

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (`storedBody`), `quests.lua` (`applyStoredTail`), `objects.lua`,
  `server/src/core/quests.ts` (`memberVar`).
- **What the player sees:** Raven Rock, "estate" with Aldam Berendus (CO_Estate 40): the line sets his `factorestate`,
  and ColonyEstateTimer builds the estate by it. After a dead connection and F5 the journal says 40 and the estate is
  never built. The line is not offered again, so the colony's quests stop there for this character.
- **Which lines:** 93 lines of the three games write a stage and set an NPC's own variable in the same go. Most only stop
  the NPC from saying something twice. Others that matter: the councillors' votes (HT_Monopoly 31-34), the freed slaves
  (HT_SlaveRebellion 50, HR_CalderaDisrupt 50), Calvus Horatius' contract, the battle bots, the two brides
  (HR_Stronghold 231, 232), Tharsten Heart-Fang in the wild hunt. Read from the ESMs, not played one by one.
- **Root cause:** the browser keeps what the server has not confirmed and the next page sends it (finding 405), but only
  what is plain text. This message named its object by an engine handle, so it was left out.
- **Fix:** it is stored with the object's place in the game files instead. The next page gives the value to the script and
  tells the server, which files it on that character: only within 60 s of the join, and only for an object that is in
  the cell it names. An older state from the server does not put it back meanwhile. The variable also goes out in the
  frame of its stage and not up to a second later, as the rest of a line does since finding 1156.
- **Severity:** medium: rare, but the quest line is over. **Who:** anybody, also alone.
- **Proof:** Lua runner, six `finding 1162` checks (dead link, line, F5, second drop); `server/test/memberstored1162.test.ts`.
  Without the fix the message was not stored, and the server filed nothing. Not run in a browser.
- **Not covered:** an object placed by a script during play has no place in the game files; its variables are still not
  stored. Characters who already lost one are not repaired.
- **Needs:** an engine rebake and a server rebuild, together. OT3-2519.
