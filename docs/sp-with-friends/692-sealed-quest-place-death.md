# 692: dying in the Clockwork City or in Hircine's maze ended the main quest for good

**Where:** `server/src/core/questplace.ts` (new), `server/src/plugins/builtin/respawn.ts`, `server/src/core/stuck.ts`,
`server/src/core/social.ts`. Plane OT3-1961.

**What a player sees.** Almalexia sends a character to Sotha Sil's Clockwork City. They die there, to a Fabricant, to
the Imperfect or to Almalexia herself, and wake up in Seyda Neen or the last town. There is no way back: Almalexia
offers the trip only at TR_SothaSil 10 and it is 20 now. Tribunal's main quest stops there. The same in Bloodmoon: a
death in Hircine's hunting ground (the Mortrag Glacier, BM_WildHunt 20 to 99) left the hunt open and closed.

**Who is affected:** every character, alone or in a party, who dies once in either place. High for the player: only
staff could put them back. No such death in nine days of the live log, because nobody has got that far.

**Cause.** The single-player game sends a character in once, by a script. No door leads into either place (checked
against the three masters). Dying loads a save there; here it is a respawn, at the last town or the server's fixed point.
Two smaller ways out had the same end: `/stuck` after a relog (the last outdoor door) and an accepted party teleport.
Vanilla turns teleporting off in exactly these two places (TribunalMain, BloodmoonMain).

**Fix.** While the character's own journal says they were sent and are not done, a death comes back at the place's own
arrival spot (Outer Flooded Halls; the glacier's Entry), ahead of every other respawn point. `/stuck` uses the door they
came in by or that same spot. A party teleport answers "You cannot be brought there." Anyone else in there (a visitor who
was never sent, or a character whose quest is done) respawns as anywhere.

**Proof.** `server/test/questplace692.test.ts`: 3 of the first 4 cases failed before, 5 of 5 pass after. One case reads
the retail masters: no door leads in, and every cell of each place is reached from its arrival spot. respawn, stuck,
partyedges302 and partyfollowbusy tests pass. Not run in a harness.

**Still open.** Magas Volar (the Daedric amulet) is a third such place. Lord Dregas Volar stands beside its arrival spot,
so coming back there would only be another death. The amulet's "used" mark lives in the item on the player's own client
and is not saved, so it should work again after a relog (read in the code, not tried).
