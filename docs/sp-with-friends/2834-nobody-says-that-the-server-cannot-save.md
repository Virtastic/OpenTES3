# 2834: when the server cannot save, nobody tells the players, and what the staff should do

- **Where:** the server's stores (`server/src/persist/*`): a write that fails (full disk, locked database) is counted, logged and tried
  again; the staff get an alert. The players are told nothing.
- **Is anything lost?** Read and written as a test (`savesfail2834.test.ts`, not run):
  - **Somebody leaves, or is sent away by maintenance, and comes back: nothing.** The record of a character that could not be written stays
    in memory after they have gone (`playerstore.ts` `releaseCached`), is read from there at the return, and the pass every 45 s writes it
    once that works, also when they are not there. Rooms are kept the same way (`cellstore.ts` `evictClean`). The run of finding 1813 (ten
    players, two of whom left meanwhile) saw the same.
  - **The world stops in between: everything since the last good save,** for those inside and those who had left alike. The careful stop
    writes once more, and that fails too.
  - **An open page gives a part back.** The server never says "saved" about what is not written, so the page keeps its quest steps, story
    values, rewards and takes (up to 600) and says them again after the restart. The pack as a whole, skills and the place are not among
    them. Of a closed tab, or a page that has to start anew, only the quest steps, story values and rewards are left; on a full disk that
    will be most pages, for the server's list of who may come straight back (`resume.json`) cannot be written then either. So people inside are better off than people sent away.
- **Two faults found on the way,** both mended: 2835 (who loses the line cannot come back while saves fail) and 2836 (a character finished
  meanwhile never got its place).
- **A locked database is worse than a full disk, by reading only:** each try to write waits 5 seconds for the lock and nothing else runs
  meanwhile. If the lock stays, the world answers nobody, and after five minutes of that the gateway stops it (`worlds.ts` `DOWN_REAP_MS`),
  with the loss above. Nothing of ours holds such a lock; a person with a database tool could.
- **Severity:** high if it lasts and the world stops, else low.
- **Advice:** no message on the player's screen. The staff send a broadcast ("please stay in the game and do nothing important for some
  minutes"), let no newcomers in (`live maxPlayers <those here now>`, which sends nobody away), make room, and use neither restart nor
  maintenance. It stands in `docs/PLAYTEST-OPS.md` ("While saves fail"), `docs/OPERATOR-GUIDE.md` and row 6 of `docs/FULL-EVENING.md`.
- **A restart asks first (OT3-3767, after 1 January):** `restart` and the dashboard's restart button are refused while anything cannot be
  saved, with the number of characters and places it would lose (`restart 5 force -- why` loses it). One that is already counting when saves
  begin to fail is called off. The number stands in the world's `/status` as `unsaved: { characters, places }`, for a deploy to ask.
  `savesfail2834.test.ts`, `staff-restart.test.ts`: written, not run.
- **Tickets:** OT3-3752; OT3-3765 (2835), OT3-3766 (2836), OT3-3767.
