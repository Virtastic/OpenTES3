# 1477: Karrod's duel never began for who met a restart while the court took its places

- **Where:** `server/src/core/stuckrepair.ts` (a repair at the login).
- **What the player sees:** Helseth's Champion, the Tribunal main quest (`TR_Champion` 20 to 80). The king sends six of the court to the walls, and Karrod never attacks. The doors
  stay barred "while the duel is in progress". A reload does not help. The way out is to attack him first.
- **Who:** a character of the live build who was in the throne room in those seconds when the server or the simulator went down. **Severity:** medium: rare, and it stops a main quest.
- **Root cause:** finding 1476. This script is started by a line of dialogue, so its variables are kept with the character: `moveOnce` 1, "they are on their way". The walk itself was
  kept nowhere. The mend of 1476 helps only orders given from now on.
- **Fix:** at the login, if the script waits and none of the walks is on record, `moveOnce` goes back to 0. The script sends them again; who had arrived is not counted again.
- **Stuck, not on the way:** since 1476 each of these walks is written into the character's record when it is ordered, and stays there, marked, when it is over. `moveOnce` is 1 and none
  of the six is on record only when the walks were ordered before that build. The start of that build ended them all. (Or the server refused the orders: then nobody walks either.)
- **Once:** the script sends them again and the walks are then on record. If the player leaves before that, `moveOnce` is 0, which is no case for the repair.
  If it ever ran for somebody who is not stuck, the six would be sent to the places they are going to anyway.
- **Where it helps:** at a login in the throne room. The doors are barred during the duel, so that is where such a character is.
- **The other quests of 1476:** the scripts that sit on the person themselves (Uryn, Aldam, Urvel Dulni, Taren, Rigmor) are not remembered while script classes are off, as they
  are live (finding 1457). They begin the walk again after a reload and need no repair. By reading only.
- **Not repaired:** `ColonyAssassin` (`CO_12a` 30) is started by a line too, and waits for a guard. The step before needs Baslod's death a second time, so setting it back does not help.
  The player's own arrow still ends that quest (40).
- **Proof:** `server/test/stuckrepair942.test.ts`, "finding 1477". Not played. Server only.
- **Ticket:** OT3-3105.
