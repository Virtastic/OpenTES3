# 2460: a friend rested, and the man whose errands you were running was dead

- **Where:** `server/src/phase/effectcheck.ts` (`EffectCheck.applies`); Mournhold, the Vacant Manor (MS_Warlords, MS_Warlords_a).
- **What the player notices:** you and a friend have talked Felvan and Olvyne into giving themselves up (MS_Warlords_a 30). They ask for time: Dovor Oren lives until
  your next day begins, and until then he still wants Suldreni Salandas' things and pays for them (MS_Warlords 110 to 120). Your friend sleeps or waits a day beside you.
  In that moment Dovor is dead for you too, although not an hour has passed on your clock. His last errand can no longer be handed in, for good. Your journal says nothing.
- **Who:** two members of a party who both run the errand, close to each other when one of them rests; it does not matter who leads. Alone: not affected. **Severity:** low to middle: the last
  errand and its pay, in one side quest. **How often:** rare: one of the two must have Dovor's last errand open in that one day.
- **Root cause:** the script that counts the days (`Warlord_aScript`) runs for each of them, by their own clock, and the stage it writes was already left to each one's own day (finding
  468). What it does to people was not: a script's kill is written into the world of every friend close by whose quest stands at the step it belongs to, and both do.
- **Fix (OT3-3395):** a death that a day timer brings is not handed to a friend whose own character runs that timer. Their own day brings it. A friend without the timer gets it as before.
  Only the death: whoever the timer moves to another place is still moved for both. A friend who follows a leader sees the leader's world, and would look for those people in vain.
- **What stays:** when the one who follows has rested and the leader has not, Dovor still stands in the manor for both while they are together, and lies there once the leader's day is over
  or they part. The errand goes on without him: Felvan and Olvyne talk in the Royal Jail.
- **How many:** counted over the three files: of the scripts that write a stage by the day (`clock` in the phase tables) only `Warlord_aScript` kills somebody.
- **Proof:** `server/test/ownday2460.test.ts` (real server, model pages; the leader rests, the friend rests, a friend without the timer; and the count over the retail files). Red before for both. Not played.
- **Needs:** a server build. **Live:** the same there (read).
- **The table of everything that waits for an hour, a day or a sleep:** [1294](1294-hours-days-and-sleep-in-company.md).
