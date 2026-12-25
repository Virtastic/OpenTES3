# 2310: a friend's smith and guards were moved by a quest only I was on

- **Where:** `server/src/phase/effectcheck.ts` (`sharedEffect`).
- **What happens:** two quests of the game move the same person, each somewhere else. In Raven Rock the finished colony puts the smith Aldam Berendus and the three hired guards at
  their places (ColonyUpdate 70, CO_1). The last quest there sends them away from it: the smith into the mine, the guards before the fight (CO_13 5). When I took that step, it was done
  in the world of a friend beside me as well, although their own CO_13 had not begun, or was long over. Their smith stood in the mine; if they were just then walking him to
  their estate (CO_Estate 30 and 40), he was gone from the walk. In the whole game this touches only Raven Rock (also its three miners) and Korst Wind-Eye (BM_Draugr 20 against BM_SkaalAttack 30).
- **Who:** friends in a party who both have a finished colony, when one takes that step beside the other. **Severity:** low (rare).
- **Root cause:** a quest effect is shared with a friend whose own quest has it too (findings 1182 and 1183). Asked was only: is there a quest of theirs that moves this person? The older quest does,
  and both had it behind them; that it moves them to another place was not looked at.
- **Fix:** a move to a place that the tables of the game's files know is judged only by the quests that move the person there. Any other move is judged as before.
  Whoever stands at the same step still gets it.
- **Proof:** `server/test/sharedplace2310.test.ts`, on the real server with the two rows of the game's files; failed before. Not played in a browser.
- **Found by:** the list of all people whom two different quests touch (`server/test/questclash.ts`).
- **Needs:** server. **Ticket:** OT3-3412. **Live (8093645c):** by reading, yes; its rule is still the wider one from before finding 1182.
