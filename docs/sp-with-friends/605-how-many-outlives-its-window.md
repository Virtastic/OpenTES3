# 605: "how many?" is answered about another stack, or is left over the game

- **Where:** `openmw/apps/openmw/mwgui/`: the inventory, container, companion and barter windows, and
  `windowmanagerimp.cpp`.
- **What, online:**
  1. Click a stack, and while the count question is up something comes into the pack or leaves it (a
     friend's quest step gives an item, a torch burns out, a bound weapon ends, a friend empties the chest).
     The answer then sells, drops or takes the stack that has moved into that row, or is refused with an
     engine error after part of the stack is gone.
  2. A death, a guard or a killed merchant closes the window that asked. The question stays on the screen
     in the middle of play and takes the keys and clicks; Esc removes it. Answered after a barter window
     closed, it reads a list that is no longer there, which stops the engine.
- **Severity:** medium. Both need the change to fall in the seconds the question is up.
- **Root cause:** the original stops the world for a menu, so the windows keep only the row's number, and
  nothing closes a question with its window.
- **Fix (OT3-1974, engine):** `pickedstack.hpp`: the item is remembered, its row is looked up again at the
  answer, and the count is cut to what is left; gone means nothing happens. When the open windows change,
  the questions that belong to one (count, item choice, map note, spell effect) are cancelled, as Esc does.
- **Proof:** `server/test/countdialog.test.ts`: the lookup is compiled and run; that every window uses it and
  that the questions are cancelled is read from the sources (both fail before). The two symptoms are read
  in the code; neither was seen in a running game.
