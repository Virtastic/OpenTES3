# 1280: expelled from the Mages Guild, and never taken back

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`armOwnCellWatches`, `cellStateHere`), `objects.lua`
  (`MP_WorldCellState`).
- **What vanilla does:** the Mages Guild is the one guild without a line that forgives. Trebonius says "perhaps in
  another week", and the script `expelledMG` does the work. It sits on a ring in each of the four guild halls
  (Ald-ruhn, Balmora, Sadrith Mora, Vivec). At a visit it adds the days since the last visit, and two more, to
  `ExpMagesGuild`; past 30 the player is a member again. The day of the last visit (`myDay`) is a variable of the ring,
  kept by the save game.
- **What the player sees:** whoever comes back in a new session starts from nothing: the ring takes today as the first
  visit. Somebody who looks in once per session is never readmitted, however many weeks go by.
- **Who:** every expelled member of the Mages Guild, alone or with friends. Their guild quests, services and rank stay
  closed. **Severity:** high for them.
- **Reproduce:** be expelled, visit Trebonius, log out, come back days later, do that five times. `ExpMagesGuild` stays 1.
- **Root cause:** the client files the variables of a player's own scripts by comparing them with the first look at the
  object, up to 5 s after the cell is entered. What the script set on its first frame was already in that first look, so
  it counted as known and was never sent. The same holds for the day in `ahnassiScript`, `NibaniMaesa` and
  `SvenjaThirsk`: after a login a day passed at once.
- **Fix:** an object the server's state of the cell names no variables for has none on record, and a script's variables
  start at 0, so 0 is what the first look is compared with. The look waits until that state has arrived; otherwise the
  fresh value would go out over the older one it brings.
- **Second half (script classes off):** the first fix looks only at scripts the server has named. With `[sharing]
  scriptClasses` off, the default, that is `ownLocalScripts` (the innkeepers) and the day counters of the `world` class;
  `expelledMG` was on neither list, so the day was still never filed. The scenario review found this. The server now names
  every `client`-class script that sits on an object and reads the calendar's Day (`content-table.ts` `dayKeeperScripts`),
  whatever the config's own list says. In the retail game that adds the ring, Ahnassi, Nibani Maesa, Svenja Snow-Song, Caius
  Cosades and Raven Rock's smiths Aenar and Hidar. All but the ring lost less: a day passed at once after a login.
- **Proof of the second half:** `daykeepers1280.test.ts`, on a real server with classes off; its last test reads every
  `set ... to Day` from the retail scripts and wants each named.
- **Proof:** Lua runner, `finding 1280`: four visits on days 3, 9, 20 and 29, each on a new page, run the script's own
  arithmetic, with script classes on and off; readmitted on the last. Four of the seven checks fail without the fix. Not played.
- **Correction:** SESSION-LOG.md says the script "is attached to nothing". It is on `common_ring_01_mge`, placed four times.
- **Needs:** an engine rebake and a server rebuild. Plane OT3-2430.
- **Scenario:** s2126 (`wasm-build/mp-scenarios/s2126-mages-guild-takes-you-back.mjs`), not run yet; `s2126plan.test.ts`
  holds it to a first visit made after the expulsion, or the build before the fix would pass as well.
