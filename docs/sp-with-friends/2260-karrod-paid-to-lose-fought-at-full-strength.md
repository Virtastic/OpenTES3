# 2260: Karrod, paid to lose, fought at full strength

- **Where:** `server/src/core/scriptmade.ts` (new), `scriptorders.ts` (`made`, `remake`), `worldstate.ts` (`requestVariant`). Server only. **Ticket:** OT3-3316.
- **Original:** after Ra'tesh's bargain `karrodScript` makes Karrod weaker, once: Short Blade, Block and Medium Armor -20, Strength -40, Speed -30, health and fatigue -100, and he loses his healing. After the duel it gives it all back.
- **What the player saw:** the orders reached the one Karrod everybody sees. The duel is fought by a private copy, made from his record: the bars it takes from the body it is made of, the attributes, skills and the healing were back. The favour bought next
  to nothing, in the first fight and in each one after a death, a Recall or a reload.
- **Who:** everybody who makes that bargain (TR_Champion 40 to 50). The same rule: Mastrius (his curse and the cure), Falco Galenus (Agility 5, Willpower 40), the woman of the ritual (a werewolf), where they fight as a copy. **Severity:** medium: a harder fight than was paid for; no quest is stuck.
- **Fix:** what a quest's script makes of a story actor (base attributes, skills, a spell given or taken, the wolf's form) is kept on the character, and given to each new copy made for their fight, or for a friend's fight they are in. What the script
  takes back ends it. A friend who makes the bargain while the copy stands does not weaken him a second time. Lines of talk are not kept (they can be said again), the bars neither. At most 64 actors (all there are) and 48 orders each; whoever is dead for the character makes room first.
- **Strangers:** whoever paid nothing gets him whole. Not mended: the health and fatigue order still lands on the shared body, so the next challenger's Karrod starts with 100 health less, as before.
- **Not covered:** a simulator that starts again in the middle of a duel builds the copy anew without these orders; the next time they come back he has them. A copy that is made without a fight, because a quest moved somebody to another cell (Falco in some stages), does not get them either.
- **Proof:** `server/test/scriptmade2260.test.ts` on the real server with a stand-in simulator: which orders reach which copy, with both friends paying before the duel, one paying after it has begun, and both. That the simulator carries them out on a copy is the path of every script order (s1343 for the shared body); not played in a running game.
- **Old servers:** the new field `madeOf` is ignored by the build before it.
- **Live build 8093645c:** has the fault.
- **Same fault, found from the restart side:** 2321 (OT3-3355). A person who is no private copy is still made whole by a new simulator: finding 147's residual, not touched.
