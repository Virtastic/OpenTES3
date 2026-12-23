# 1469: a friend in your fight could end up with a dead quest target and never the stage

- **Where:** `server/src/core/worldstate.ts` (`variantDeath`), `server/src/core/killeffects.ts` (`holders`).
- **Who:** friends in a party who fight a quest's man or woman together, **with script classes on** (from the Christmas release). **Severity:** high for whoever it hits: the quest stops for good.
- **Ticket:** OT3-2784.

## What the player sees

Your friend opens the fight, poisons the target and walks out of the door. The target falls in front of you. For you they are dead for good and your count says one,
but your quest does not move, and there is nobody left to kill.

## Cause

A person of a story is fought as a private copy, and everybody in that fight takes the death: the lasting `dead` record and the count. With script classes on the
server also says who may read `OnDeath`. It asked the rule for party credit: near one who struck, and a key touched within five minutes. Whoever had not
struck a blow failed it when the fighter had gone, or when they had been idle for the end of a long fight. With script classes off everybody's own page read
the death, so this could not happen.

## Fix

Whoever takes the death of a private copy for good also reads its `OnDeath`, once. Nothing changes for a stranger, for a guest in somebody else's world, for a
friend whose own story with the dead goes on (finding 1180), or for a bet's fight (finding 472). The fighter who left keeps the target, standing, as before.

## Proof

`server/test/partnerdeath1469.test.ts`: the fighter walks off, the friend goes idle, and both there; the first two failed before the fix. Not played in a browser. Needs the server.
