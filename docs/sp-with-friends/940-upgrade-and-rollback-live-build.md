# 940: the data of the live build opens on the release, and what an image rollback cannot read

- **Where:** `server/test/upgraderehearsal.test.ts` ("live build"), `server/test/upgradefixture.ts`,
  `server/test/fixtures/livebuild.mjs`. Plane OT3-2120. Test only: no code changed.
- **What:** the live server runs 8093645c. The release jumps over several hundred commits, and nothing had opened a data
  dir written by that build. An image rollback had never been tried on what the release writes either.
- **How:** the live build's own code (`git archive 8093645c`) runs a server. Four players join, fight, trade, form a
  party, send mail, are muted, take, drop, lock and kill, and three are still online when it stops. What takes hours of play is
  put in through that build's own stores. Synthetic data only.

**Upgrade: checked, no defect.**
- Every record is the same after the first start, and a second start changes nothing. The one new migration
  (`008-map-tiles`, players.db) adds an empty table; the live build opens a file that has it.
- Each player is told exactly what the live build tells them: pack, equipment, journal, topics, globals, facts, open
  fights, bounty, clocks, party, friends, mutes, mail, and the cell with its placed things, containers, doors and corpses.
- The three open sessions resume as the same characters.
- First start: 0.2 s with the four players, 8.4 s with 3009 heavy characters. The deploy waits 180 s.

**Rollback to the live images: everybody gets in, nothing the live build knows is changed.**
- **Lost for good:** a base attribute or skill above 110 is stored as 110 at the next login (vampires, the Bittercup, some
  birthsigns: finding 360).
- **Not seen while the old build runs, back when the release is:** items in a companion's pack (740), an open choice
  (436), a waiting escort or guest (414, 496), a quest target still owed (481), the day a quest actor stands up again (497), an
  item's or script's saved state (469, 594), a far NPC's calm (620), the painted world map (723), arrows in a body, a gift on
  a corpse.
- **Last pickups:** if the release is killed (not stopped), pickups no pack report has counted yet lie beside the pack.
  The live build does not read them. The release adds them when it runs again.
- **The engine pin** must go back too, or nobody can join: OT3-2126 (`--set-pin`).

**Limits.**
- A changed content **list** re-keys every record at the first join. With 3009 heavy characters that took 10.7 s, longer than the sim
  peer's 10 s to sign in, so its first try is refused. This release changes no file name in the list.
- The new-field list is kept by hand, but the test fails when a field of `PlayerDoc` or `CellDoc` is missing from it.
- **Again on the merged branch, 2026-12-22:** three differences came in since, all meant. The body of a player's own private
  fight lies there again with its loot, if it is less than six hours old (1140; the live build hid it). A player's magicka and fatigue keep
  their share of the bar when the login works out the maximum again (1121; the live build kept the number), and the friend
  list also says the player's own visibility and open party invites (1100, 1101). New in the record: `mapShown` (558), which
  the live build ignores and keeps. A private fight that was running at the restart is over, on either build.

**January (OT3-3648; written, not run yet; the results go here).** The live server no longer runs 8093645c but the Christmas release
40fbfa0f6, perhaps with an update on it (676cd906e, 09f3095ef). The rehearsal still used 8093645c, was skipped wherever the git
history is missing (the image build, every pass on a copy) without saying so, and did not know four stored fields January adds.
- It now runs for each build of `LIVE_COMMITS` (`OT3_LIVE_COMMIT=<hash>,<hash>` names others): both ways, and forward again.
- A skip names the commits that are missing. **It has to be run once in a checkout with the history before a release.**
- The list of what January adds is `NEW_PARTS` (`upgradefixture.ts`), by type and place, with what a rollback does to each. The test
  reads the types of both builds, also the ones that stand in other files (a companion's pack, a waiting escort, a fact).
- By reading, 40fbfa0f6 refuses none of it, tells no page of it and carries it along, **with one exception: `was`** (2559), a companion's
  pack kept under the body a friend saw fall. The older build throws the row away, and `was` with it, as soon as it writes any companion's
  pack for that character: what they had given that companion is gone for good. A visit alone does not get there, so the test shows
  only that a visit leaves it, not that it is safe. OPS-RECOVERY.md section 9 has it; `tools/before-rollback.mjs` is being written for it.
- `wolfEnded`: a later night as a wolf may end early once. `fought`: a bystander may be greeted for a fight they only watched. `homes`,
  `homesBy`: everybody sees what was laid down in a home, as before. `spawnAsks`: a hunter not named yet comes when January is back.
  A cell that is reset meanwhile loses `fought`, `homes` and `homesBy`; no thing, death or quest hangs on them.
- A dropped pile somebody was just picking up (`openTakes` with no cell, 1500) has the old form with a new meaning. The test writes down
  what the older build makes of it, and that nobody gets it twice.
- The two updates write one part more than 40fbfa0f6: `owner.reading` of a hunter that fell just before a stop (1555).
