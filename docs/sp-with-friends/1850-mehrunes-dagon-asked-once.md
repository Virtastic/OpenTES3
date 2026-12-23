# 1850: a page lost while Mehrunes Dagon waited for the answer ended his quest

- **Where:** Yasammidan, the statue of Mehrunes Dagon (`DaedraMehrunes`); `server/src/core/stuckrepair.ts`.
- **What the player sees:** they click the statue, he speaks and asks "Would you like a chance to prove your worth to me?". The page is
  closed, reloaded or lost before the answer. From then on the statue says nothing, whatever they do: no quest, no Razor.
- **How to reproduce:** click the statue, press F5 with the question open, click it again.
- **Who:** everybody, alone or with friends, also after a crash of the page. A friend who has not begun is not touched. **Severity:** medium
  (one side quest and a unique dagger, for good).
- **Root cause:** the script writes DA_Mehrunes 10 in the frame in which it opens the box, and asks only who is below 10. 20 (yes) and 25
  (no) come with the answer. The desktop game cannot be saved with that box open, so nobody stands at 10 without it. Here the stage
  is stored at once and the box is not. It is the script's side of [436](436-unanswered-choice-menu-lost.md); [171](171-shrine-menu-state-replayed.md) only
  kept the box's own local from being filed.
- **Fix (OT3-3009):** a character who logs in at exactly 10 is put back to before the question: the stage and its journal line go, and the
  statue asks again at the next click (the script writes both once more). Who is stuck today is freed the same way. A page
  that only lost the line and still has the box open goes on: its answer writes 20 or 25 as before.
- **Checked, nothing else found:** of the scripts that write the journal within a few lines of a question, only this one and `hircine2Script`
  ([1458](1458-hircine-never-asked-again.md)) cannot ask twice. The other shrines' statues, the Temple's shrines, the Puzzle Canal and the propylons were
  played by themselves with random steps and a new page at up to 25 points of each of six lives (script classes on): no other lost a stage or an item.
- **Proof:** `razorbox1850.test.ts` plays the retail script: silent before, asked and answered both ways after (both tests failed first).
  Not played in the browser.
- **Ships with:** the server. The live build 8093645c has the fault.
