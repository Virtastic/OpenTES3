# 741: who started an escort and was gone for a moment lost the NPC to the friend beside it

- **Where:** `server/src/phase/escort.ts` (`sweep`, `gather`, `rebindFollow`), `server/src/server.ts` (`onPeerJoined`).
- **What:** Avis walks a quest NPC, Brannoc is along. Avis logs out, or only loses the connection for more than two
  seconds, and comes back. The NPC went on with Brannoc meanwhile (finding 210, as intended), and Avis was never taken
  back into the walk:
  - Brannoc leads the party: at the next cell border only Brannoc's record moves. Avis's says the NPC is still walking
    at home, so it is nowhere for them once they part, and nothing repairs that until Brannoc's walk ends.
  - Avis leads the party: finding 683's `gather` took them back as a guest of their own escort. At the end the NPC went
    home for them, and it no longer waited for them after a Recall or a restart (finding 414).
  - The copy kept following Brannoc either way.
- **Root cause:** a closed socket releases the character's record, so the 2 s sweep saw a member without the walk's
  fact and dropped them. Nothing read the fact again when they were back.
- **Live:** not looked for.
- **Reproduce:** `server/test/escortrelog741.test.ts` (a real server, two friends, a logout and a dropped connection).
- **Who:** any party of two or more on an escort. **Severity:** high.
- **Fix:** a character whose record names a running walk is a member of it again on their first cell entry (and at the
  latest at the next sweep), with their record and their wait at the place the NPC is now. The copy follows its owner
  again once they are beside it. A leader who was only given the walk because the party stood in their world has the NPC
  back home instead.
- **Checked, no defect:** the sim peer restarting mid-escort. The new peer is told to stand the copy up, still following
  its owner, and it crosses the next border for both. This was with a test peer, not the engine.
- **Proof:** the five tests about the owner fail before and pass after; the anchor and the peer restart passed before
  too. Server rebuild only. Not seen in a browser: s1630 plays the relog but crosses no border. OT3-1973.
