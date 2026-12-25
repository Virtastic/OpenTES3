# 1557: sent to the Clockwork City or into Hircine's maze, and back outside after the reload

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (the step is kept for the next page), the player's place on the server (is not), `server/src/core/questplace.ts`.
- **What the player notices.** Almalexia sends them to Sotha Sil's city. Their connection has died without a word; they play on in there, then reload the page. The journal says they were sent
  (TR_SothaSil 20), and they stand in Mournhold, where the server last saw them. She offers the trip at step 10 only and no door leads in: Tribunal's main quest stops. The same in Bloodmoon with
  Hircine's maze (BM_WildHunt 20; for a werewolf 25, whose dream moves them itself, not by a kept script).
- **Who:** everybody, alone or with friends. Rare. The same end, without any reload, had every character who died in there before finding 692 was mended: they came back in a town.
  **Severity:** high for whoever it hits (main quest; no way back but staff).
- **Why.** The step and the place are two reports, and only the step outlives the page. The script that does the trip to the Clockwork City is kept too (finding 1156), but only until it has run.
- **Fix (OT3-2903, server):** 8 s after a login, and after a step that an earlier page left behind, the server looks once: sent in, not done (below 100) and outside means the place's own arrival spot,
  by the same move as `/stuck`. Not while they talk, are down or dead: it looks again later. By then the page has said where it stands, a kept script has done its own, and the closed page's later
  steps are in the journal. Somebody inside, or in Magas Volar, is left alone.
  Only who has the step of going in itself (TR_SothaSil 20, BM_WildHunt 20 or 25): a friend credited with a later one was never in there and would have no key to get out.
- **Nobody is locked in (follow-up).** The gates of the maze ask for three keys, no door leads out and teleporting is off. Whoever got out (a Recall before finding 808 was mended, staff) with a key and has it no
  more is left outside, with a line in the log that names the key (`quest.place_return_no_key`): once staff have given it back, the next login takes them in. The Clockwork City asks for no key.
- **Is the arrival spot safe?** By the game files, yes: Hircine beside the glacier's is peaceful, and there is nothing hostile in either cell (the one fabricant in the first hall lies there dead). It is where the dead have come back
  since finding 692. An ordered move has no protected seconds of its own. The rest of the party stays where it is.
- **Consequence for staff:** whoever is moved out of there by hand with the quest open is brought back at their next login. To let them out for good, the quest has to be at 100.
- **Proof:** `server/test/sentinside1557.test.ts` (the step kept by the closed page; the step on record at the login; who is left alone). Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
