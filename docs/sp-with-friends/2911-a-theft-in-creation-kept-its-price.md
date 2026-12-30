# 2911: a new player caught stealing in the census office was let go by the guard and stayed wanted

- **Where:** `server/src/core/quests.ts` (`crime`), `openmw/files/data/scripts/mp/player.lua` (`UiModeChanged`).
- **What:** seen live on 25 December. A new character, still being made, took a platter in the Census and Excise Office. The guard spoke up, the
  platter went back, and the page's price on the head went from 650 to 0. The server refused the 0, told the page 650 again and noted an attempt to
  wipe a price against an honest player.
- **Why:** the server takes a lower price only from somebody a guard is arresting, or who is talking to somebody or did so ten seconds ago.
  - In creation the player's own game runs the guards, so no arrest comes from the simulator. The original has a greeting of its own for guards there:
    the goods go back and the price is wiped **as the window opens**, for nothing and without a question. The talk is the only thing the server
    could know of.
  - The talk was never asked for. The page reports a window that opens by itself, but not while an overlay of its own is up (the welcome tour, the
    chat, the friends' window): changes to and from an overlay are passed over, so that it does not end a talk that is under way, and a guard's window that opened
    over it was passed over too. **This is read from the code and tested; that an overlay was up at 21:35 that evening is likely, not proven** (the log does
    not say). It fits: no line of a talk, asked for or refused, in that minute, and one after the reload.
- **Outside creation:** a guard's arrest comes from the simulator, and the server knows of it before the window opens, so the fine counted. But any other
  window a script opens over an overlay was lost in the same way: no hold on the speaker, and what the talk did to him was dropped. Mended with it.
- **Reproduce:** `server/test/creationtheft2911.test.ts`; Lua runner "finding 2911".
- **Who:** new players who steal in the first room. **Severity:** medium.
- **Fix:**
  - Server: in the rooms and on the dock of the opening, a character still being made may be let off entirely, as far as the price was earned there. Nothing else
    is new: a part of the price, a price from elsewhere, another place, or a character past creation is refused and noted as before.
  - Page: a talk window that opens over an overlay is reported like any other.
- **Characters that already carry such a price:** not touched. Three ways lead there:
  1. this refusal, kept when creation ended;
  2. a theft that was seen and that no guard reached before the player left the office: the original does the same, and it is right;
  3. a line that broke in the seconds between the theft and the guard's word: rare, and refused afterwards.
  Reloading the page in creation is none: it starts the character over.
  A fair repair would go by the server's log only: where a price was refused to go to 0 before that character's creation ended, take off that much, never below 0,
  and take back the note against the account. Without such a line nothing tells 1 from 2.
- **Proof:** server tests and Lua runner as above. Scenario s2496 (part 291101) is written, not played. Server rebuild (it alone mends the case
  seen) and engine rebake (the talk over an overlay). OT3-3829.
