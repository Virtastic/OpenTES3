# 560: a fine paid for a theft did not clear the bounty

- **Where:** `openmw/files/data/scripts/mp/quests.lua` `diffCrime` (the `base` of CrimeUpdate),
  `server/src/core/quests.ts` `crime()` (the rebase of crime-law F7).
- **What the player sees:** they steal, are caught, pay the fine, lose the stolen goods, and are still
  wanted for the same sum. The next guard takes the gold again. And two thefts of 35 in one session make
  a bounty of 105.
- **Seen live, twice in 13 days (names left out):**
  - 2026-12-18 18:48 UTC: a theft of 35, arrested at once, 35 gold paid at 18:48:21, the record still 35.
    They walked back to the guard and paid 31 more at 18:48:33; only then was it 0.
  - 2026-12-13 12:44 UTC: a theft of 35, arrested, paid, the goods confiscated at 12:44:38, the record
    still 35. They never went back and logged out wanted.
- **Who:** every character with a recorded bounty (0 counts) at login, for crimes their own client judges:
  theft, trespass, lockpicking, pickpocketing, an owned bed. Assault and murder were right, because the
  server announces those and so moved the base. **Severity:** high.
- **Root cause:** `base` says which record a claim is relative to, so a claim that crosses a crime the peer
  reported adds up. It was only ever set by what the server *said*. The client's own accepted claims did not
  move it: login record 0, theft `{35, base 0}`, fine `{0, base 0}`. The server read base 0 against a
  record of 35 as "this client has not heard of 35 yet" and computed 35 + (0 - 0) = 35, then sent 35 back.
- **Fix:** the client moves its base with every claim it sends. The server also counts the client's last
  accepted claim as known to it, so clients already in the field are right after a server rebuild alone.
  A crime the peer reports now lands on top of what the client has not claimed yet
  (`quests.levelAfterRaise`): it no longer swallows a theft, or undoes a fine, of the same second.
- **Proof:** `server/test/finepaidtwice560.test.ts` (3 tests) and the Lua runner's `finding 560` checks;
  all failed first with the live figures (still 35; 105). `redteam-client.test.ts` still passes.
  Scenario s1811, unrun. The live symptom needs the **server** rebuild; the client half needs an engine rebake.
