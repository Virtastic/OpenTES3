# 2120: the man sent after you spoke to your friend, and the friend lost the quest

- **Where:** `server/src/core/worldstate.ts` (`sentGreeting`, `tellSentGreeting`), `server/src/core/quests.ts` (`tellGreeting`). Ald-ruhn, `MV_ThiefTrader`, script `lucanScript2`.
- **What:** whoever took Lucan Ostorius's weapons and comes back to Ald-ruhn without having delivered them is attacked: the script places a second Lucan behind them. He greets by himself within 300 units; the greeting writes stage 90 and starts the
  fight. A party sees the one body, and each page runs his script, so he greeted the friend beside them as well and wrote stage 90 for the friend too.
- **Who:** a friend in the party standing within 300 units. **Severity:** medium: Lucan offers his work only below stage 10, so a friend who had never met him could not get the quest any more, and the journal told of an attack over weapons they never had.
- **Reproduce:** one of two friends has stage 20 or 25; both leave Ald-ruhn and come back together.
- **Live:** yes by reading (8093645c).
- **Root cause:** a placed attacker is shown to the whole party (decision OT3-416), and nothing said for whom he had come.
- **Fix:** such a person speaks to whoever's own script asked for him, and to a friend whose script asked at the same moment and got the same body. The other pages are told, right behind the body, that his greeting is not theirs: the message bystanders of a
  fight get (OT3-715), which holds his script there. Striking him does not change it. He is still seen by the party and still fights.
- **How many:** counted over the retail scripts and lines: he is the only placed person who greets by himself and whose greeting writes or starts something.
- **Proof:** `server/test/senttosomeone2120.test.ts`, with script classes on and off; it failed before. Not played: no scenario has this quest.
- **Needs:** server. **Ticket:** OT3-3230.
