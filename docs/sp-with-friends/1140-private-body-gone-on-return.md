# 1140: the body of a private fight was gone as soon as you left the room

- **Where:** `server/src/core/worldstate.ts` (`corpseFor`, `bodyRow`, `clearBody`, `pushViewShift`), `server/src/phase/facts.ts`
  (`applyViewerFacts`), `capture.ts`; on the sim peer `variants.lua` and `actors.lua` (`ActorDeath` says where it fell).
- **What:** in the game a body lies there for three days. The body of a private fight was on the killers' screens only until their next
  load of the cell. Then it was hidden for good, with everything still on it:
  - A player who stepped out to sell and came back found nothing. So did one whose page reloaded or whose connection dropped.
  - A friend who died to the next enemy, or looted last, lost their share.
  - Two quests of the Ashlanders need several hides from one body (MV_OutcastAshlanders, MV_InnocentAshlanders: left open by 484).
  - The server still had the loot (finding 069 keeps it for six hours). Nothing showed it.
- **Live:** not looked for in the log: a hidden body leaves no line.
- **Reproduce:** `server/test/grouploot1140.test.ts`.
- **Who:** everyone who kills a peaceful or quest NPC, alone or in a party. **Severity:** high (loot lost for good).
- **Fix:** as long as the loot is kept (six hours, seven days of the game's time), each killer who loads the cell is told that the NPC is dead and
  where it fell, as for a body in the shared world. A stranger still sees the NPC alive. A friend who took no part sees nobody, as before.
  If a quest's script clears the body away, it stays away.
- **Not covered:**
  - A body older than six hours is gone, as all were.
  - Bodies from before this fix have no place: they lie at the NPC's own spot.
  - The body of a companion or an escort (finding 743) is another record: see 1142.
  - The body of an NPC a quest had moved to another cell (OT3-678) is still gone at the next load.
- **Changed scenarios:** s207 and s208 asked that the killed NPC be gone on the killer's screen; they accept a body now. Not run.
- **Proof:** six tests on a real server. The return of three killers fails before the fix; the others were written with it. Lua runner: the
  place in the death report. phasefork, viewerfacts, phasecopyloot, partycorpseloot, relocatedcorpse, phasecapture and cellbase pass. Not played in a browser. Server rebuild, and
  the peer's Lua for the exact place. OT3-2276.
