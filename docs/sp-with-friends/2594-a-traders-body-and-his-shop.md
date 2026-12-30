# 2594: what is on a trader's body after a private fight

- **Where:** `server/src/core/worldstate.ts` (`forkCorpseAnswered`, `soldBeside`), `server/src/phase/variants.ts`.
- **Seen:** not in a run; found by reading (OT3-3544).
- **What:** the body was made from the whole pack of the trader everybody meets, not from his own goods.
- **Severity:** low: no quest stops.
- **Fix:** the body has his own goods, as many as he had when he was first seen, and what a quest asks for (the list of [1163](1163-sold-quest-item-thrown-away.md)): somebody who sold such a thing by mistake and has him dead can fetch it nowhere else. The rest is in his shop and stays there. Finding [788](788-body-of-a-trader-looted-once.md) has the same rule for a trader who dies for everybody.
- **What changes for the killer:** ordinary things they had sold to him themselves are not on the body either. The server does not write down who sold what.
- **Not covered:** a trader who walks with a player, or whom a quest has put into another place.
- **Proof:** `server/test/shopbody2594.test.ts`: a shop, two private fights and a third player, each thing counted, once with a purchase during the fight. Run, green, 27 December. Not played.
- **Needs:** a server image. No engine bake.
