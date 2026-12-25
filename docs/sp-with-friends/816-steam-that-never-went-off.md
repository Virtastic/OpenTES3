# 816: the steam in the Chamber of Song never went off, and the Earth Stone's row of notes could not be seen

- **Where:** `server/tools/script-class-overrides.json`; Bloodmoon.esm `stalsteamScript` on the six vents of the Chamber of
  Song (the Skaal's Earth Stone, `BM_Earth`).
- **What:** the chamber plays a row of notes with a puff of steam at each vent, and the player repeats it. With script
  classes on, a vent went on steaming after its first note. After one round all of them steamed, and the order could only
  be heard. The same for the player's own three vents.
- **Cause:** the player's own scripts (`stalloopScript`, `stal1Script` to `stal3Script`) switch a puff on. The script on the
  vent ends it after 1.2 s. It touches only the vent, so it ran on the sim peer, whose vent was never on. Finding 178's
  survey called it fine, because a Disable is relayed; nothing was there to disable.
- **Live:** not looked for. It needs `scriptClasses = true`, as both deploy templates have it.
- **Reproduce:** `server/test/steam816.test.ts` (failed before, for all six vents).
- **Who:** everybody at the Earth Stone. **Severity:** medium: the ritual can still be done by ear.
- **Fix:** the vent's script runs on the player's own game, with the scripts that switch it on.
- **Kept:** no other object of the three masters is split like this; the test asks for all of them. NPCs a player's script
  brings in are not meant: each character has their own copy on the sim peer.
- **Proof:** the test, on the retail files. The chamber was not played. Peer rebuild (tables). OT3-2448.
