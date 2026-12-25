# 1414: Two doors in one place at the house in the Skaal village

**Where:** Skaal Village, the door of Rigmor's hut (`ex_s_door_rigmor`, and `ex_s_door_rigmor2` with `rigmorDoorScript`).

**What the player sees:** BM_SkaalAttack 100 gives them a house. After a relogin between that talk and the way out, the old door
stands in exactly the same place as the new one, for good. The old door leads to Rigmor's Hut, the new one to the Blodskaal's
House, so a click may open the wrong one.

**Root cause:** the script shows its own door and hides the old one only when it finds its own door hidden (as Azura's script does,
finding 1410). The server writes "the new door is shown" at the stage, so a new page never hides the old one.

**Who:** a player who signs in again at that moment, script classes on or off.

**Severity:** medium, rare.

**Fix:** where a script shows its own object and hides another thing in the same lines, the server writes both, unless that thing has
a script that shows or hides it. Whoever has only the first half on file gets the second at the next login.

**The same shape elsewhere:** all 171 places in the retail scripts that ask whether an object is hidden were listed. Those whose
object the server shows at a stage were played both ways, found hidden and found shown (150 random lives each):

| script | verdict |
|---|---|
| azuraend, tribend, treesriekscript | real: finding 1410 |
| rigmordoorscript | real: this finding |
| glenmorilraven | harmless: the witch at the altar has a script of her own that hides her |
| colonyspriggan1 | harmless: only its order to attack is left out, and its own fight setting is 100 |
| lairdoor | harmless: it does both halves in every frame; the server now writes both too |
| boethiabuildscript | on no object in the game |
| assantusscript, drarelandusscript, fedristharenscript, almascript | harmless: a line of talk shows them on purpose, and their script only waits |
| colonyalfbrand, colonyaudmund, colonybryngrim, colonyormvard, colonytoralf, colonyvalgeir, colonyequipbag, fortloreboozecarn 2 and 3 | not written by the server: the script asks for more than the journal (the six men past stage 10: finding 2587) |
| 76 other pairs of script and stage | the same both ways |

**Proof:** `server/test/rigmordoor1414.test.ts`: a server with the retail rows, a relogin after the stage, and a character stored as
before the update; it fails without the change. The door in the game was not seen.

**Needs:** server and phase tables as they are. No engine rebake.

**Plane:** OT3-2642
