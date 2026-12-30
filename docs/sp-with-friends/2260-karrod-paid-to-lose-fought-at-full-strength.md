# 2260: Karrod, paid to lose, fought at full strength

- **Where:** `server/src/core/scriptmade.ts` (new), `scriptorders.ts` (`made`, `remake`), `worldstate.ts` (`requestVariant`). Server only. **Ticket:** OT3-3316.
- **Original:** after Ra'tesh's bargain `karrodScript` makes Karrod weaker, once: Short Blade, Block and Medium Armor -20, Strength -40, Speed -30, health and fatigue -100, and he loses his healing. After the duel it gives it all back.
- **What the player saw:** the orders reached the one Karrod everybody sees. The duel is fought by a private copy, made from his record: the bars it takes from the body it is made of, the attributes, skills and the healing were back. The favour bought next
  to nothing, in the first fight and in each one after a death, a Recall or a reload.
- **Who:** everybody who makes that bargain (TR_Champion 40 to 50). The same rule: Mastrius (his curse and the cure), Falco Galenus (Agility 5, Willpower 40), the woman of the ritual (a werewolf), where they fight as a copy. **Severity:** medium: a harder fight than was paid for; no quest is stuck.
- **Fix:** what a quest's script makes of a story actor (base attributes, skills, a spell given or taken, the wolf's form) is kept on the character, and given to each new copy made for their fight, or for a friend's fight they are in. What the script
  takes back ends it. A friend who makes the bargain while the copy stands does not weaken him a second time. Lines of talk are not kept (they can be said again), the bars neither. At most 64 actors (all there are) and 48 orders each; whoever is dead for the character makes room first.
- **Strangers:** whoever paid nothing gets him whole. His health and fatigue too (January, OT3-3405): the order for them came off the body everybody sees and stayed off, so the next challenger, who had paid nothing, met him 100 health short until the
  simulator started again. Now what a script takes from the bars of somebody whose attributes or skills it also lowers is kept on the character with the rest, and only their own copy loses it. When the script sets the bar or gives the same back, it is over.
  The same for Mastrius and his curse. Not for the woman of the ritual: her script only makes her too tired to stand, and everybody who sees her sees that. A copy that stands up again with the bars it had is not made weaker once more.
  From the review: whoever left the duel and was back within five minutes, when the wounds are kept (OT3-363), lost him another 100 each time: the copy began with 300 of 534, which had the 100 off already, and was given the order again. The wounds
  are now kept without what the orders had taken by then (400 of 634), so the order brings him back to where he was, and whoever pays between two rounds gets what they paid for. What an order has taken counts only once the simulator shows it.
  Left as it is: where the script began the duel there is no first health to compare with, and whoever walks off before the simulator's first report after the order meets him 100 health too strong, once.
  After a restart of the simulator only the bars it had reported of the copy count as known; the others are taken again. One more script in the game lowers both attributes and a bar: `ashvampire` on Dagoth Ur. The server works that one out itself
  and drops the order before this rule sees it (`server_computed` in `scriptorders.ts`), and that check must stay in front of it.
  `scriptmade2260.test.ts`, green on 27 December, red on the code before; not played. Server rebuild only. Whoever paid before that build and has not fought yet meets him with full health, but with the rest of what was paid for.
- **A simulator that starts again in the middle of the duel** (January, OT3-3405) built the copy from the record without these orders: he was at full strength until they had left and come back. The next simulator is given them when it takes the
  cell, once; the same for a copy that was asked for while none was up.
  - From the review: the same simulator can let the cell go and take it again within seconds (out of the door and in again). Mostly the copy is then built anew and had nothing; sometimes, when it follows somebody, it has stayed, and a second
    giving would weaken it twice. So the server gives it whenever a cell is taken, and the simulator drops it if the body stands.
  - `scriptmade2260.test.ts`, the "OT3-3405" cases, and the Lua runner; results on the ticket; not played. Peer rebuild (server and the simulator's Lua).
  - From the second review, two rare cases. A script that spoke while the copy was being built, with the cell let go and taken again in those seconds, was heard twice: once by itself and once in what the server gave; the simulator now drops the
    waiting one. And what a script said while nobody had the cell was lost when the body had stayed: the simulator left the giving out, the server had counted it as done. The simulator now says that it left it out (`ActorMadeStays`), and the order is told.
  - Left: a script that gives back what it took while no simulator is up: the next one builds him whole, and the giving back comes on top of it. Read, not seen.
  - Left: a body the engine itself takes away while the cell is held (a cell reset) is built anew without them.
- **Not covered:** a copy that is made without a fight, because a quest moved somebody to another cell (Falco in some stages), does not get them either.
- **Proof:** `server/test/scriptmade2260.test.ts` on the real server with a stand-in simulator: which orders reach which copy, with both friends paying before the duel, one paying after it has begun, and both. That the simulator carries them out on a copy is the path of every script order (s1343 for the shared body); not played in a running game.
- **Old servers:** the new field `madeOf` is ignored by the build before it.
- **Live build 8093645c:** has the fault.
- **Same fault, found from the restart side:** 2321 (OT3-3355). A person who is no private copy is still made whole by a new simulator: finding 147's residual, not touched.
