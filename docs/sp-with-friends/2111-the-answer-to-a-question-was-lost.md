# 2111: whoever was killed or moved with a question open lost the answer, and the door said nothing more

- **Where:** `openmw/apps/openmw/mwgui/messagebox.cpp`, `mwscript/guiextensions.cpp` (`GetButtonPressed`); new rule in `mwgui/scriptquestions.hpp`.
- **What the player sees:** they read the wolf door's riddle on Solstheim, something kills them. The question is still on the screen where they
  come back, and they answer it there. Later any box with an "Ok" comes up. Back at the door: nothing, at every click, until the page is loaded anew.
- **How to reproduce:** ask, be killed or moved by a friend's summons, answer, close any other box with a button, go back.
- **Who:** everybody online, alone or with friends. **Severity:** medium: rare, a reload cures it, but nothing tells the player so.
- **Root cause:** there is one box and one "last button". The desktop's world stands still behind a box, so the script that asked always reads
  its answer in the next frame. Online the world goes on (OT3-483). The answer waits while its script does not run, and the next box, of anybody,
  sets the last button back. A box that came up over an open question took that question away altogether.
- **What can end that way,** all 48 retail scripts that read an answer, played by themselves with the answer taken away (random lives, 400 each;
  Hircine, whom they never reached, was read):

| | scripts | without the answer | what hangs on it |
|---|---|---|---|
| shrines and altars | 16 that stand in the world | silent | a cure; at Gnisis a stage of the Temple's pilgrimage (`TT_MaskVivec` 100) |
| the wolf door | 1 | silent | the way into Hrothmund's Barrow, `BM_Airship_a` |
| the cave-ins of Bamz-Amschend | 1 | silent | the satchel charge is never placed, the way stays shut |
| Mehrunes Dagon's statue | 1 | silent, the journal stands at 10 | the quest |
| Hircine in the glacier | 1 | silent, the journal stands at 85 | the end of Bloodmoon |
| the play at the Vivec theatre | 1 | the play stands still | `MS_Performers` |
| the sealed treasury papers, when they lie on the ground | 2 | cannot be picked up | the paper stays there |
| the Ring of Hircine, the tutorial ring | 2 | silent, only when another box came over the open question (what is carried always runs) | the ring's use |
| three that stand nowhere in the world | 3 | silent | nothing |
| the other 20 | 20 | ask again at the next click or visit | nothing |

- **What a reload does** (read, and held by the tests of those findings): it cures all of them. No waiting value is filed while a question is open, nor played back (171, 172, 173); Dagon and
  Hircine, who write the journal before they ask, are put right at the login (1850, 1458). So nobody is stuck for good; somebody who does not reload is.
- **Fix (OT3-3235):** the engine knows whose question is up. An answer its script has not read is kept for that script on that object until it
  reads it or asks anew. A question another box came over is put again when that box is closed. No script reads the button of somebody else's box.
  Boxes whose script never reads an answer, and the game's own questions, go as before.
- **What stays:** a page closed between the answer and the way back loses the answer; the object asks anew.
- **Proof:** `ownanswer2111.test.ts`: the rule compiled and run in ten cases, the wiring, and the game's own wolf door and cave-in with and without
  their answer. C++ syntax gate. s2225 (VERDICT 2111) plays it with the altar of Fort Frostmoth: PASS on 65b8c54f (12-23), the release head still to come.
- **Needs:** an engine rebake. The live build 8093645c has the fault.
