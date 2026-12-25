# 700: the Forgotten Sewer's trap doors never opened: the sim peer asked its own water (OT3-1943)

- **Where:** `server/tools/scan-quests.mjs` (the run class rule). Tribunal.esm: `raiseWaterToOpen` on the two trap doors
  of Old Mournhold: Forgotten Sewer (`ex_mh_swr_trapdr_blkd`, `in_m_sewer_trapdoor_01_blkd`), `floatAboveStartHeight` on
  the nine crates over the first, `waterstate_torchenable` / `waterstate_torchdisable` on the torches and the fire of
  Temple Sewers West.
- **What:** the sewer is a water puzzle: a crank raises the water to 400, the crates float off the trap door and it
  opens (`GetWaterLevel` more than 10 above where it started). Since OT3-943 a crank's water is the puller's own: it
  moves on their client, and the peer's copy of the cell keeps the content's level for good. The scripts that read the
  water were left world class. On the peer the difference is always 0, so the door answered "The crates on this trap
  door prevent you from opening it" however high the water stood, and the crates stayed on it under water. In Temple
  Sewers West the torches kept burning under the flood.
- **Reproduce:** `[sharing] scriptClasses = true`, Forgotten Sewer, turn the crank near the entrance, wait for the
  water, use the trap door.
- **Who:** everybody who tries the puzzle; the vault behind it has no other way in. And a player already past the first
  door could not come back through the second. **Severity:** high with the class table on (both deploy templates). With
  it off, as live ran at the last look, every engine runs the scripts and the door opens.
- **Root cause:** OT3-943 moved the writers of the water to the client and not its readers: the class of findings 117,
  119, 178, 179 and 182 (a reader on another engine than its writer), for a cell's level instead of a local.
- **Fix:** a rule, not a list, so a mod's puzzle works too. A script on an object (never an actor) that reads
  `GetWaterLevel` and touches no other object is client class, reason `own-water` (`watchesWater`).
- **Left on the peer on purpose** (DECISIONS-V2 OT3-943, "What stays shared"): `drownOnExit` and `drowned`, which act on
  the Black Dart gang.
- **Relog:** the water, the crates and the door all start from the content again and agree. Inside the second room the
  other crank raises the water, so nobody is shut in.
- **Proof:** `server/test/ownwaterscripts.test.ts` (the rule; on the retail files the four scripts are client class and
  the gang's two stay world: failed before). Scenario s1952, unrun.
- **Needs:** the tables (peer rebuild). No engine rebake.
