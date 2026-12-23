# 1452: after a new login the flood lever of Temple Sewers West was "stuck" over a dry floor

- **Where:** `server/tools/scan-quests.mjs` (`waterLocals`, table `menu-locals.json`); Tribunal.esm `torch_lever`.
- **What:** the lever floods the hall of the Black Dart gang, which weakens them. It works once. After a new login the water was
  gone, and the lever said that it is stuck.
- **Root cause:** a room's own water starts at the content's level at every login (DECISIONS-V2 OT3-943). That decision counts on the
  lever starting over too. It does not: what a used object remembers is kept per character, and comes back.
- **Who:** a player who logs in again after the pull, alone or with friends. **Severity:** low. The gang can be fought on dry ground.
- **Reproduce:** pull the lever, wait for the flood, reload the page, pull again. Read, not played.
- **Fix:** what a script remembers is not kept when it moves the room's water and does nothing else that lasts. Memories saved before
  are not sent either; they stay in the save unread.
- **Kept:** compared over every script of the three masters: only `torch_lever`, the cranks of the Forgotten Sewer
  (`changeWater_-550_400`, which could always be turned again) and `fluctuateWaterLevel` (never placed) change.
- **Looked at beside it:** the two trapdoors under the crates of the Forgotten Sewer want high water. The room below has a crank of
  its own and a second way out, so a login down there shuts nobody in.
- **Proof:** `menuwaits.test.ts` (a made-up lever and the two retail scripts; the memory was kept before). Peer rebuild (tables). OT3-2716.
